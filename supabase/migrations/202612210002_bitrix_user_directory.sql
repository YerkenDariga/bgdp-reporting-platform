create table if not exists public.bitrix_user_directory (
  bitrix_user_id bigint primary key,
  full_name text not null check (length(trim(full_name)) > 0),
  updated_at timestamptz not null default now()
);

alter table public.bitrix_user_directory enable row level security;

create policy "Signed-in staff can read Bitrix names"
on public.bitrix_user_directory
for select
to authenticated
using (true);

grant select on public.bitrix_user_directory to authenticated;
grant all on public.bitrix_user_directory to service_role;
