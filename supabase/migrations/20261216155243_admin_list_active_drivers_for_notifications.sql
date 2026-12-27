create or replace function public.admin_list_active_drivers_for_notifications()
returns table(user_id uuid, full_name text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not (
    public.has_role('owner') or public.has_role('admin') or public.has_role('operations')
  ) then
    raise exception 'غير مصرح لك بعرض قائمة السائقين';
  end if;
  return query
  select d.user_id, coalesce(p.full_name, 'سائق')::text
  from public.drivers d
  left join public.profiles p on p.id = d.user_id
  where d.approval_status = 'approved'
    and d.employment_status = 'active'
  order by coalesce(p.full_name, 'سائق');
end;
$$;
revoke all on function public.admin_list_active_drivers_for_notifications() from public, anon;
grant execute on function public.admin_list_active_drivers_for_notifications() to authenticated;
