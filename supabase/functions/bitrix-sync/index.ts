import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const PAGE_LIMIT = 5;

type BitrixItem = Record<string, string | number | null | undefined>;
type ListResult = { rows: BitrixItem[]; next: number | null };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

async function readBitrixPage(base: string, method: string, select: string[], start: number): Promise<{ rows: BitrixItem[]; next: number | null }> {
  const response = await fetch(`${base}/${method}.json`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ select, order: { ID: 'ASC' }, start }),
  });
  const payload = await response.json();
  if (!response.ok || payload.error) throw new Error(payload.error_description ?? payload.error ?? `Bitrix returned HTTP ${response.status}`);
  const rows = Array.isArray(payload.result) ? payload.result as BitrixItem[] : [];
  const next = typeof payload.next === 'number' ? payload.next : null;
  return { rows, next };
}

async function collectPages(base: string, method: string, fields: string[], firstStart: number, maxPages = PAGE_LIMIT): Promise<ListResult> {
  const rows: BitrixItem[] = [];
  let start: number | null = firstStart;
  let fetched = 0;
  while (start !== null && fetched < maxPages) {
    const result = await readBitrixPage(base, method, fields, start);
    rows.push(...result.rows);
    start = result.next;
    fetched += 1;
  }
  return { rows, next: start };
}

async function readBitrixStages(base: string, entityId: string): Promise<BitrixItem[]> {
  const response = await fetch(`${base}/crm.status.list.json`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      filter: { ENTITY_ID: entityId },
      order: { SORT: 'ASC' },
    }),
  });
  const payload = await response.json();
  if (!response.ok || payload.error) throw new Error(payload.error_description ?? payload.error ?? `Bitrix returned HTTP ${response.status}`);
  return Array.isArray(payload.result) ? payload.result as BitrixItem[] : [];
}

function asText(value: unknown): string | null {
  return value === null || value === undefined || value === '' ? null : String(value);
}

function asNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const projectUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const webhookBase = Deno.env.get('BITRIX_WEBHOOK_BASE_URL')?.replace(/\/+$/, '');
  if (!projectUrl || !anonKey || !serviceRoleKey || !webhookBase) {
    return json({ error: 'Server integration secrets are not configured.' }, 503);
  }

  const authorization = request.headers.get('Authorization');
  if (!authorization) return json({ error: 'Sign-in required.' }, 401);

  const authClient = createClient(projectUrl, anonKey, { global: { headers: { Authorization: authorization } } });
  const { data: userResult, error: userError } = await authClient.auth.getUser();
  if (userError || !userResult.user) return json({ error: 'Invalid session.' }, 401);

  const admin = createClient(projectUrl, serviceRoleKey, { auth: { persistSession: false } });
  const { data: profile, error: profileError } = await admin.from('profiles').select('role').eq('id', userResult.user.id).maybeSingle();
  if (profileError) return json({ error: 'Could not read account role.' }, 500);
  if (!profile || !['uk', 'rop'].includes(profile.role)) return json({ error: 'Only UK or ROP can sync CRM data.' }, 403);

  try {
    const body = await request.json().catch(() => ({}));
    const syncActivities = body.syncActivities === true;
    const leadStart = syncActivities ? null : Number.isInteger(body.leadStart) && body.leadStart >= 0 ? body.leadStart : 0;
    const dealStart = syncActivities ? null : Number.isInteger(body.dealStart) && body.dealStart >= 0 ? body.dealStart : 0;
    const leadDirectionField = Deno.env.get('BITRIX_LEAD_DIRECTION_FIELD')?.trim() ?? '';
    const sharedBrokerField = Deno.env.get('BITRIX_BROKER_FIELD')?.trim() ?? '';
    const leadBrokerField = Deno.env.get('BITRIX_LEAD_BROKER_FIELD')?.trim() || sharedBrokerField;
    const dealBrokerField = Deno.env.get('BITRIX_DEAL_BROKER_FIELD')?.trim() || sharedBrokerField;
    const customLeadFields = [
      'BITRIX_LEAD_QUALITY_FIELD',
      'BITRIX_LEAD_QUALITY_REASON_FIELD',
      'BITRIX_LEAD_FIRST_CONTACT_FIELD',
      'BITRIX_LEAD_CONSULTATION_FIELD',
      'BITRIX_LEAD_BANK_APPLICATION_FIELD',
      'BITRIX_LEAD_BANK_RESULT_FIELD',
      'BITRIX_LEAD_RESPONSE_MINUTES_FIELD',
    ].map((key) => Deno.env.get(key)?.trim() ?? '');
    const leadFields = ['ID', 'DATE_CREATE', 'STATUS_ID', 'SOURCE_ID', 'UTM_CAMPAIGN', 'ASSIGNED_BY_ID'];
    for (const field of [leadDirectionField, leadBrokerField, ...customLeadFields]) if (field && !leadFields.includes(field)) leadFields.push(field);
    const dealFields = ['ID', 'DATE_CREATE', 'CLOSEDATE', 'CATEGORY_ID', 'STAGE_ID', 'STAGE_SEMANTIC_ID', 'OPPORTUNITY', 'CURRENCY_ID', 'UTM_CAMPAIGN', 'ASSIGNED_BY_ID'];
    if (dealBrokerField) dealFields.push(dealBrokerField);
    const leadPage: ListResult = leadStart === null ? { rows: [], next: null } : await collectPages(webhookBase, 'crm.lead.list', leadFields, leadStart);
    const dealPage: ListResult = dealStart === null ? { rows: [], next: null } : await collectPages(webhookBase, 'crm.deal.list', dealFields, dealStart);
    const activityPage: ListResult = syncActivities
      ? await collectPages(webhookBase, 'crm.activity.list', ['ID', 'OWNER_TYPE_ID', 'OWNER_ID', 'TYPE_ID', 'DIRECTION', 'CREATED', 'DEADLINE', 'COMPLETED', 'END_TIME', 'RESPONSIBLE_ID'], Number.isInteger(body.activityStart) && body.activityStart >= 0 ? body.activityStart : 0)
      : { rows: [], next: null };
    const [pointResponse, mapResponse] = await Promise.all([
      admin.from('franchise_points').select('id,bitrix_franchisee_user_id'),
      admin.from('crm_direction_map').select('source_type,source_code,direction'),
    ]);
    if (pointResponse.error) throw pointResponse.error;
    if (mapResponse.error) throw mapResponse.error;

    const pointByUser = new Map<number, string>();
    for (const point of pointResponse.data ?? []) {
      if (point.bitrix_franchisee_user_id !== null) pointByUser.set(Number(point.bitrix_franchisee_user_id), point.id);
    }
    const directionByKey = new Map<string, string>();
    for (const mapping of mapResponse.data ?? []) directionByKey.set(`${mapping.source_type}:${mapping.source_code}`, mapping.direction);
    const syncedAt = new Date().toISOString();
    let stagesUpserted = 0;
    let stageSyncWarning: string | null = null;
    if (!syncActivities && (leadStart === 0 || dealStart === 0)) {
      try {
        const categoryResponse = await fetch(`${webhookBase}/crm.dealcategory.list.json`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ order: { SORT: 'ASC' }, filter: { IS_LOCKED: 'N' }, select: ['ID', 'NAME', 'SORT'] }),
        });
        const categoryPayload = await categoryResponse.json();
        if (!categoryResponse.ok || categoryPayload.error) throw new Error(categoryPayload.error_description ?? categoryPayload.error ?? `Bitrix returned HTTP ${categoryResponse.status}`);
        const categoryResults = Array.isArray(categoryPayload.result) ? categoryPayload.result as BitrixItem[] : [];
        const categoryRows = new Map<number, { id: number; name: string }>();
        categoryRows.set(0, { id: 0, name: 'Основная воронка' });
        for (const item of categoryResults) {
          const id = asNumber(item.ID);
          const name = asText(item.NAME);
          if (id !== null && name) categoryRows.set(id, { id, name });
        }
        for (const mapping of mapResponse.data ?? []) {
          if (mapping.source_type !== 'deal_category') continue;
          const id = asNumber(mapping.source_code);
          if (id !== null && !categoryRows.has(id)) categoryRows.set(id, { id, name: String(mapping.direction) });
        }
        const stageRows: Record<string, unknown>[] = [];
        for (const category of categoryRows.values()) {
          const entityId = category.id === 0 ? 'DEAL_STAGE' : `DEAL_STAGE_${category.id}`;
          const stages = await readBitrixStages(webhookBase, entityId);
          for (const stage of stages) {
            const stageId = asText(stage.STATUS_ID);
            const name = asText(stage.NAME);
            if (!stageId || !name) continue;
            stageRows.push({
              category_id: category.id,
              stage_id: stageId,
              category_name: category.name,
              stage_name: name,
              sort_order: asNumber(stage.SORT) ?? 0,
              semantics: asText(stage.SEMANTICS),
              direction: directionByKey.get(`deal_category:${category.id}`) ?? null,
              updated_at: syncedAt,
            });
          }
        }
        if (stageRows.length) {
          const { error } = await admin.from('crm_deal_stages').upsert(stageRows, { onConflict: 'category_id,stage_id' });
          if (error) throw error;
          stagesUpserted = stageRows.length;
        }
      } catch (error) {
        stageSyncWarning = error instanceof Error ? error.message : 'Не удалось загрузить этапы сделок.';
      }
    }
    const leadRows = leadPage.rows.map((item) => {
      const assigned = Number(item.ASSIGNED_BY_ID);
      const rawDirection = leadDirectionField ? asText(item[leadDirectionField]) : null;
      const rawBroker = leadBrokerField ? asText(item[leadBrokerField]) : null;
      const brokerId = asNumber(leadBrokerField ? item[leadBrokerField] : null);
      return {
        bitrix_id: Number(item.ID),
        point_id: pointByUser.get(assigned) ?? null,
        direction: rawDirection ? directionByKey.get(`lead_field:${rawDirection}`) ?? null : null,
        assigned_by_user_id: Number.isFinite(assigned) ? assigned : null,
        broker_bitrix_user_id: brokerId,
        broker_name: rawBroker,
        status_id: asText(item.STATUS_ID),
        source_id: asText(item.SOURCE_ID),
        utm_campaign: asText(item.UTM_CAMPAIGN),
        quality: asText(item[customLeadFields[0]]),
        quality_reason: asText(item[customLeadFields[1]]),
        first_contact_at: asText(item[customLeadFields[2]]),
        consultation_at: asText(item[customLeadFields[3]]),
        bank_application_at: asText(item[customLeadFields[4]]),
        bank_result: asText(item[customLeadFields[5]]),
        response_minutes: asNumber(item[customLeadFields[6]]),
        created_at: asText(item.DATE_CREATE),
        synced_at: syncedAt,
      };
    }).filter((item) => Number.isFinite(item.bitrix_id));
    const dealRows = dealPage.rows.map((item) => {
      const assigned = Number(item.ASSIGNED_BY_ID);
      const category = asText(item.CATEGORY_ID);
      const rawBroker = dealBrokerField ? asText(item[dealBrokerField]) : null;
      const brokerId = asNumber(dealBrokerField ? item[dealBrokerField] : null);
      return {
        bitrix_id: Number(item.ID),
        point_id: pointByUser.get(assigned) ?? null,
        direction: category ? directionByKey.get(`deal_category:${category}`) ?? null : null,
        assigned_by_user_id: Number.isFinite(assigned) ? assigned : null,
        broker_bitrix_user_id: brokerId,
        broker_name: rawBroker,
        category_id: category,
        stage_id: asText(item.STAGE_ID),
        stage_semantic_id: asText(item.STAGE_SEMANTIC_ID),
        utm_campaign: asText(item.UTM_CAMPAIGN),
        opportunity: item.OPPORTUNITY === null || item.OPPORTUNITY === undefined ? null : Number(item.OPPORTUNITY),
        currency_id: asText(item.CURRENCY_ID),
        created_at: asText(item.DATE_CREATE),
        closed_at: asText(item.CLOSEDATE),
        synced_at: syncedAt,
      };
    }).filter((item) => Number.isFinite(item.bitrix_id));

    if (leadRows.length) {
      const { error } = await admin.from('crm_leads').upsert(leadRows, { onConflict: 'bitrix_id' });
      if (error) throw error;
    }
    if (dealRows.length) {
      const { error } = await admin.from('crm_deals').upsert(dealRows, { onConflict: 'bitrix_id' });
      if (error) throw error;
    }

    let activityRows: Record<string, unknown>[] = [];
    if (syncActivities && activityPage.rows.length) {
      const leadOwnerIds = [...new Set(activityPage.rows.filter((item) => String(item.OWNER_TYPE_ID) === '1').map((item) => Number(item.OWNER_ID)).filter(Number.isFinite))];
      const dealOwnerIds = [...new Set(activityPage.rows.filter((item) => String(item.OWNER_TYPE_ID) === '2').map((item) => Number(item.OWNER_ID)).filter(Number.isFinite))];
      const [leadOwners, dealOwners] = await Promise.all([
        leadOwnerIds.length ? admin.from('crm_leads').select('bitrix_id,point_id,direction,broker_bitrix_user_id,broker_name').in('bitrix_id', leadOwnerIds) : Promise.resolve({ data: [], error: null }),
        dealOwnerIds.length ? admin.from('crm_deals').select('bitrix_id,point_id,direction,broker_bitrix_user_id,broker_name').in('bitrix_id', dealOwnerIds) : Promise.resolve({ data: [], error: null }),
      ]);
      if (leadOwners.error) throw leadOwners.error;
      if (dealOwners.error) throw dealOwners.error;
      const ownerMap = new Map<string, { point_id: string | null; direction: string | null; broker_bitrix_user_id: number | null; broker_name: string | null }>();
      for (const owner of leadOwners.data ?? []) ownerMap.set(`1:${owner.bitrix_id}`, owner);
      for (const owner of dealOwners.data ?? []) ownerMap.set(`2:${owner.bitrix_id}`, owner);
      activityRows = activityPage.rows.map((item) => {
        const ownerId = asText(item.OWNER_ID);
        const ownerTypeId = asText(item.OWNER_TYPE_ID) ?? '';
        const owner = ownerId ? ownerMap.get(`${ownerTypeId}:${ownerId}`) : null;
        const completed = item.COMPLETED === 'Y';
        return {
          bitrix_id: Number(item.ID),
          point_id: owner?.point_id ?? null,
          direction: owner?.direction ?? null,
          owner_type_id: asText(item.OWNER_TYPE_ID),
          owner_id: asNumber(item.OWNER_ID),
          broker_bitrix_user_id: owner?.broker_bitrix_user_id ?? null,
          broker_name: owner?.broker_name ?? null,
          responsible_user_id: asNumber(item.RESPONSIBLE_ID),
          activity_type: [asText(item.TYPE_ID), asText(item.DIRECTION)].filter(Boolean).join(':'),
          created_at: asText(item.CREATED),
          due_at: asText(item.DEADLINE),
          is_completed: completed,
          completed_at: completed ? asText(item.END_TIME) : null,
          synced_at: syncedAt,
        };
      }).filter((item) => Number.isFinite(Number(item.bitrix_id)));
      if (activityRows.length) {
        const { error } = await admin.from('crm_activities').upsert(activityRows, { onConflict: 'bitrix_id' });
        if (error) throw error;
      }
    }

    return json({
      leadsUpserted: leadRows.length,
      dealsUpserted: dealRows.length,
      unmatchedLeadOwners: leadRows.filter((item) => !item.point_id).length,
      unmatchedDealOwners: dealRows.filter((item) => !item.point_id).length,
      stagesUpserted,
      stageSyncWarning,
      activitiesUpserted: activityRows.length,
      unmatchedActivityOwners: activityRows.filter((item) => !item.point_id).length,
      leadNext: leadPage.next,
      dealNext: dealPage.next,
      activityNext: activityPage.next,
    });
  } catch (error) {
    console.error('Bitrix sync failed', error);
    return json({ error: error instanceof Error ? error.message : 'Bitrix synchronization failed.' }, 502);
  }
});
