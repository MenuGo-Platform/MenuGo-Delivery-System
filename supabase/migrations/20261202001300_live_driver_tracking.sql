-- Session 13: privacy-scoped live driver tracking.
create table public.driver_live_locations (
  assignment_id uuid primary key references public.delivery_assignments(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  driver_id uuid not null references public.drivers(id) on delete cascade,
  location extensions.geography(Point,4326) not null,
  accuracy_meters real,
  heading_degrees real,
  speed_mps real,
  recorded_at timestamptz not null,
  received_at timestamptz not null default now(),
  constraint driver_live_locations_accuracy_check check (accuracy_meters is null or accuracy_meters between 0 and 10000),
  constraint driver_live_locations_heading_check check (heading_degrees is null or heading_degrees >= 0 and heading_degrees < 360),
  constraint driver_live_locations_speed_check check (speed_mps is null or speed_mps >= 0)
);
create index driver_live_locations_order_idx on public.driver_live_locations(order_id);
create index driver_live_locations_driver_idx on public.driver_live_locations(driver_id, received_at desc);
alter table public.driver_live_locations enable row level security;

create policy driver_live_locations_driver_read on public.driver_live_locations
for select to authenticated using (
  exists (
    select 1 from public.drivers d
    join public.delivery_assignments a on a.driver_id = d.id and a.id = assignment_id and a.status = 'accepted'
    join public.orders o on o.id = a.order_id and o.status in ('assigned','picked_up','on_the_way')
    where d.id = driver_id and d.user_id = auth.uid()
  )
);
create policy driver_live_locations_customer_read on public.driver_live_locations
for select to authenticated using (
  public.is_order_customer(order_id)
  and exists (
    select 1 from public.orders o
    join public.delivery_assignments a on a.order_id = o.id and a.id = assignment_id and a.status = 'accepted'
    where o.id = order_id and o.status in ('assigned','picked_up','on_the_way')
  )
);
create policy driver_live_locations_staff_read on public.driver_live_locations
for select to authenticated using (
  public.is_company_staff()
  and exists (
    select 1 from public.orders o
    join public.delivery_assignments a on a.order_id = o.id and a.id = assignment_id and a.status = 'accepted'
    where o.id = order_id and o.status in ('assigned','picked_up','on_the_way')
  )
);

-- Writes are only possible through this RPC, which verifies the active assignment.
revoke all on public.driver_live_locations from anon, authenticated;
grant select on public.driver_live_locations to authenticated;

create or replace function public.driver_publish_live_location(
  p_assignment_id uuid,
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy_meters real default null,
  p_heading_degrees real default null,
  p_speed_mps real default null,
  p_recorded_at timestamptz default now()
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_driver public.drivers%rowtype;
  v_assignment public.delivery_assignments%rowtype;
  v_order public.orders%rowtype;
  v_last timestamptz;
begin
  if auth.uid() is null then raise exception 'يجب تسجيل الدخول أولاً' using errcode = '28000'; end if;
  if p_latitude is null or p_longitude is null or p_latitude not between -90 and 90 or p_longitude not between -180 and 180 then
    raise exception 'إحداثيات الموقع غير صحيحة' using errcode = '22023';
  end if;
  if p_accuracy_meters is not null and (p_accuracy_meters < 0 or p_accuracy_meters > 10000) then
    raise exception 'دقة الموقع غير صحيحة' using errcode = '22023';
  end if;
  if p_heading_degrees is not null and (p_heading_degrees < 0 or p_heading_degrees >= 360) then
    raise exception 'اتجاه الحركة غير صحيح' using errcode = '22023';
  end if;
  if p_speed_mps is not null and p_speed_mps < 0 then raise exception 'السرعة غير صحيحة' using errcode = '22023'; end if;
  if p_recorded_at is null or p_recorded_at > now() + interval '30 seconds' or p_recorded_at < now() - interval '5 minutes' then
    raise exception 'وقت تسجيل الموقع غير صالح' using errcode = '22023';
  end if;
  select * into v_driver from public.drivers where user_id = auth.uid() and approval_status = 'approved';
  if not found then raise exception 'حساب السائق غير معتمد' using errcode = '42501'; end if;
  select * into v_assignment from public.delivery_assignments
    where id = p_assignment_id and driver_id = v_driver.id and status = 'accepted';
  if not found then raise exception 'لا توجد مهمة توصيل نشطة لهذا السائق' using errcode = '42501'; end if;
  select * into v_order from public.orders where id = v_assignment.order_id;
  if not found or v_order.status not in ('assigned','picked_up','on_the_way') then
    raise exception 'انتهت مرحلة التوصيل النشطة' using errcode = '42501';
  end if;
  select received_at into v_last from public.driver_live_locations where assignment_id = p_assignment_id;
  if v_last is not null and v_last > now() - interval '8 seconds' then
    return jsonb_build_object('ok',false,'reason','location_rate_limited');
  end if;
  insert into public.driver_live_locations(
    assignment_id, order_id, driver_id, location, accuracy_meters, heading_degrees, speed_mps, recorded_at, received_at
  ) values (
    p_assignment_id, v_order.id, v_driver.id,
    extensions.st_setsrid(extensions.st_makepoint(p_longitude,p_latitude),4326)::extensions.geography,
    p_accuracy_meters, p_heading_degrees, p_speed_mps, p_recorded_at, now()
  )
  on conflict (assignment_id) do update set
    location = excluded.location, accuracy_meters = excluded.accuracy_meters,
    heading_degrees = excluded.heading_degrees, speed_mps = excluded.speed_mps,
    recorded_at = excluded.recorded_at, received_at = now();
  return jsonb_build_object('ok',true,'received_at',now());
end;
$$;
revoke all on function public.driver_publish_live_location(uuid,double precision,double precision,real,real,real,timestamptz) from public, anon;
grant execute on function public.driver_publish_live_location(uuid,double precision,double precision,real,real,real,timestamptz) to authenticated;

create or replace function public.get_customer_live_driver_location(p_order_id uuid)
returns table (
  assignment_id uuid, driver_name text, latitude double precision, longitude double precision,
  accuracy_meters real, heading_degrees real, recorded_at timestamptz, received_at timestamptz,
  is_fresh boolean
)
language sql stable security definer set search_path = ''
as $$
  select l.assignment_id, p.full_name,
    extensions.st_y(l.location::extensions.geometry), extensions.st_x(l.location::extensions.geometry),
    l.accuracy_meters, l.heading_degrees, l.recorded_at, l.received_at,
    l.received_at >= now() - interval '90 seconds'
  from public.orders o
  join public.delivery_assignments a on a.order_id = o.id and a.status = 'accepted'
  join public.driver_live_locations l on l.assignment_id = a.id
  join public.drivers d on d.id = a.driver_id
  join public.profiles p on p.id = d.user_id
  where o.id = p_order_id and o.customer_id = auth.uid()
    and o.status in ('assigned','picked_up','on_the_way')
  limit 1;
$$;
revoke all on function public.get_customer_live_driver_location(uuid) from public, anon;
grant execute on function public.get_customer_live_driver_location(uuid) to authenticated;

create or replace function public.get_staff_live_driver_locations()
returns table (
  assignment_id uuid, order_id uuid, order_number bigint, driver_id uuid, driver_name text,
  phone text, latitude double precision, longitude double precision, accuracy_meters real,
  recorded_at timestamptz, received_at timestamptz, is_fresh boolean
)
language sql stable security definer set search_path = ''
as $$
  select l.assignment_id, o.id, o.order_number, d.id, p.full_name, p.phone,
    extensions.st_y(l.location::extensions.geometry), extensions.st_x(l.location::extensions.geometry),
    l.accuracy_meters, l.recorded_at, l.received_at, l.received_at >= now() - interval '90 seconds'
  from public.driver_live_locations l
  join public.delivery_assignments a on a.id = l.assignment_id and a.status = 'accepted'
  join public.orders o on o.id = a.order_id and o.status in ('assigned','picked_up','on_the_way')
  join public.drivers d on d.id = a.driver_id
  join public.profiles p on p.id = d.user_id
  where public.is_company_staff();
$$;
revoke all on function public.get_staff_live_driver_locations() from public, anon;
grant execute on function public.get_staff_live_driver_locations() to authenticated;

-- Realtime broadcasts the single latest row per active assignment. Expired and completed
-- assignments are excluded by the read policies and the RPCs above.
do $$ begin
  alter publication supabase_realtime add table public.driver_live_locations;
exception when duplicate_object then null;
end $$;
