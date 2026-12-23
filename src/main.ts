import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import './styles.css';

type AppRole = 'pending' | 'uk' | 'rop' | 'marketing' | 'franchisee' | 'mentor' | 'broker';
type Point = { id: string; code: string; city: string; point_name: string; franchisee_label: string; bitrix_profile_name: string | null; mentor_label: string | null; broker_label: string | null; bitrix_franchisee_user_id: number; bitrix_account_email: string | null };
type ScopedRow = { point_id: string | null; direction: string | null };
type Lead = ScopedRow & { bitrix_id: number; broker_bitrix_user_id: number | null; broker_name: string | null; status_id: string | null; source_id: string | null; utm_campaign: string | null; quality: string | null; first_contact_at: string | null; consultation_at: string | null; bank_application_at: string | null; bank_result: string | null; response_minutes: number | null; created_at: string | null };
type Deal = ScopedRow & { bitrix_id: number; broker_bitrix_user_id: number | null; broker_name: string | null; category_id: string | null; stage_id: string | null; stage_semantic_id: string | null; opportunity: number | null; currency_id: string | null; utm_campaign: string | null; created_at: string | null; closed_at: string | null };
type DealStage = { category_id: number; stage_id: string; category_name: string; stage_name: string; sort_order: number; semantics: string | null; direction: string | null };
type Activity = ScopedRow & { bitrix_id: number; broker_bitrix_user_id: number | null; broker_name: string | null; responsible_user_id: number | null; activity_type: string | null; created_at: string | null; due_at: string | null; is_completed: boolean; completed_at: string | null };
type ManualReport = { id: string; point_id: string; report_date: string; report_type: string; broker_name: string | null; broker_bitrix_user_id: number | null; outside_crm_leads: number; outside_crm_consultations: number; outside_crm_bank_apps: number; outside_crm_approvals: number; outside_crm_refusals: number; daily_summary: string | null; challenges: string | null; priority_tomorrow: string | null; linked_crm_ids: string | null; submitted_by_name: string | null; week_start: string | null; week_end: string | null; mentor_name: string | null; meetings_with_brokers: number; cases_reviewed: number; escalations_to_uk: number; point_checks: number; risks: string | null; uk_decisions: string | null; next_week_tasks: string | null; task_due_date: string | null; task_status: string | null; plan_successful_deals: number | null; plan_amount: number | null; approved_by: string | null; approved_at: string | null; plan_note: string | null; status: string; created_by: string; created_at: string };
type Expense = { id: string; point_id: string; expense_date: string; source: string | null; utm_campaign: string | null; amount: number; comment: string | null };

const root = document.querySelector<HTMLDivElement>('#app')!;
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
const configured = Boolean(supabaseUrl && supabaseKey);
let supabase: SupabaseClient | null = configured ? createClient(supabaseUrl!, supabaseKey!) : null;
let currentSession: Session | null = null;
let currentRole: AppRole = 'pending';
let points: Point[] = [];
let leads: Lead[] = [];
let deals: Deal[] = [];
let currentDeals: Deal[] = [];
let dealStages: DealStage[] = [];
let activities: Activity[] = [];
let reports: ManualReport[] = [];
let expenses: Expense[] = [];
let cityFilter = '';
let pointFilter = '';
let directionFilter = '';
let busy = false;
let editingReportId: string | null = null;
let bitrixUserNames: Record<number, string> = {};

