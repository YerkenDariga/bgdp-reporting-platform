-- A direction-restricted account must not see CRM rows whose direction is unknown.
-- A NULL grant direction still means access to every direction at that point.
create or replace function public.can_access_point_direction(p_point_id uuid, p_direction text)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select public.is_global_reader() or exists (
    select 1 from public.user_point_access a
    where a.user_id = auth.uid()
      and a.point_id = p_point_id
      and (a.direction is null or (p_direction is not null and a.direction = p_direction))
  )
$$;
