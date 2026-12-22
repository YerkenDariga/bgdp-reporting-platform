create table if not exists public.crm_deal_stages (
  category_id bigint not null default 0,
  stage_id text not null,
  category_name text not null,
  stage_name text not null,
  sort_order integer not null default 0,
  semantics text,
  direction text,
  updated_at timestamptz not null default now(),
  primary key (category_id, stage_id)
);

alter table public.crm_deal_stages enable row level security;

create policy "signed-in staff can read CRM deal stages"
on public.crm_deal_stages
for select to authenticated
using (true);

grant select on public.crm_deal_stages to authenticated;
grant all on public.crm_deal_stages to service_role;
