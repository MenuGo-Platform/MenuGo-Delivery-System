-- Session 2: restrict the all-drivers live map to management roles only.
-- Customers continue to use get_customer_live_driver_location for their own order.
-- Drivers continue to read only their own active assignment locations.

drop policy if exists driver_live_locations_staff_read on public.driver_live_locations;
create policy driver_live_locations_management_read on public.driver_live_locations
for select to authenticated using (
  (public.has_role('owner') or public.has_role('admin'))
  and exists (
    select 1
    from public.orders o
    join public.delivery_assignments a on a.order_id = o.id and a.id = assignment_id and a.status = 'accepted'
    where o.id = order_id and o.status in ('assigned','picked_up','on_the_way')
  )
);

create or replace function public.get_staff_live_driver_locations()
returns table (
  assignment_id uuid, order_id uuid, order_number bigint, driver_id uuid, driver_name text,
  phone text, latitude double precision, longitude double precision, accuracy_meters real,
  recorded_at timestamptz, received_at timestamptz, is_fresh boolean
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'هذه الخريطة متاحة للمدير فقط' using errcode = '42501';
  end if;
  return query
  select l.assignment_id, o.id, o.order_number, d.id, p.full_name, p.phone,
    extensions.st_y(l.location::extensions.geometry), extensions.st_x(l.location::extensions.geometry),
    l.accuracy_meters, l.recorded_at, l.received_at, l.received_at >= now() - interval '90 seconds'
  from public.driver_live_locations l
  join public.delivery_assignments a on a.id = l.assignment_id and a.status = 'accepted'
  join public.orders o on o.id = a.order_id and o.status in ('assigned','picked_up','on_the_way')
  join public.drivers d on d.id = a.driver_id
  join public.profiles p on p.id = d.user_id
  order by l.received_at desc;
end;
$$;
revoke all on function public.get_staff_live_driver_locations() from public, anon;
grant execute on function public.get_staff_live_driver_locations() to authenticated;

comment on function public.get_staff_live_driver_locations() is
  'Management-only live map of drivers with active accepted delivery assignments. Customers use their own order-scoped tracking function.';
