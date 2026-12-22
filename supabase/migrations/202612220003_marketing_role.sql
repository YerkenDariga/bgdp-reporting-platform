-- Marketing users can analyze all points and enter marketing expenses.
-- They do not receive the UK/ROP permissions for managing profiles, grants,
-- point configuration, report reviews, or Bitrix synchronization.
alter type public.app_role add value if not exists 'marketing';

create or replace function public.can_access_point(p_point_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select public.is_global_reader()
    or public.current_app_role() = 'marketing'
    or exists (
      select 1 from public.user_point_access a
      where a.user_id = auth.uid() and a.point_id = p_point_id
    )
$$;

create or replace function public.can_access_point_direction(p_point_id uuid, p_direction text)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select public.is_global_reader()
    or public.current_app_role() = 'marketing'
    or exists (
      select 1 from public.user_point_access a
      where a.user_id = auth.uid()
        and a.point_id = p_point_id
        and (a.direction is null or (p_direction is not null and a.direction = p_direction))
    )
$$;

create or replace function public.can_read_manual_report(p_point_id uuid, p_report_type text)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select public.is_global_reader()
    or public.current_app_role() = 'marketing'
    or exists (
      select 1 from public.user_point_access a
      where a.user_id = auth.uid()
        and a.point_id = p_point_id
        and (a.access_role <> 'broker' or p_report_type = 'daily_broker')
    )
$$;

create or replace function public.can_read_marketing(p_point_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select public.is_global_reader()
    or public.current_app_role() = 'marketing'
    or exists (
      select 1 from public.user_point_access a
      where a.user_id = auth.uid()
        and a.point_id = p_point_id
        and a.access_role in ('franchisee', 'mentor')
    )
$$;

create or replace function public.can_manage_marketing(p_point_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select public.is_global_reader()
    or public.current_app_role() = 'marketing'
    or exists (
      select 1 from public.user_point_access a
      where a.user_id = auth.uid()
        and a.point_id = p_point_id
        and a.access_role = 'franchisee'
    )
$$;
