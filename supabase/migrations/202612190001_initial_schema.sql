-- BGDP reporting platform. Apply in a new Supabase project.
create extension if not exists pgcrypto;

do $$ begin
  create type public.app_role as enum ('pending', 'uk', 'rop', 'franchisee', 'mentor', 'broker');
exception when duplicate_object then null; end $$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  display_name text,
  role public.app_role not null default 'pending',
  created_at timestamptz not null default now()
);

create table if not exists public.franchise_points (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  city text not null,
  point_name text not null,
  franchisee_label text not null,
  bitrix_profile_name text,
  mentor_label text,
  broker_label text,
  bitrix_franchisee_user_id bigint unique,
  bitrix_account_email text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.user_point_access (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  point_id uuid not null references public.franchise_points(id) on delete cascade,
  access_role public.app_role not null check (access_role in ('franchisee', 'mentor', 'broker')),
  direction text,
  created_at timestamptz not null default now(),
  unique (user_id, point_id, access_role, direction)
);

create table if not exists public.crm_direction_map (
  id uuid primary key default gen_random_uuid(),
  source_type text not null check (source_type in ('deal_category', 'lead_field')),
  source_code text not null,
  direction text not null check (direction in ('mortgage', 'builder', 'collateral', 'smb', 'franchise')),
  updated_at timestamptz not null default now(),
  unique (source_type, source_code)
);

create table if not exists public.crm_leads (
  bitrix_id bigint primary key,
  point_id uuid references public.franchise_points(id) on delete set null,
  direction text check (direction is null or direction in ('mortgage', 'builder', 'collateral', 'smb', 'franchise')),
  assigned_by_user_id bigint,
  broker_bitrix_user_id bigint,
  broker_name text,
  status_id text,
  source_id text,
  utm_campaign text,
  quality text,
  quality_reason text,
  first_contact_at timestamptz,
  consultation_at timestamptz,
  bank_application_at timestamptz,
  bank_result text,
  response_minutes integer,
  created_at timestamptz,
  synced_at timestamptz not null default now()
);

create table if not exists public.crm_deals (
  bitrix_id bigint primary key,
  point_id uuid references public.franchise_points(id) on delete set null,
  direction text check (direction is null or direction in ('mortgage', 'builder', 'collateral', 'smb', 'franchise')),
  assigned_by_user_id bigint,
  broker_bitrix_user_id bigint,
  broker_name text,
  category_id text,
  stage_id text,
  stage_semantic_id text,
  utm_campaign text,
  opportunity numeric(14,2),
  currency_id text,
  created_at timestamptz,
  closed_at timestamptz,
  synced_at timestamptz not null default now()
);

create table if not exists public.crm_activities (
  bitrix_id bigint primary key,
  point_id uuid references public.franchise_points(id) on delete set null,
  direction text check (direction is null or direction in ('mortgage', 'builder', 'collateral', 'smb', 'franchise')),
  owner_type_id text,
  owner_id bigint,
  broker_bitrix_user_id bigint,
  broker_name text,
  responsible_user_id bigint,
  activity_type text,
  created_at timestamptz,
  due_at timestamptz,
  is_completed boolean not null default false,
  completed_at timestamptz,
  synced_at timestamptz not null default now()
);

create table if not exists public.marketing_expenses (
  id uuid primary key default gen_random_uuid(),
  point_id uuid not null references public.franchise_points(id) on delete restrict,
  expense_date date not null,
  source text,
  utm_campaign text,
  amount numeric(14,2) not null default 0 check (amount >= 0),
  comment text,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now()
);

create table if not exists public.manual_reports (
  id uuid primary key default gen_random_uuid(),
  point_id uuid not null references public.franchise_points(id) on delete restrict,
  report_date date not null,
  report_type text not null check (report_type in ('daily_broker', 'weekly_mentor', 'monthly_franchisee')),
  broker_name text,
  broker_bitrix_user_id bigint,
  outside_crm_leads integer not null default 0 check (outside_crm_leads >= 0),
  outside_crm_consultations integer not null default 0 check (outside_crm_consultations >= 0),
  outside_crm_bank_apps integer not null default 0 check (outside_crm_bank_apps >= 0),
  outside_crm_approvals integer not null default 0 check (outside_crm_approvals >= 0),
  outside_crm_refusals integer not null default 0 check (outside_crm_refusals >= 0),
  daily_summary text,
  challenges text,
  priority_tomorrow text,
  linked_crm_ids text,
  submitted_by_name text,
  status text not null default 'submitted' check (status in ('draft', 'submitted', 'reviewed')),
  week_start date,
  week_end date,
  mentor_name text,
  meetings_with_brokers integer not null default 0 check (meetings_with_brokers >= 0),
  cases_reviewed integer not null default 0 check (cases_reviewed >= 0),
  escalations_to_uk integer not null default 0 check (escalations_to_uk >= 0),
  point_checks integer not null default 0 check (point_checks >= 0),
  risks text,
  uk_decisions text,
  next_week_tasks text,
  task_due_date date,
  task_status text,
  plan_successful_deals integer check (plan_successful_deals >= 0),
  plan_amount numeric(14,2) check (plan_amount >= 0),
  approved_by text,
  approved_at date,
  plan_note text,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now()
);

create index if not exists user_point_access_user_idx on public.user_point_access(user_id, point_id);
create index if not exists crm_leads_point_date_idx on public.crm_leads(point_id, created_at);
create index if not exists crm_deals_point_date_idx on public.crm_deals(point_id, created_at);
create index if not exists crm_activities_point_created_idx on public.crm_activities(point_id, created_at);
create index if not exists crm_activities_due_idx on public.crm_activities(point_id, due_at) where not is_completed;
create index if not exists marketing_expenses_point_date_idx on public.marketing_expenses(point_id, expense_date desc);
create index if not exists manual_reports_point_date_idx on public.manual_reports(point_id, report_date desc);

create or replace function public.current_app_role()
returns text
language sql stable security definer
set search_path = public
as $$ select role::text from public.profiles where id = auth.uid() $$;

create or replace function public.is_global_reader()
returns boolean
language sql stable security definer
set search_path = public
as $$ select coalesce(public.current_app_role() in ('uk', 'rop'), false) $$;

create or replace function public.can_access_point(p_point_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select public.is_global_reader() or exists (
    select 1 from public.user_point_access a
    where a.user_id = auth.uid() and a.point_id = p_point_id
  )
$$;

create or replace function public.can_access_point_direction(p_point_id uuid, p_direction text)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select public.is_global_reader() or exists (
    select 1 from public.user_point_access a
    where a.user_id = auth.uid()
      and a.point_id = p_point_id
      and (a.direction is null or p_direction is null or a.direction = p_direction)
  )
$$;

create or replace function public.can_read_manual_report(p_point_id uuid, p_report_type text)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select public.is_global_reader() or exists (
    select 1 from public.user_point_access a
    where a.user_id = auth.uid()
      and a.point_id = p_point_id
      and (a.access_role <> 'broker' or p_report_type = 'daily_broker')
  )
$$;

create or replace function public.can_submit_manual_report(p_point_id uuid, p_report_type text)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select public.is_global_reader() or exists (
    select 1 from public.user_point_access a
    where a.user_id = auth.uid()
      and a.point_id = p_point_id
      and (
        (a.access_role = 'broker' and p_report_type = 'daily_broker') or
        (a.access_role = 'mentor' and p_report_type = 'weekly_mentor') or
        (a.access_role = 'franchisee' and p_report_type = 'monthly_franchisee')
      )
  )
$$;

create or replace function public.can_manage_marketing(p_point_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select public.is_global_reader() or exists (
    select 1 from public.user_point_access a
    where a.user_id = auth.uid() and a.point_id = p_point_id and a.access_role = 'franchisee'
  )
$$;

create or replace function public.can_read_marketing(p_point_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select public.is_global_reader() or exists (
    select 1 from public.user_point_access a
    where a.user_id = auth.uid()
      and a.point_id = p_point_id
      and a.access_role in ('franchisee', 'mentor')
  )
$$;

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, display_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'))
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_bgdp on auth.users;
create trigger on_auth_user_created_bgdp
  after insert on auth.users
  for each row execute procedure public.handle_new_auth_user();

alter table public.profiles enable row level security;
alter table public.franchise_points enable row level security;
alter table public.user_point_access enable row level security;
alter table public.crm_direction_map enable row level security;
alter table public.crm_leads enable row level security;
alter table public.crm_deals enable row level security;
alter table public.crm_activities enable row level security;
alter table public.marketing_expenses enable row level security;
alter table public.manual_reports enable row level security;

grant usage on schema public to authenticated, service_role;
grant select on public.profiles, public.franchise_points, public.user_point_access, public.crm_direction_map,
  public.crm_leads, public.crm_deals, public.crm_activities, public.marketing_expenses, public.manual_reports
  to authenticated;
grant insert, update on public.marketing_expenses, public.manual_reports to authenticated;
grant all on public.profiles, public.franchise_points, public.user_point_access, public.crm_direction_map,
  public.crm_leads, public.crm_deals, public.crm_activities, public.marketing_expenses, public.manual_reports
  to service_role;

drop policy if exists "read own profile or global profiles" on public.profiles;
create policy "read own profile or global profiles" on public.profiles
  for select to authenticated using (id = auth.uid() or public.is_global_reader());

drop policy if exists "global managers update profiles" on public.profiles;
create policy "global managers update profiles" on public.profiles
  for update to authenticated using (public.is_global_reader()) with check (public.is_global_reader());

drop policy if exists "read accessible points" on public.franchise_points;
create policy "read accessible points" on public.franchise_points
  for select to authenticated using (is_active and public.can_access_point(id));

drop policy if exists "global managers manage points" on public.franchise_points;
create policy "global managers manage points" on public.franchise_points
  for all to authenticated using (public.is_global_reader()) with check (public.is_global_reader());

drop policy if exists "read own access grants or global" on public.user_point_access;
create policy "read own access grants or global" on public.user_point_access
  for select to authenticated using (user_id = auth.uid() or public.is_global_reader());

drop policy if exists "global managers manage access grants" on public.user_point_access;
create policy "global managers manage access grants" on public.user_point_access
  for all to authenticated using (public.is_global_reader()) with check (public.is_global_reader());

drop policy if exists "read direction map" on public.crm_direction_map;
create policy "read direction map" on public.crm_direction_map
  for select to authenticated using (true);

drop policy if exists "global managers manage direction map" on public.crm_direction_map;
create policy "global managers manage direction map" on public.crm_direction_map
  for all to authenticated using (public.is_global_reader()) with check (public.is_global_reader());

drop policy if exists "read scoped CRM leads" on public.crm_leads;
create policy "read scoped CRM leads" on public.crm_leads
  for select to authenticated using (
    public.is_global_reader() or public.can_access_point_direction(point_id, direction)
  );

drop policy if exists "read scoped CRM deals" on public.crm_deals;
create policy "read scoped CRM deals" on public.crm_deals
  for select to authenticated using (
    public.is_global_reader() or public.can_access_point_direction(point_id, direction)
  );

drop policy if exists "read scoped CRM activities" on public.crm_activities;
create policy "read scoped CRM activities" on public.crm_activities
  for select to authenticated using (
    public.is_global_reader() or public.can_access_point_direction(point_id, direction)
  );

drop policy if exists "read scoped marketing expenses" on public.marketing_expenses;
create policy "read scoped marketing expenses" on public.marketing_expenses
  for select to authenticated using (public.can_read_marketing(point_id));

drop policy if exists "insert marketing expense for accessible point" on public.marketing_expenses;
create policy "insert marketing expense for accessible point" on public.marketing_expenses
  for insert to authenticated with check (
    created_by = auth.uid() and public.can_manage_marketing(point_id)
  );

drop policy if exists "global managers manage marketing expenses" on public.marketing_expenses;
create policy "global managers manage marketing expenses" on public.marketing_expenses
  for update to authenticated using (public.is_global_reader()) with check (public.is_global_reader());

drop policy if exists "read scoped manual reports" on public.manual_reports;
create policy "read scoped manual reports" on public.manual_reports
  for select to authenticated using (public.can_read_manual_report(point_id, report_type));

drop policy if exists "insert manual report for accessible point" on public.manual_reports;
create policy "insert manual report for accessible point" on public.manual_reports
  for insert to authenticated with check (
    created_by = auth.uid() and public.can_submit_manual_report(point_id, report_type)
  );

drop policy if exists "edit own manual report or global" on public.manual_reports;
create policy "edit own manual report or global" on public.manual_reports
  for update to authenticated using (
    created_by = auth.uid() or public.is_global_reader()
  ) with check (
    public.can_submit_manual_report(point_id, report_type)
    and (created_by = auth.uid() or public.is_global_reader())
  );

-- Franchise point names, employee assignments, Bitrix user IDs, and emails are
-- provisioned in the private Supabase database, not committed to the public app repository.

comment on table public.crm_leads is 'CRM reporting fields only. No customer names, phone numbers, or email addresses.';
comment on table public.crm_deals is 'CRM reporting fields only. No customer names, phone numbers, or email addresses.';