const globalRoles: AppRole[] = ['uk', 'rop'];
const directions: Record<string, string> = {
  mortgage: 'Ипотечные консультации',
  builder: 'Работа с застройщиками',
  collateral: 'Залоговые кредиты',
  smb: 'МСБ',
  franchise: 'Франшиза',
};
function esc(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
}
function money(value: number): string { return new Intl.NumberFormat('ru-KZ', { maximumFractionDigits: 0 }).format(value) + ' ₸'; }
function currentMonth(): string { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`; }
function today(): string { return new Date().toISOString().slice(0, 10); }
function monthStart(): string { return `${currentMonth()}-01`; }
function dateBounds(month: string): { from: string; to: string } {
  const [year, monthNumber] = month.split('-').map(Number);
  return { from: new Date(year, monthNumber - 1, 1).toISOString(), to: new Date(year, monthNumber, 1).toISOString() };
}
function roleName(role: AppRole): string {
  return ({ uk: 'Управляющая компания', rop: 'РОП', marketing: 'Маркетинг', franchisee: 'Франчайзи', mentor: 'Ментор', broker: 'Брокер', pending: 'Доступ настраивается' })[role];
}
function pointText(point: Point): string { return `${point.city} · ${point.point_name} — ${point.franchisee_label}`; }
function reportTypeLabel(value: string): string {
  return ({ daily_broker: 'Брокер · ежедневно', weekly_mentor: 'Ментор · еженедельно', monthly_franchisee: 'Франчайзи · ежемесячно' })[value] ?? value;
}
function reportStatusLabel(value: string): string { return ({ draft: 'Черновик', submitted: 'Отправлен', reviewed: 'Проверен' })[value] ?? value; }
function renderConfigNotice(): void {
  root.innerHTML = `<main class="setup-shell"><section class="setup-card"><div class="brand-mark">BG</div><p class="eyebrow">Baspana Group</p><h1>Кабинет отчётности</h1><p class="muted">Каркас платформы готов. Чтобы открыть защищённый вход и подключить данные, добавьте в файл <code>.env</code> адрес и публичный ключ проекта Supabase по образцу.</p><div class="setup-steps"><div><span>01</span> Создать проект и применить SQL-схему</div><div><span>02</span> Добавить адрес и публичный ключ</div><div><span>03</span> Пригласить сотрудников и назначить точки</div></div><p class="notice">Демо-аккаунтов и подставных CRM-данных нет. Секрет Bitrix хранится только на сервере интеграции.</p></section></main>`;
}
function setFormMessage(message: string): void { const target = document.querySelector<HTMLElement>('.form-message'); if (target) target.textContent = message; }

function renderLogin(message = ''): void {
  root.innerHTML = `<main class="setup-shell"><form class="setup-card login-card" id="login-form"><div class="brand-mark">BG</div><p class="eyebrow">Baspana Group</p><h1>Вход в кабинет</h1><p class="muted">Используйте аккаунт, который выдала управляющая компания.</p><label>Email<input name="email" type="email" autocomplete="username" required placeholder="name@company.kz" /></label><label>Пароль<input name="password" type="password" autocomplete="current-password" required /></label><button class="primary-button" type="submit">Войти</button><button class="text-button" id="forgot-password" type="button">Не помню пароль</button><p class="form-message" role="status">${esc(message)}</p></form></main>`;
  const form = document.querySelector<HTMLFormElement>('#login-form')!;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const button = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    button.disabled = true;
    setFormMessage('Проверяю доступ…');
    const { error } = await supabase!.auth.signInWithPassword({ email: String(data.get('email')), password: String(data.get('password')) });
    if (error) setFormMessage('Не получилось войти. Проверьте email и пароль или обратитесь к администратору.');
    button.disabled = false;
  });
  document.querySelector<HTMLButtonElement>('#forgot-password')!.addEventListener('click', async () => {
    const email = String(new FormData(form).get('email') ?? '').trim();
    if (!email) return setFormMessage('Сначала укажите email.');
    const { error } = await supabase!.auth.resetPasswordForEmail(email);
    setFormMessage(error ? 'Не удалось отправить ссылку. Проверьте email.' : 'Если такой аккаунт существует, на почту отправлена ссылка для сброса пароля.');
  });
}

function renderPasswordReset(): void {
  root.innerHTML = `<main class="setup-shell"><form class="setup-card login-card" id="password-form"><div class="brand-mark">BG</div><p class="eyebrow">Baspana Group</p><h1>Новый пароль</h1><p class="muted">Задайте пароль для входа в кабинет.</p><label>Пароль<input name="password" type="password" autocomplete="new-password" minlength="8" required /></label><button class="primary-button" type="submit">Сохранить пароль</button><p class="form-message" role="status"></p></form></main>`;
  document.querySelector<HTMLFormElement>('#password-form')!.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const password = String(new FormData(form).get('password') || '');
    const button = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    button.disabled = true;
    const { error } = await supabase!.auth.updateUser({ password });
    setFormMessage(error ? 'Пароль не обновился. Откройте актуальную ссылку из письма и попробуйте ещё раз.' : 'Пароль сохранён. Открываю кабинет…');
    button.disabled = false;
    if (!error) window.setTimeout(() => void loadData(), 700);
  });
}

function renderPending(): void {
  root.innerHTML = `<main class="setup-shell"><section class="setup-card"><div class="brand-mark">BG</div><p class="eyebrow">Baspana Group</p><h1>Доступ ещё настраивается</h1><p class="muted">Аккаунт ${esc(currentSession?.user.email)} создан, но роль или точка пока не назначены. Попросите администратора выдать доступ.</p><button class="text-button" id="sign-out">Выйти</button></section></main>`;
  document.querySelector('#sign-out')!.addEventListener('click', () => void supabase!.auth.signOut());
}

async function selectAll<T>(table: string, columns = '*', queryBuilder?: (query: any) => any): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    let query = supabase!.from(table).select(columns).range(from, from + 999);
    if (queryBuilder) query = queryBuilder(query);
    const { data, error } = await query;
    if (error) throw error;
    rows.push(...(data as T[]));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

async function loadData(month = currentMonth()): Promise<void> {
  if (!supabase || !currentSession) return;
  busy = true;
  try {
    const { data: profile, error: profileError } = await supabase.from('profiles').select('role').eq('id', currentSession.user.id).maybeSingle();
    if (profileError) throw profileError;
    currentRole = (profile?.role ?? 'pending') as AppRole;
    if (currentRole === 'pending') return renderPending();
    const pointColumns = 'id,code,city,point_name,franchisee_label,bitrix_profile_name,mentor_label,broker_label,bitrix_franchisee_user_id,bitrix_account_email';
    if (globalRoles.includes(currentRole) || currentRole === 'marketing') points = await selectAll<Point>('franchise_points', pointColumns);
    else {
      const grants = await selectAll<{ point_id: string }>('user_point_access', 'point_id');
      const allowedIds = [...new Set(grants.map((grant) => grant.point_id))];
      points = allowedIds.length ? await selectAll<Point>('franchise_points', pointColumns, (query) => query.in('id', allowedIds)) : [];
    }
    const directory = await selectAll<{ bitrix_user_id: number; full_name: string }>('bitrix_user_directory', 'bitrix_user_id,full_name');
    bitrixUserNames = Object.fromEntries(directory.map((item) => [Number(item.bitrix_user_id), item.full_name]));
    dealStages = await selectAll<DealStage>('crm_deal_stages', 'category_id,stage_id,category_name,stage_name,sort_order,semantics,direction');
    const pointIds = points.map((point) => point.id);
    if (!pointIds.length && !globalRoles.includes(currentRole)) {
      leads = []; deals = []; currentDeals = []; activities = []; reports = []; expenses = [];
    } else {
      const bounds = dateBounds(month);
      const createdScope = (query: any) => {
        let next = query.gte('created_at', bounds.from).lt('created_at', bounds.to);
        if (!globalRoles.includes(currentRole)) next = next.in('point_id', pointIds);
        return next;
      };
      const pointScope = (query: any) => !globalRoles.includes(currentRole) ? query.in('point_id', pointIds) : query;
      const dateScope = (column: string) => (query: any) => {
        let next = query.gte(column, bounds.from.slice(0, 10)).lt(column, bounds.to.slice(0, 10));
        if (!globalRoles.includes(currentRole)) next = next.in('point_id', pointIds);
        return next;
      };
      [leads, deals, currentDeals, activities, reports, expenses] = await Promise.all([
        selectAll<Lead>('crm_leads', 'bitrix_id,point_id,direction,broker_bitrix_user_id,broker_name,status_id,source_id,utm_campaign,quality,first_contact_at,consultation_at,bank_application_at,bank_result,response_minutes,created_at', createdScope),
        selectAll<Deal>('crm_deals', 'bitrix_id,point_id,direction,broker_bitrix_user_id,broker_name,category_id,stage_id,stage_semantic_id,opportunity,currency_id,utm_campaign,created_at,closed_at', createdScope),
        selectAll<Deal>('crm_deals', 'bitrix_id,point_id,direction,broker_bitrix_user_id,broker_name,category_id,stage_id,stage_semantic_id,opportunity,currency_id,utm_campaign,created_at,closed_at', pointScope),
        selectAll<Activity>('crm_activities', 'bitrix_id,point_id,direction,broker_bitrix_user_id,broker_name,responsible_user_id,activity_type,created_at,due_at,is_completed,completed_at', createdScope),
        selectAll<ManualReport>('manual_reports', 'id,point_id,report_date,report_type,broker_name,broker_bitrix_user_id,outside_crm_leads,outside_crm_consultations,outside_crm_bank_apps,outside_crm_approvals,outside_crm_refusals,daily_summary,challenges,priority_tomorrow,linked_crm_ids,submitted_by_name,week_start,week_end,mentor_name,meetings_with_brokers,cases_reviewed,escalations_to_uk,point_checks,risks,uk_decisions,next_week_tasks,task_due_date,task_status,plan_successful_deals,plan_amount,approved_by,approved_at,plan_note,status,created_by,created_at', dateScope('report_date')),
        selectAll<Expense>('marketing_expenses', 'id,point_id,expense_date,source,utm_campaign,amount,comment', dateScope('expense_date')),
      ]);
    }
    renderDashboard(month);
  } catch (error) {
    root.innerHTML = `<main class="setup-shell"><section class="setup-card"><div class="brand-mark">BG</div><h1>Не удалось загрузить кабинет</h1><p class="muted">${esc(error instanceof Error ? error.message : 'Ошибка соединения с базой данных.')}</p><button class="primary-button" id="reload">Повторить</button><button class="text-button" id="sign-out">Выйти</button></section></main>`;
    document.querySelector('#reload')?.addEventListener('click', () => void loadData(month));
    document.querySelector('#sign-out')?.addEventListener('click', () => void supabase!.auth.signOut());
  } finally { busy = false; }
}

function visiblePoints(): Point[] { return points.filter((point) => (!cityFilter || point.city === cityFilter) && (!pointFilter || point.id === pointFilter)); }
function visibleRows<T extends ScopedRow>(rows: T[]): T[] {
  const ids = new Set(visiblePoints().map((point) => point.id));
  return rows.filter((row) => (row.point_id ? ids.has(row.point_id) : globalRoles.includes(currentRole)) && (!directionFilter || row.direction === directionFilter));
}
function pointLabel(pointId: string): string { const point = points.find((item) => item.id === pointId); return point ? pointText(point) : 'Точка не определена'; }
function median(values: number[]): number | null {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
function isOverdue(activity: Activity): boolean { return !activity.is_completed && Boolean(activity.due_at) && new Date(activity.due_at!).getTime() < Date.now(); }
function activityIsOnTime(activity: Activity): boolean { return activity.is_completed && Boolean(activity.due_at && activity.completed_at) && new Date(activity.completed_at!).getTime() <= new Date(activity.due_at!).getTime(); }
function reportSummary(report: ManualReport): string {
  if (report.report_type === 'daily_broker') return `Вне CRM: ${report.outside_crm_leads} обращ., ${report.outside_crm_consultations} конс., ${report.outside_crm_bank_apps} заявок в банк; одобрено ${report.outside_crm_approvals}, отказано ${report.outside_crm_refusals}`;
  if (report.report_type === 'weekly_mentor') return `Встречи ${report.meetings_with_brokers}, разборы ${report.cases_reviewed}, эскалации ${report.escalations_to_uk}, проверки ${report.point_checks}`;
  return `План: ${report.plan_successful_deals ?? '—'} сделок / ${money(Number(report.plan_amount || 0))}`;
}
function actorLabel(name: string | null, id: number | null): string {
  const cleaned = name?.trim() ?? '';
  const numericName = cleaned.match(/^(?:bitrix\s*)?(?:id\s*)?(\d+)$/i);
  if (cleaned && !numericName) return cleaned;
  const userId = id ?? (numericName ? Number(numericName[1]) : null);
  if (!userId) return 'Не указан';
  const pointName = points.find((point) => point.bitrix_franchisee_user_id === userId)?.bitrix_profile_name?.trim();
  return bitrixUserNames[userId] ?? pointName ?? 'Сотрудник без имени в Bitrix';
}
function reportAuthor(report: ManualReport): string {
  if (report.report_type === 'daily_broker') return actorLabel(report.broker_name, report.broker_bitrix_user_id);
  return report.mentor_name || report.submitted_by_name || '—';
}
function reportRow(report: ManualReport): string {
  const canResume = report.status === 'draft' && report.created_by === currentSession?.user.id;
  return `<tr><td>${esc(report.report_date)}</td><td>${esc(pointLabel(report.point_id))}</td><td>${esc(reportTypeLabel(report.report_type))}</td><td>${esc(reportAuthor(report))}</td><td class="report-summary-cell">${esc(reportSummary(report))}</td><td><span class="status-pill status-${esc(report.status)}">${esc(reportStatusLabel(report.status))}</span></td><td><div class="row-actions"><button class="mini-button" type="button" data-report-open="${esc(report.id)}">Подробнее</button>${canResume ? `<button class="mini-button mini-button-primary" type="button" data-report-resume="${esc(report.id)}">Продолжить</button>` : ''}</div></td></tr>`;
}
function reportDetailItems(report: ManualReport): Array<[string, unknown]> {
  const common: Array<[string, unknown]> = [['Точка', pointLabel(report.point_id)], ['Дата', report.report_date], ['Статус', reportStatusLabel(report.status)]];
  if (report.report_type === 'daily_broker') return [...common, ['Брокер', actorLabel(report.broker_name, report.broker_bitrix_user_id)], ['Новые обращения вне CRM', report.outside_crm_leads], ['Консультации вне CRM', report.outside_crm_consultations], ['Заявки в банк вне CRM', report.outside_crm_bank_apps], ['Одобрения', report.outside_crm_approvals], ['Отказы', report.outside_crm_refusals], ['Итог дня', report.daily_summary], ['Сложности / помощь', report.challenges], ['Приоритет на завтра', report.priority_tomorrow], ['ID лидов / сделок', report.linked_crm_ids], ['Отчёт отправил', report.submitted_by_name]];
  if (report.report_type === 'weekly_mentor') return [...common, ['Период недели', `${report.week_start || '—'} — ${report.week_end || '—'}`], ['Ментор', report.mentor_name], ['Встречи с брокерами', report.meetings_with_brokers], ['Разобранные кейсы', report.cases_reviewed], ['Эскалации в УК', report.escalations_to_uk], ['Проверки точки', report.point_checks], ['Риски / итоги проверки', report.risks], ['Что решить УК', report.uk_decisions], ['Задачи на следующую неделю', report.next_week_tasks], ['Срок задачи', report.task_due_date], ['Статус задачи', report.task_status]];
  return [...common, ['План успешных сделок', report.plan_successful_deals], ['План суммы', money(Number(report.plan_amount || 0))], ['Утвердил', report.approved_by], ['Дата утверждения', report.approved_at], ['Комментарий / основание', report.plan_note]];
}
function renderReportDetails(report: ManualReport): void {
  const dialog = document.querySelector<HTMLDialogElement>('#report-dialog');
  const body = document.querySelector<HTMLElement>('#report-dialog-body');
  if (!dialog || !body) return;
  body.innerHTML = `<div class="dialog-heading"><div><p class="eyebrow">${esc(reportTypeLabel(report.report_type))}</p><h2>${esc(reportAuthor(report))}</h2></div><button class="icon-button" type="button" data-dialog-close aria-label="Закрыть">×</button></div><dl class="detail-list">${reportDetailItems(report).filter(([, value]) => value !== null && value !== undefined && value !== '').map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl><div class="dialog-actions">${globalRoles.includes(currentRole) && report.status === 'submitted' ? `<button class="primary-button" type="button" data-report-review="${esc(report.id)}">Отметить проверенным</button>` : ''}<button class="secondary-button" type="button" data-dialog-close>Закрыть</button></div>`;
  dialog.showModal();
}
function renderReportHistory(localReports: ManualReport[]): void {
  const rows = document.querySelector<HTMLElement>('#report-history-rows');
  const count = document.querySelector<HTMLElement>('#report-history-count');
  const empty = document.querySelector<HTMLElement>('#report-history-empty');
  if (!rows || !count || !empty) return;
  const search = String(document.querySelector<HTMLInputElement>('#report-search')?.value || '').trim().toLocaleLowerCase('ru');
  const type = String(document.querySelector<HTMLSelectElement>('#report-type-filter')?.value || '');
  const status = String(document.querySelector<HTMLSelectElement>('#report-status-filter')?.value || '');
  const filtered = [...localReports].filter((report) => {
    const haystack = `${reportTypeLabel(report.report_type)} ${reportAuthor(report)} ${pointLabel(report.point_id)} ${reportSummary(report)} ${reportStatusLabel(report.status)}`.toLocaleLowerCase('ru');
    return (!search || haystack.includes(search)) && (!type || report.report_type === type) && (!status || report.status === status);
  }).sort((a, b) => b.report_date.localeCompare(a.report_date) || b.created_at.localeCompare(a.created_at));
  rows.innerHTML = filtered.map(reportRow).join('');
  count.textContent = `${filtered.length} из ${localReports.length} отчётов`;
  empty.hidden = filtered.length > 0;
}

function renderDashboard(month = currentMonth()): void {
  const shownPoints = visiblePoints();
  const visibleLeads = visibleRows(leads);
  const visibleDeals = visibleRows(deals);
  const visibleCurrentDeals = visibleRows(currentDeals);
  const visibleActivities = visibleRows(activities);
  const wonDeals = visibleDeals.filter((deal) => deal.stage_semantic_id === 'S');
  const consultations = visibleLeads.filter((lead) => lead.consultation_at).length;
  const bankApps = visibleLeads.filter((lead) => lead.bank_application_at).length;
  const approvedLeads = visibleLeads.filter((lead) => /approve|approved|одобр|утверд/i.test(lead.bank_result ?? '')).length;
  const overdue = visibleActivities.filter(isOverdue).length;
  const onTime = visibleActivities.filter(activityIsOnTime).length;
  const cities = [...new Set(points.map((point) => point.city))].sort((a, b) => a.localeCompare(b, 'ru'));
  const cityPoints = points.filter((point) => !cityFilter || point.city === cityFilter);
  const allowedReportTypes = currentRole === 'marketing' ? [] : currentRole === 'broker' ? ['daily_broker'] : currentRole === 'mentor' ? ['weekly_mentor'] : currentRole === 'franchisee' ? ['monthly_franchisee'] : ['daily_broker', 'weekly_mentor', 'monthly_franchisee'];
  const canSubmitReports = currentRole !== 'marketing';
  const canWriteMarketing = globalRoles.includes(currentRole) || currentRole === 'marketing' || currentRole === 'franchisee';
  const localReports = reports.filter((report) => shownPoints.some((point) => point.id === report.point_id));
  const localExpenses = expenses.filter((expense) => shownPoints.some((point) => point.id === expense.point_id));
  const marketingTotal = localExpenses.reduce((sum, expense) => sum + Number(expense.amount || 0), 0);
  const leadCampaigns = new Set(visibleLeads.map((lead) => lead.utm_campaign).filter((campaign): campaign is string => Boolean(campaign)));
  const matchedCampaigns = new Set(localExpenses.map((expense) => expense.utm_campaign).filter((campaign): campaign is string => Boolean(campaign && leadCampaigns.has(campaign))));
  const leadsWithCampaign = visibleLeads.filter((lead) => lead.utm_campaign && matchedCampaigns.has(lead.utm_campaign)).length;
  const matchedMarketingTotal = localExpenses.filter((expense) => expense.utm_campaign && matchedCampaigns.has(expense.utm_campaign)).reduce((sum, expense) => sum + Number(expense.amount || 0), 0);
  const cpl = leadsWithCampaign ? matchedMarketingTotal / leadsWithCampaign : null;
  const monthText = new Intl.DateTimeFormat('ru-KZ', { month: 'long', year: 'numeric' }).format(new Date(`${month}-01T00:00:00`));
  const perPoint = shownPoints.map((point) => {
    const pointLeads = visibleLeads.filter((item) => item.point_id === point.id);
    const pointDeals = visibleDeals.filter((item) => item.point_id === point.id);
    const pointActivities = visibleActivities.filter((item) => item.point_id === point.id);
    const pointExpense = localExpenses.filter((item) => item.point_id === point.id).reduce((sum, item) => sum + Number(item.amount || 0), 0);
    const pointPlan = localReports.filter((report) => report.point_id === point.id && report.report_type === 'monthly_franchisee').sort((a, b) => b.report_date.localeCompare(a.report_date))[0];
    const firstResponse = median(pointLeads.map((item) => Number(item.response_minutes)).filter(Number.isFinite));
    return `<tr><td><strong>${esc(point.city)} · ${esc(point.point_name)}</strong><small>${esc(point.franchisee_label)} · ${esc(point.bitrix_profile_name || point.franchisee_label)}</small></td><td>${pointLeads.length}</td><td>${pointDeals.length}</td><td>${pointDeals.filter((item) => item.stage_semantic_id === 'S').length}${pointPlan ? ` / ${pointPlan.plan_successful_deals ?? '—'}` : ''}</td><td>${pointActivities.filter(isOverdue).length}</td><td>${firstResponse === null ? 'Нет данных' : `${Math.round(firstResponse)} мин`}</td><td>${pointPlan?.plan_amount === null || pointPlan?.plan_amount === undefined ? '—' : money(Number(pointPlan.plan_amount))}</td><td>${money(pointExpense)}</td></tr>`;
  }).join('');
  const leadCounts = shownPoints.map((point) => ({ point, count: visibleLeads.filter((lead) => lead.point_id === point.id).length }));
  const maxLeadCount = Math.max(1, ...leadCounts.map((item) => item.count));
  const leadBars = [...leadCounts].sort((a, b) => b.count - a.count).map(({ point, count }) => `<div class="bar-row"><span>${esc(point.city)} · ${esc(point.point_name)}</span><div class="bar-track"><i style="width:${Math.round(count / maxLeadCount * 100)}%"></i></div><strong>${count}</strong></div>`).join('');
  const dealStageCounts = new Map<string, number>();
  for (const deal of visibleDeals) {
    if (!deal.stage_id) continue;
    const key = `${Number(deal.category_id || 0)}:${deal.stage_id}`;
    dealStageCounts.set(key, (dealStageCounts.get(key) ?? 0) + 1);
  }
  const stageByKey = new Map(dealStages.map((stage) => [`${Number(stage.category_id)}:${stage.stage_id}`, stage]));
  const currentConsultationStages = visibleCurrentDeals.map((deal) => ({
    deal,
    name: stageByKey.get(`${Number(deal.category_id || 0)}:${deal.stage_id}`)?.stage_name.toLocaleLowerCase('ru').replace(/ё/g, 'е') ?? '',
  }));
  const consultationScheduled = currentConsultationStages.filter(({ name }) => name.includes('консультац') && name.includes('назнач')).length;
  const consultationConducted = currentConsultationStages.filter(({ name }) => name.includes('консультац') && name.includes('проведен')).length;
  const stageRows = dealStages
    .filter((stage) => !directionFilter || stage.direction === directionFilter)
    .map((stage) => {
      const key = `${Number(stage.category_id)}:${stage.stage_id}`;
      const pipelineLabel = directions[stage.direction ?? ''] ?? stage.category_name;
      return { key, categoryId: Number(stage.category_id), sortOrder: Number(stage.sort_order || 0), label: `${pipelineLabel} · ${stage.stage_name}`, count: dealStageCounts.get(key) ?? 0 };
    });
  for (const [key, count] of dealStageCounts) {
    if (stageByKey.has(key)) continue;
    const deal = visibleDeals.find((item) => `${Number(item.category_id || 0)}:${item.stage_id}` === key);
    if (!deal) continue;
    const pipelineLabel = directions[deal.direction ?? ''] ?? `Воронка ${Number(deal.category_id || 0)}`;
    stageRows.push({ key, categoryId: Number(deal.category_id || 0), sortOrder: 9999, label: `${pipelineLabel} · ${deal.stage_id}`, count });
  }
  const maxStageCount = Math.max(1, ...stageRows.map((item) => item.count));
  const stageBars = stageRows.sort((a, b) => a.categoryId - b.categoryId || a.sortOrder - b.sortOrder).map(({ label, count }) => `<div class="bar-row"><span title="${esc(label)}">${esc(label)}</span><div class="bar-track"><i style="width:${Math.round(count / maxStageCount * 100)}%"></i></div><strong>${count}</strong></div>`).join('');
  const funnelSteps = [
    { label: 'Новые обращения', count: visibleLeads.length },
    { label: 'Проведена консультация', count: consultations },
    { label: 'Подали заявку в банк', count: bankApps },
    { label: 'Есть результат «одобрено»', count: approvedLeads },
  ];
  const funnelBars = funnelSteps.map((step, index) => {
    const previous = index ? funnelSteps[index - 1].count : visibleLeads.length;
    const conversion = index ? (previous ? Math.round(step.count / previous * 100) : 0) : null;
    return `<div class="funnel-step"><div class="funnel-step-label"><span>${esc(step.label)}</span><strong>${step.count}</strong></div><div class="bar-track"><i style="width:${Math.round(step.count / maxLeadCount * 100)}%"></i></div><small>${conversion === null ? 'База для расчёта конверсии' : `${conversion}% от предыдущего этапа`}</small></div>`;
  }).join('');
  const taskCounts = shownPoints.map((point) => {
    const pointTasks = visibleActivities.filter((activity) => activity.point_id === point.id);
    return { point, done: pointTasks.filter((activity) => activity.is_completed).length, late: pointTasks.filter(isOverdue).length };
  }).sort((a, b) => (b.done + b.late) - (a.done + a.late));
  const maxTaskCount = Math.max(1, ...taskCounts.map((item) => item.done + item.late));
  const taskBars = taskCounts.filter((item) => item.done + item.late > 0).map(({ point, done, late }) => `<div class="compare-row"><span>${esc(point.city)} · ${esc(point.point_name)}</span><div class="compare-track" aria-label="${done} закрыто, ${late} просрочено"><i class="compare-done" style="width:${Math.round(done / maxTaskCount * 100)}%"></i><i class="compare-late" style="width:${Math.round(late / maxTaskCount * 100)}%"></i></div><strong>${done} / ${late}</strong></div>`).join('');
  const actorKeys = [...new Set([
    ...visibleLeads.map((item) => actorLabel(item.broker_name, item.broker_bitrix_user_id)),
    ...visibleDeals.map((item) => actorLabel(item.broker_name, item.broker_bitrix_user_id)),
    ...visibleActivities.map((item) => actorLabel(item.broker_name, item.broker_bitrix_user_id ?? item.responsible_user_id)),
    ...localReports.filter((item) => item.report_type === 'daily_broker').map((item) => actorLabel(item.broker_name, item.broker_bitrix_user_id)),
  ].filter((label) => label !== 'Не указан'))].sort((a, b) => a.localeCompare(b, 'ru'));
  const actorRows = actorKeys.map((actor) => {
    const match = (name: string | null, id: number | null) => actorLabel(name, id) === actor;
    const actorLeads = visibleLeads.filter((item) => match(item.broker_name, item.broker_bitrix_user_id));
    const actorDeals = visibleDeals.filter((item) => match(item.broker_name, item.broker_bitrix_user_id));
    const actorTasks = visibleActivities.filter((item) => match(item.broker_name, item.broker_bitrix_user_id ?? item.responsible_user_id));
    const actorReports = localReports.filter((item) => item.report_type === 'daily_broker' && match(item.broker_name, item.broker_bitrix_user_id));
    return `<tr><td><strong>${esc(actor)}</strong></td><td>${actorLeads.length}</td><td>${actorDeals.length}</td><td>${actorTasks.length}</td><td>${actorTasks.filter(isOverdue).length}</td><td>${actorReports.reduce((sum, item) => sum + item.outside_crm_bank_apps, 0)}</td></tr>`;
  }).join('');
  const expenseRows = [...localExpenses].sort((a, b) => b.expense_date.localeCompare(a.expense_date)).slice(0, 6).map((expense) => `<tr><td>${esc(expense.expense_date)}</td><td>${esc(pointLabel(expense.point_id))}</td><td>${esc(expense.source || '—')}</td><td>${esc(expense.utm_campaign || '—')}</td><td>${money(Number(expense.amount || 0))}</td></tr>`).join('');
  const defaultPointId = pointFilter || (cityPoints.length === 1 ? cityPoints[0].id : '');
  const scopedPointOptions = cityPoints.map((point) => `<option value="${esc(point.id)}" ${point.id === defaultPointId ? 'selected' : ''}>${esc(point.city)} · ${esc(point.point_name)} — ${esc(point.franchisee_label)}</option>`).join('');

  root.innerHTML = `
  <div class="app-shell">
    <aside class="sidebar"><div class="sidebar-brand"><div class="brand-mark small">BG</div><div><strong>Baspana Group</strong><span>Отчётная платформа</span></div></div><nav class="side-nav"><a class="active" href="#overview">Обзор</a>${canSubmitReports ? '<a href="#manual-entry">Внести отчёт</a>' : ''}<a href="#manual-history">История</a><a href="#marketing">Маркетинг</a></nav><div class="side-bottom"><span class="role-pill">${esc(roleName(currentRole))}</span><span class="user-email">${esc(currentSession?.user.email)}</span><button class="text-button" id="sign-out">Выйти из кабинета</button></div></aside>
    <main class="main-area">
      <header class="topbar"><div><p class="eyebrow">Отчётность филиалов</p><h1>Добрый день</h1><p class="muted">Показатели CRM и ручные отчёты за ${esc(monthText)}</p></div><div class="topbar-actions">${globalRoles.includes(currentRole) ? '<button class="secondary-button" id="sync-bitrix">Обновить из Bitrix24</button>' : ''}<button class="avatar">${esc((currentSession?.user.email?.[0] ?? 'B').toUpperCase())}</button></div></header>
      <div id="sync-status" class="sync-status" role="status"></div>
      <section class="filter-panel" aria-label="Фильтры отчёта"><label>Период<input id="month-filter" type="month" value="${esc(month)}" /></label><label>Город<select id="city-filter"><option value="">Все доступные города</option>${cities.map((city) => `<option value="${esc(city)}" ${cityFilter === city ? 'selected' : ''}>${esc(city)}</option>`).join('')}</select></label><label>Франчайзи / точка<select id="point-filter"><option value="">Все доступные точки</option>${cityPoints.map((point) => `<option value="${esc(point.id)}" ${pointFilter === point.id ? 'selected' : ''}>${esc(point.bitrix_profile_name || point.franchisee_label)} · ${esc(point.point_name)}</option>`).join('')}</select></label><label>Направление<select id="direction-filter"><option value="">Все направления</option>${Object.entries(directions).map(([key, value]) => `<option value="${key}" ${directionFilter === key ? 'selected' : ''}>${esc(value)}</option>`).join('')}</select></label></section>
      <section class="metrics-grid" id="overview"><article class="metric-card accent-card"><span>Консультация назначена</span><strong>${consultationScheduled}</strong><small>Сейчас на этапе Bitrix24 · все даты</small></article><article class="metric-card accent-card"><span>Консультация проведена</span><strong>${consultationConducted}</strong><small>Сейчас на этапе Bitrix24 · все даты</small></article><article class="metric-card"><span>Заявки из CRM</span><strong>${visibleLeads.length}</strong><small>За выбранный месяц</small></article><article class="metric-card"><span>Заявки в банк</span><strong>${bankApps}</strong><small>Дата подачи в CRM</small></article><article class="metric-card"><span>Успешные сделки</span><strong>${wonDeals.length}</strong><small>Стадия Bitrix24 за выбранный месяц</small></article><article class="metric-card"><span>Просроченные действия</span><strong>${overdue}</strong><small>${onTime} действий закрыто в срок</small></article><article class="metric-card"><span>Конверсия в консультацию</span><strong>${visibleLeads.length ? Math.round(consultations / visibleLeads.length * 100) : 0}%</strong><small>По датам в карточках лидов</small></article><article class="metric-card"><span>Конверсия в заявку</span><strong>${consultations ? Math.round(bankApps / consultations * 100) : 0}%</strong><small>Заявки в банк / консультации</small></article><article class="metric-card"><span>Доля одобрений</span><strong>${bankApps ? Math.round(approvedLeads / bankApps * 100) : 0}%</strong><small>Одобрения / заявки в банк</small></article></section>
      <section class="content-card"><div class="section-heading"><div><p class="eyebrow">Сводка по точкам</p><h2>Работа филиалов</h2></div><span class="subtle-count">${shownPoints.length} точек</span></div>${perPoint ? `<div class="table-wrap"><table><thead><tr><th>Точка / профиль Bitrix</th><th>Лиды</th><th>Сделки</th><th>Успешные / план</th><th>Просрочки</th><th>Первый контакт</th><th>План суммы</th><th>Реклама</th></tr></thead><tbody>${perPoint}</tbody></table></div>` : '<p class="empty-state">Нет точек, доступных вашему аккаунту. Попросите УК назначить точку.</p>'}</section>
      <section class="content-card"><div class="section-heading"><div><p class="eyebrow">Визуальное сравнение</p><h2>Новые лиды по точкам</h2></div><span class="subtle-count">${esc(monthText)}</span></div>${leadBars ? `<div class="bar-chart">${leadBars}</div>` : '<p class="empty-state">Нет доступных точек.</p>'}</section>
      <section class="content-card"><div class="section-heading"><div><p class="eyebrow">Текущий этап сделки в Bitrix24</p><h2>Заявки по этапам воронки</h2><p class="muted">Показаны сделки, созданные в выбранном месяце, сгруппированные по их текущему этапу. Город, точка и направление учитываются в фильтрах выше.</p></div></div>${stageBars ? `<div class="bar-chart stage-chart">${stageBars}</div>` : '<p class="empty-state">Названия этапов ещё не загружены. Нажмите «Обновить из Bitrix24».</p>'}</section>
      <div class="analysis-grid"><section class="content-card"><div class="section-heading"><div><p class="eyebrow">Конверсия обращений</p><h2>Воронка продаж</h2></div></div><div class="funnel-chart">${funnelBars}</div><p class="chart-note">Конверсия считается от предыдущего этапа по выбранному месяцу и фильтрам.</p></section><section class="content-card"><div class="section-heading"><div><p class="eyebrow">Операционная нагрузка</p><h2>Действия по точкам</h2></div></div><div class="chart-legend"><span><i class="legend-done"></i>Закрыто</span><span><i class="legend-late"></i>Просрочено</span></div>${taskBars ? `<div class="compare-chart">${taskBars}</div>` : '<p class="empty-state">За выбранный период нет действий.</p>'}<p class="chart-note">Сравнение задач и действий по Bitrix24.</p></section></div>
      <section class="content-card"><div class="section-heading"><div><p class="eyebrow">Ответственный в карточке — франчайзи</p><h2>Работа брокеров</h2><p class="muted">Лиды и сделки считаются по отдельному полю «Брокер». Действия — по ответственному в задаче. Вручную добавляются только результаты вне CRM.</p></div></div>${actorRows ? `<div class="table-wrap"><table><thead><tr><th>Брокер / сотрудник</th><th>Лиды</th><th>Сделки</th><th>Действия</th><th>Просрочки</th><th>Заявки в банк вне CRM</th></tr></thead><tbody>${actorRows}</tbody></table></div>` : '<p class="empty-state">Сводка появится после настройки поля «Брокер» в Bitrix и отправки первых отчётов.</p>'}</section>
      ${canSubmitReports ? `<section class="content-card entry-card" id="manual-entry"><div class="section-heading"><div><p class="eyebrow">Ручные показатели из шаблона BGDP</p><h2 id="report-form-heading">Новый отчёт</h2><p class="muted">Выберите тип отчёта и точку, затем заполните показатели. Вне CRM учитывайте только отдельные обращения. Не вносите ФИО и телефоны клиентов.</p></div></div><div class="tip-strip"><span>01 · Точка подставится сама, если она у вас одна</span><span>02 · Черновик сохранится в общей базе</span><span>03 · Все записи доступны в истории</span></div><form id="report-form" class="report-form"><label>Тип отчёта<select id="report-type" name="report_type">${allowedReportTypes.map((type) => `<option value="${type}">${esc(reportTypeLabel(type))}</option>`).join('')}</select></label><label>Точка<select name="point_id" required><option value="">Выберите точку</option>${scopedPointOptions}</select></label><div class="wide-field" id="report-fields"></div><div class="wide-field form-actions"><button class="primary-button" id="submit-report" type="submit">Отправить отчёт</button><button class="secondary-button" id="save-report-draft" type="button">Сохранить черновик</button><button class="text-button" id="new-report" type="button">Новый отчёт</button><span class="form-message" role="status"></span></div></form></section>` : ''}
      <section class="content-card" id="manual-history"><div class="section-heading"><div><p class="eyebrow">База сохранённых записей</p><h2>История отчётов</h2><p class="muted">Показываются отчёты за выбранный сверху месяц. Выберите другой месяц, чтобы открыть более раннюю историю.</p></div><button class="secondary-button" id="export-reports" type="button">Скачать CSV</button></div><div class="history-toolbar"><label>Поиск<input id="report-search" type="search" placeholder="Точка, сотрудник или текст отчёта" /></label><label>Тип<select id="report-type-filter"><option value="">Все типы</option><option value="daily_broker">Брокер · ежедневно</option><option value="weekly_mentor">Ментор · еженедельно</option><option value="monthly_franchisee">Франчайзи · ежемесячно</option></select></label><label>Статус<select id="report-status-filter"><option value="">Все статусы</option><option value="draft">Черновик</option><option value="submitted">Отправлен</option><option value="reviewed">Проверен</option></select></label><span class="subtle-count" id="report-history-count"></span></div><div class="table-wrap"><table><thead><tr><th>Дата</th><th>Точка</th><th>Тип</th><th>Отправил</th><th>Кратко</th><th>Статус</th><th>Действия</th></tr></thead><tbody id="report-history-rows"></tbody></table></div><p class="empty-state" id="report-history-empty" hidden>За выбранный период ничего не найдено.</p><p class="form-message" id="report-save-feedback" role="status"></p><dialog id="report-dialog" class="report-dialog"><div id="report-dialog-body"></div></dialog></section>
      <section class="content-card entry-card" id="marketing"><div class="section-heading"><div><p class="eyebrow">Расходы из BGDP</p><h2>Маркетинговые расходы</h2><p class="muted">Расходы вводятся вручную; по UTM-кампаниям их можно сопоставлять с лидами из CRM.</p></div><div class="marketing-total"><strong>${money(marketingTotal)}</strong><small>CPL с UTM: ${cpl === null ? 'нет данных' : money(cpl)}</small></div></div>${canWriteMarketing ? `<form id="expense-form" class="report-form"><label>Дата<input name="expense_date" type="date" value="${today()}" required /></label><label>Точка<select name="point_id" required><option value="">Выберите точку</option>${scopedPointOptions}</select></label><label>Источник<input name="source" maxlength="100" placeholder="Instagram, TikTok…" /></label><label>UTM campaign<input name="utm_campaign" maxlength="160" placeholder="например astana1_mortgage" /></label><label>Расход, ₸<input name="amount" type="number" min="0" step="100" value="0" required /></label><label class="wide-field">Кампания / комментарий<textarea name="comment" rows="2" maxlength="1000"></textarea></label><div class="wide-field form-actions"><button class="primary-button" type="submit">Сохранить расход</button><span class="form-message" role="status"></span></div></form>` : '<p class="empty-state">Вносить рекламные расходы может франчайзи своей точки или управляющая компания.</p>'}${expenseRows ? `<div class="table-wrap marketing-history"><table><thead><tr><th>Дата</th><th>Точка</th><th>Источник</th><th>UTM campaign</th><th>Расход</th></tr></thead><tbody>${expenseRows}</tbody></table></div>` : '<p class="empty-state">Пока нет расходов за выбранный период.</p>'}</section>
      <footer class="page-footer">Синхронизация Bitrix24 выбирает отчётные поля без телефонов и имён клиентов. Не распределённые по точкам записи остаются видны только УК/РОП.</footer>
    </main>
  </div>`;

  initReportFields();
  renderReportHistory(localReports);
  document.querySelector('#sign-out')!.addEventListener('click', () => void supabase!.auth.signOut());
  document.querySelector<HTMLSelectElement>('#city-filter')!.addEventListener('change', (event) => { cityFilter = (event.target as HTMLSelectElement).value; pointFilter = ''; renderDashboard(document.querySelector<HTMLInputElement>('#month-filter')!.value); });
  document.querySelector<HTMLSelectElement>('#point-filter')!.addEventListener('change', (event) => { pointFilter = (event.target as HTMLSelectElement).value; renderDashboard(document.querySelector<HTMLInputElement>('#month-filter')!.value); });
  document.querySelector<HTMLSelectElement>('#direction-filter')!.addEventListener('change', (event) => { directionFilter = (event.target as HTMLSelectElement).value; renderDashboard(document.querySelector<HTMLInputElement>('#month-filter')!.value); });
  document.querySelector<HTMLInputElement>('#month-filter')!.addEventListener('change', (event) => void loadData((event.target as HTMLInputElement).value));
  document.querySelector<HTMLFormElement>('#report-form')?.addEventListener('submit', (event) => void submitReport(event));
  document.querySelector<HTMLButtonElement>('#save-report-draft')?.addEventListener('click', () => void saveReport('draft'));
  document.querySelector<HTMLButtonElement>('#new-report')?.addEventListener('click', resetReportForm);
  document.querySelector<HTMLInputElement>('#report-search')!.addEventListener('input', () => renderReportHistory(localReports));
  document.querySelector<HTMLSelectElement>('#report-type-filter')!.addEventListener('change', () => renderReportHistory(localReports));
  document.querySelector<HTMLSelectElement>('#report-status-filter')!.addEventListener('change', () => renderReportHistory(localReports));
  document.querySelector<HTMLButtonElement>('#export-reports')!.addEventListener('click', () => exportReportHistory(localReports));
  document.querySelector<HTMLElement>('#report-history-rows')!.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    const openId = target.closest<HTMLElement>('[data-report-open]')?.dataset.reportOpen;
    const resumeId = target.closest<HTMLElement>('[data-report-resume]')?.dataset.reportResume;
    if (openId) { const report = localReports.find((item) => item.id === openId); if (report) renderReportDetails(report); }
    if (resumeId) loadDraftIntoForm(resumeId);
  });
  document.querySelector<HTMLDialogElement>('#report-dialog')!.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    if (target.closest('[data-dialog-close]')) (event.currentTarget as HTMLDialogElement).close();
    const reviewId = target.closest<HTMLElement>('[data-report-review]')?.dataset.reportReview;
    if (reviewId) void markReportReviewed(reviewId);
  });
  document.querySelector<HTMLDialogElement>('#report-dialog')!.addEventListener('click', (event) => {
    if (event.target === event.currentTarget) (event.currentTarget as HTMLDialogElement).close();
  });
  document.querySelector<HTMLFormElement>('#expense-form')?.addEventListener('submit', (event) => void submitExpense(event));
  document.querySelector<HTMLButtonElement>('#sync-bitrix')?.addEventListener('click', () => void syncBitrix());
}

function initReportFields(): void {
  const form = document.querySelector<HTMLFormElement>('#report-form');
  const typeSelect = form?.querySelector<HTMLSelectElement>('#report-type');
  const host = form?.querySelector<HTMLElement>('#report-fields');
  // Marketing does not submit manual reports, so its page has no report form.
  if (!form || !typeSelect || !host) return;
  const renderFields = () => {
    const type = typeSelect.value;
    if (type === 'daily_broker') host.innerHTML = `<div class="report-form"><label>Дата отчёта<input name="report_date" type="date" value="${today()}" required /></label><label>Брокер<input name="broker_name" maxlength="120" placeholder="ФИО брокера" /></label><label>Новые обращения вне CRM<input name="outside_crm_leads" type="number" min="0" value="0" /></label><label>Консультации вне CRM<input name="outside_crm_consultations" type="number" min="0" value="0" /></label><label>Заявки в банк вне CRM<input name="outside_crm_bank_apps" type="number" min="0" value="0" /></label><label>Одобрения вне CRM<input name="outside_crm_approvals" type="number" min="0" value="0" /></label><label>Отказы вне CRM<input name="outside_crm_refusals" type="number" min="0" value="0" /></label><label class="wide-field">Итог дня<textarea name="daily_summary" rows="2" maxlength="1500" placeholder="Коротко: что обработано и чем закончился день"></textarea></label><label>Сложности / помощь<textarea name="challenges" rows="2" maxlength="1500" placeholder="Если нет — оставьте пустым"></textarea></label><label>Приоритет на завтра<textarea name="priority_tomorrow" rows="2" maxlength="1000"></textarea></label><label class="wide-field">ID лидов / сделок, если есть<input name="linked_crm_ids" maxlength="500" placeholder="Например: 2451, 2457" /></label><label>Отчёт отправил<input name="submitted_by_name" maxlength="120" /></label></div>`;
    else if (type === 'weekly_mentor') host.innerHTML = `<div class="report-form"><label>Неделя с<input name="week_start" type="date" value="${today()}" required /></label><label>Неделя по<input name="week_end" type="date" required /></label><label>Ментор<input name="mentor_name" maxlength="120" /></label><label>Встречи с брокерами<input name="meetings_with_brokers" type="number" min="0" value="0" /></label><label>Разобранные кейсы<input name="cases_reviewed" type="number" min="0" value="0" /></label><label>Эскалации в УК<input name="escalations_to_uk" type="number" min="0" value="0" /></label><label>Проверки точки<input name="point_checks" type="number" min="0" value="0" /></label><label class="wide-field">Риски / итоги проверки<textarea name="risks" rows="2" maxlength="2000"></textarea></label><label>Что решить УК<textarea name="uk_decisions" rows="2" maxlength="1500"></textarea></label><label>Задачи на следующую неделю<textarea name="next_week_tasks" rows="2" maxlength="1500"></textarea></label><label>Срок задачи<input name="task_due_date" type="date" /></label><label>Статус задачи<input name="task_status" maxlength="80" /></label></div>`;
    else host.innerHTML = `<div class="report-form"><label>Месяц (укажите первое число)<input name="report_date" type="date" value="${monthStart()}" required /></label><label>План успешных сделок, шт.<input name="plan_successful_deals" type="number" min="0" value="0" required /></label><label>План суммы, ₸<input name="plan_amount" type="number" min="0" step="1000" value="0" required /></label><label>Утвердил<input name="approved_by" maxlength="120" /></label><label>Дата утверждения<input name="approved_at" type="date" /></label><label class="wide-field">Комментарий / основание<textarea name="plan_note" rows="2" maxlength="1500"></textarea></label></div>`;
  };
  typeSelect.addEventListener('change', () => {
    if (editingReportId) { editingReportId = null; setFormMessage('Исходный черновик сохранён. Создаётся новый отчёт.'); }
    renderFields();
    applyReportPointDefaults();
    updateReportFormMode();
  });
  document.querySelector<HTMLSelectElement>('#report-form select[name="point_id"]')?.addEventListener('change', () => applyReportPointDefaults());
  renderFields();
  applyReportPointDefaults();
  updateReportFormMode();
}

function applyReportPointDefaults(): void {
  const form = document.querySelector<HTMLFormElement>('#report-form');
  if (!form) return;
  const pointId = String(new FormData(form).get('point_id') || '');
  const point = points.find((item) => item.id === pointId);
  if (!point) return;
  const broker = form.elements.namedItem('broker_name') as HTMLInputElement | null;
  const mentor = form.elements.namedItem('mentor_name') as HTMLInputElement | null;
  if (broker) broker.value = point.broker_label ?? '';
  if (mentor) mentor.value = point.mentor_label ?? '';
}

function updateReportFormMode(): void {
  const editing = Boolean(editingReportId);
  const heading = document.querySelector<HTMLElement>('#report-form-heading');
  const submit = document.querySelector<HTMLButtonElement>('#submit-report');
  const draft = document.querySelector<HTMLButtonElement>('#save-report-draft');
  if (heading) heading.textContent = editing ? 'Продолжить черновик' : 'Новый отчёт';
  if (submit) submit.textContent = editing ? 'Отправить сохранённый отчёт' : 'Отправить отчёт';
  if (draft) draft.textContent = editing ? 'Обновить черновик' : 'Сохранить черновик';
}

function resetReportForm(): void {
  const form = document.querySelector<HTMLFormElement>('#report-form');
  if (!form) return;
  editingReportId = null;
  form.reset();
  document.querySelector<HTMLSelectElement>('#report-type')?.dispatchEvent(new Event('change'));
  setFormMessage('');
  updateReportFormMode();
  document.querySelector('#manual-entry')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function loadDraftIntoForm(reportId: string, message = 'Черновик открыт. Заполните его и отправьте, когда будете готовы.'): void {
  const report = reports.find((item) => item.id === reportId);
  const form = document.querySelector<HTMLFormElement>('#report-form');
  if (!report || report.status !== 'draft' || report.created_by !== currentSession?.user.id || !form) return;
  const typeSelect = document.querySelector<HTMLSelectElement>('#report-type')!;
  typeSelect.value = report.report_type;
  typeSelect.dispatchEvent(new Event('change'));
  for (const [key, value] of Object.entries(report)) {
    const field = form.elements.namedItem(key);
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement) {
      field.value = key === 'broker_name'
        ? actorLabel(report.broker_name, report.broker_bitrix_user_id)
        : value === null || value === undefined ? '' : String(value);
    }
  }
  editingReportId = report.id;
  updateReportFormMode();
  setFormMessage(message);
  document.querySelector('#manual-entry')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function formNumber(data: FormData, key: string): number { return Math.max(0, Number(data.get(key) || 0)); }
function formText(data: FormData, key: string): string | null { return String(data.get(key) || '').trim() || null; }
function formDate(data: FormData, key: string): string | null { return String(data.get(key) || '').trim() || null; }

async function submitReport(event: Event): Promise<void> {
  event.preventDefault();
  await saveReport('submitted');
}

function reportPayload(form: HTMLFormElement, status: 'draft' | 'submitted'): Record<string, unknown> {
  const data = new FormData(form);
  const type = String(data.get('report_type') || 'daily_broker');
  return {
    point_id: String(data.get('point_id') || ''), report_date: formDate(data, 'report_date') ?? formDate(data, 'week_start') ?? today(), report_type: type,
    broker_name: formText(data, 'broker_name'), broker_bitrix_user_id: Number(data.get('broker_bitrix_user_id')) || null,
    outside_crm_leads: formNumber(data, 'outside_crm_leads'), outside_crm_consultations: formNumber(data, 'outside_crm_consultations'), outside_crm_bank_apps: formNumber(data, 'outside_crm_bank_apps'), outside_crm_approvals: formNumber(data, 'outside_crm_approvals'), outside_crm_refusals: formNumber(data, 'outside_crm_refusals'),
    daily_summary: formText(data, 'daily_summary'), challenges: formText(data, 'challenges'), priority_tomorrow: formText(data, 'priority_tomorrow'), linked_crm_ids: formText(data, 'linked_crm_ids'), submitted_by_name: formText(data, 'submitted_by_name'), status,
    week_start: formDate(data, 'week_start'), week_end: formDate(data, 'week_end'), mentor_name: formText(data, 'mentor_name'), meetings_with_brokers: formNumber(data, 'meetings_with_brokers'), cases_reviewed: formNumber(data, 'cases_reviewed'), escalations_to_uk: formNumber(data, 'escalations_to_uk'), point_checks: formNumber(data, 'point_checks'), risks: formText(data, 'risks'), uk_decisions: formText(data, 'uk_decisions'), next_week_tasks: formText(data, 'next_week_tasks'), task_due_date: formDate(data, 'task_due_date'), task_status: formText(data, 'task_status'),
    plan_successful_deals: type === 'monthly_franchisee' ? formNumber(data, 'plan_successful_deals') : null, plan_amount: type === 'monthly_franchisee' ? formNumber(data, 'plan_amount') : null, approved_by: formText(data, 'approved_by'), approved_at: formDate(data, 'approved_at'), plan_note: formText(data, 'plan_note'), created_by: currentSession!.user.id,
  };
}

async function saveReport(status: 'draft' | 'submitted'): Promise<void> {
  if (!supabase || !currentSession || busy) return;
  const form = document.querySelector<HTMLFormElement>('#report-form');
  if (!form) return;
  const pointId = String(new FormData(form).get('point_id') || '');
  if (!pointId) { setFormMessage('Выберите точку, чтобы сохранить отчёт.'); (form.elements.namedItem('point_id') as HTMLSelectElement | null)?.focus(); return; }
  if (status === 'submitted' && !form.reportValidity()) return;
  const payload = reportPayload(form, status);
  const saveButton = document.querySelector<HTMLButtonElement>(status === 'draft' ? '#save-report-draft' : '#submit-report');
  if (saveButton) saveButton.disabled = true;
  busy = true;
  setFormMessage(status === 'draft' ? 'Сохраняю черновик…' : 'Отправляю отчёт…');
  try {
    const result = editingReportId
      ? await supabase.from('manual_reports').update(payload).eq('id', editingReportId).eq('created_by', currentSession.user.id).select('id').single()
      : await supabase.from('manual_reports').insert(payload).select('id').single();
    if (result.error || !result.data) {
      const errorText = result.error?.message || '';
      setFormMessage(errorText.includes('row-level security') ? 'У этого аккаунта нет права сохранять отчёт по выбранной точке.' : 'Не удалось сохранить отчёт. Проверьте точку и подключение.');
      return;
    }
    const savedId = result.data.id as string;
    const reportMonth = String(payload.report_date).slice(0, 7);
    if (status === 'submitted') editingReportId = null;
    busy = false;
    await loadData(reportMonth);
    if (status === 'draft') loadDraftIntoForm(savedId, 'Черновик сохранён в общей базе. Можно вернуться к нему из истории.');
    else {
      const feedback = document.querySelector<HTMLElement>('#report-save-feedback');
      if (feedback) feedback.textContent = 'Отчёт отправлен и сохранён в истории.';
      document.querySelector('#manual-history')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  } catch {
    setFormMessage('Не удалось сохранить отчёт. Попробуйте ещё раз.');
  } finally {
    busy = false;
    if (saveButton?.isConnected) saveButton.disabled = false;
  }
}

async function markReportReviewed(reportId: string): Promise<void> {
  if (!supabase || !globalRoles.includes(currentRole)) return;
  const { error } = await supabase.from('manual_reports').update({ status: 'reviewed' }).eq('id', reportId);
  if (error) return;
  const month = document.querySelector<HTMLInputElement>('#month-filter')?.value ?? currentMonth();
  await loadData(month);
  const feedback = document.querySelector<HTMLElement>('#report-save-feedback');
  if (feedback) feedback.textContent = 'Отчёт отмечен как проверенный.';
}

function exportReportHistory(localReports: ManualReport[]): void {
  const search = String(document.querySelector<HTMLInputElement>('#report-search')?.value || '').trim().toLocaleLowerCase('ru');
  const type = String(document.querySelector<HTMLSelectElement>('#report-type-filter')?.value || '');
  const status = String(document.querySelector<HTMLSelectElement>('#report-status-filter')?.value || '');
  const filtered = localReports.filter((report) => {
    const haystack = `${reportTypeLabel(report.report_type)} ${reportAuthor(report)} ${pointLabel(report.point_id)} ${reportSummary(report)} ${reportStatusLabel(report.status)}`.toLocaleLowerCase('ru');
    return (!search || haystack.includes(search)) && (!type || report.report_type === type) && (!status || report.status === status);
  });
  const cell = (value: unknown) => { let text = String(value ?? ''); if (/^[=+@\-]/.test(text)) text = `'${text}`; return `"${text.replace(/"/g, '""')}"`; };
  const lines = [['Дата', 'Точка', 'Тип', 'Сотрудник', 'Статус', 'Сводка'], ...filtered.map((report) => [report.report_date, pointLabel(report.point_id), reportTypeLabel(report.report_type), reportAuthor(report), reportStatusLabel(report.status), reportSummary(report)])];
  const csv = '\uFEFF' + lines.map((line) => line.map(cell).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url; link.download = `BGDP_reports_${document.querySelector<HTMLInputElement>('#month-filter')?.value || currentMonth()}.csv`; link.click();
  URL.revokeObjectURL(url);
}

async function submitExpense(event: Event): Promise<void> {
  event.preventDefault();
  if (!supabase || !currentSession || busy) return;
  const form = event.currentTarget as HTMLFormElement;
  const data = new FormData(form);
  const payload = { point_id: String(data.get('point_id') || ''), expense_date: String(data.get('expense_date') || today()), source: formText(data, 'source'), utm_campaign: formText(data, 'utm_campaign'), amount: formNumber(data, 'amount'), comment: formText(data, 'comment'), created_by: currentSession.user.id };
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  button.disabled = true;
  const target = form.querySelector<HTMLElement>('.form-message');
  if (target) target.textContent = 'Сохраняю расход…';
  const { error } = await supabase.from('marketing_expenses').insert(payload);
  if (target) target.textContent = error ? 'Не удалось сохранить расход. Проверьте точку и доступ.' : 'Расход сохранён.';
  if (!error) await loadData(document.querySelector<HTMLInputElement>('#month-filter')?.value ?? currentMonth());
  button.disabled = false;
}

async function syncBitrix(): Promise<void> {
  if (!supabase || busy) return;
  let button = document.querySelector<HTMLButtonElement>('#sync-bitrix');
  const status = document.querySelector<HTMLElement>('#sync-status');
  if (!button || !status) return;
  busy = true; button.disabled = true;
  let leadStart: number | null = 0; let dealStart: number | null = 0; let activityStart: number | null = 0;
  let totalLeads = 0; let totalDeals = 0; let totalActivities = 0; let unmatched = 0; let calls = 0;
  let stageSyncWarning = '';
  try {
    status.textContent = 'Синхронизирую заявки и сделки…';
    do {
      const { data, error } = await supabase.functions.invoke('bitrix-sync', { body: { leadStart, dealStart } });
      if (error) throw error;
      if (data.stageSyncWarning) stageSyncWarning = String(data.stageSyncWarning);
      totalLeads += Number(data.leadsUpserted || 0); totalDeals += Number(data.dealsUpserted || 0);
      unmatched += Number(data.unmatchedLeadOwners || 0) + Number(data.unmatchedDealOwners || 0);
      leadStart = data.leadNext ?? null; dealStart = data.dealNext ?? null; calls += 1;
      status.textContent = `Заявки: ${totalLeads}; сделки: ${totalDeals}. Загружаю следующую страницу…`;
    } while ((leadStart !== null || dealStart !== null) && calls < 500);
    if (calls >= 500 && (leadStart !== null || dealStart !== null)) throw new Error('CRM-синхронизация остановлена на лимите пакетов. Запустите обновление ещё раз.');
    status.textContent = 'CRM загружена. Синхронизирую дела и активности…';
    calls = 0;
    do {
      const { data, error } = await supabase.functions.invoke('bitrix-sync', { body: { syncActivities: true, activityStart } });
      if (error) throw error;
      totalActivities += Number(data.activitiesUpserted || 0); unmatched += Number(data.unmatchedActivityOwners || 0);
      activityStart = data.activityNext ?? null; calls += 1;
      status.textContent = `Готово: ${totalLeads} заявок, ${totalDeals} сделок. Активности: ${totalActivities}…`;
    } while (activityStart !== null && calls < 500);
    if (calls >= 500 && activityStart !== null) throw new Error('Синхронизация активностей остановлена на лимите пакетов. Запустите обновление ещё раз.');
    await loadData(document.querySelector<HTMLInputElement>('#month-filter')?.value ?? currentMonth());
    const freshStatus = document.querySelector<HTMLElement>('#sync-status');
    if (freshStatus) freshStatus.textContent = stageSyncWarning
      ? `Данные CRM обновлены, но этапы не загрузились: ${stageSyncWarning}`
      : `Готово: ${totalLeads} заявок, ${totalDeals} сделок, ${totalActivities} активностей. Не привязано к точке: ${unmatched}.`;
  } catch (error) {
    status.textContent = `Синхронизация не завершена: ${error instanceof Error ? error.message : 'проверьте настройки Bitrix24 и сервера'}`;
  } finally {
    busy = false;
    button = document.querySelector<HTMLButtonElement>('#sync-bitrix');
    if (button) button.disabled = false;
  }
}

async function start(): Promise<void> {
  if (!configured || !supabase) return renderConfigNotice();
  const { data } = await supabase.auth.getSession();
  currentSession = data.session;
  if (currentSession) await loadData(); else renderLogin();
  supabase.auth.onAuthStateChange((event, session) => {
    currentSession = session;
    if (event === 'PASSWORD_RECOVERY') renderPasswordReset();
    else if (session) void loadData();
    else renderLogin();
  });
}

void start();
