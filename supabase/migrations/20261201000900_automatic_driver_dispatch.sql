-- Session 09: automatic driver dispatch with road-route ETA ranking.
-- The routing provider is called by the Cloudflare Worker; the database never
-- substitutes straight-line distance when a road ETA is unavailable.

create table public.delivery_dispatches (
  order_id uuid primary key references public.orders(id) on delete restrict,
  status text not null default 'pending'
    check (status in ('pending','offered','assigned','exhausted','cancelled')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  dispatch_cycle integer not null default 1 check (dispatch_cycle >= 1),
  attempted_driver_ids uuid[] not null default '{}'::uuid[],
  next_attempt_at timestamptz not null default now(),
  last_attempt_at timestamptz,
  last_error text,
  assigned_driver_id uuid references public.drivers(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index delivery_dispatches_due_idx
  on public.delivery_dispatches(status, next_attempt_at, created_at)
  where status = 'pending';

create or replace function public.touch_delivery_dispatch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
create trigger delivery_dispatches_touch_updated_at
before update on public.delivery_dispatches
for each row execute function public.touch_delivery_dispatch();

alter table public.delivery_dispatches enable row level security;
create policy delivery_dispatches_staff_read on public.delivery_dispatches
  for select to authenticated using (public.is_company_staff());

-- Enqueue delivery orders as soon as the restaurant marks them ready.
create or replace function public.enqueue_ready_order_for_dispatch()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'ready' and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    insert into public.delivery_dispatches(order_id, status, next_attempt_at)
    values (new.id, 'pending', now())
    on conflict (order_id) do update
      set status = case when public.delivery_dispatches.status in ('cancelled','exhausted') then 'pending'
                        else public.delivery_dispatches.status end,
          next_attempt_at = case when public.delivery_dispatches.status in ('cancelled','exhausted') then now()
                                 else public.delivery_dispatches.next_attempt_at end,
          last_error = case when public.delivery_dispatches.status in ('cancelled','exhausted') then null
                            else public.delivery_dispatches.last_error end;
  elsif new.status in ('cancelled','failed') then
    update public.delivery_assignments set status = 'cancelled'
      where order_id = new.id and status = 'offered';
    update public.delivery_dispatches set status = 'cancelled', last_error = 'order_' || new.status
      where order_id = new.id and status <> 'assigned';
  end if;
  return new;
end;
$$;
create trigger orders_enqueue_dispatch
  after insert or update of status on public.orders
  for each row execute function public.enqueue_ready_order_for_dispatch();

-- Backfill ready orders that existed before this migration was applied.
insert into public.delivery_dispatches(order_id, status, next_attempt_at)
select o.id, 'pending', now() from public.orders o where o.status = 'ready'
on conflict (order_id) do nothing;

-- Return only orders whose next dispatch attempt is due. Service role only.
create or replace function public.dispatch_get_due_orders(p_limit integer default 25)
returns table(order_id uuid, order_number bigint, restaurant_id uuid, restaurant_name text,
              pickup_latitude double precision, pickup_longitude double precision,
              delivery_latitude double precision, delivery_longitude double precision,
              dispatch_cycle integer, attempt_count integer)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_limit < 1 or p_limit > 100 then raise exception 'Invalid batch size' using errcode = '22023'; end if;
  return query
  select o.id, o.order_number, r.id, r.name,
         extensions.st_y(r.location::extensions.geometry),
         extensions.st_x(r.location::extensions.geometry),
         extensions.st_y(o.delivery_location::extensions.geometry),
         extensions.st_x(o.delivery_location::extensions.geometry),
         d.dispatch_cycle, d.attempt_count
  from public.delivery_dispatches d
  join public.orders o on o.id = d.order_id
  join public.restaurants r on r.id = o.restaurant_id
  where d.status = 'pending' and d.next_attempt_at <= now()
    and o.status = 'ready'
    and not exists (select 1 from public.delivery_assignments a
                    where a.order_id = o.id and a.status in ('offered','accepted'))
  order by d.next_attempt_at, d.created_at
  limit p_limit;
end;
$$;

-- Candidate list is limited to approved, online/available drivers with a fresh
-- GPS fix, active profile, matching service zone, and no active assignment.
-- Coordinates are returned for a road-routing matrix, not for crow-flight ranking.
create or replace function public.dispatch_get_candidates(
  p_order_id uuid,
  p_max_location_age_seconds integer default 180,
  p_limit integer default 50,
  p_exclude_tried boolean default true
)
returns table(driver_id uuid, latitude double precision, longitude double precision,
              location_received_at timestamptz, service_zone_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_zone_id uuid;
begin
  if p_max_location_age_seconds < 30 or p_max_location_age_seconds > 900 then
    raise exception 'Invalid location freshness window' using errcode = '22023';
  end if;
  if p_limit < 1 or p_limit > 100 then raise exception 'Invalid candidate limit' using errcode = '22023'; end if;

  select * into v_order from public.orders o
   where o.id = p_order_id and o.status = 'ready' for share;
  if not found or v_order.delivery_location is null then return; end if;

  select z.id into v_zone_id
  from public.delivery_zones z
  join public.restaurants r on r.id = v_order.restaurant_id
  where z.is_active and z.boundary is not null and r.location is not null
    and extensions.st_covers(z.boundary::extensions.geometry, v_order.delivery_location::extensions.geometry)
    and extensions.st_covers(z.boundary::extensions.geometry, r.location::extensions.geometry)
  order by z.name limit 1;
  if v_zone_id is null then return; end if;

  return query
  select d.id,
         extensions.st_y(loc.location::extensions.geometry),
         extensions.st_x(loc.location::extensions.geometry),
         loc.received_at,
         d.service_zone_id
  from public.drivers d
  join public.profiles p on p.id = d.user_id and p.is_active
  join lateral (
    select dl.location, dl.received_at
    from public.driver_locations dl
    where dl.driver_id = d.id
      and dl.received_at >= now() - make_interval(secs => p_max_location_age_seconds)
      and dl.received_at <= now() + interval '30 seconds'
    order by dl.received_at desc, dl.id desc
    limit 1
  ) loc on true
  where d.approval_status = 'approved'
    and d.availability_status = 'available'
    and d.service_zone_id = v_zone_id
    and not exists (
      select 1 from public.delivery_assignments a
      where a.driver_id = d.id and a.status in ('offered','accepted')
    )
    and (not p_exclude_tried or not exists (
      select 1 from public.delivery_assignments a
      where a.order_id = p_order_id and a.driver_id = d.id
        and coalesce((a.dispatch_metadata->>'cycle')::integer, 1) = (
          select d2.dispatch_cycle from public.delivery_dispatches d2 where d2.order_id = p_order_id
        )
    ))
  order by loc.received_at desc
  limit p_limit;
end;
$$;

-- Atomically create exactly one offer after the Worker has ranked candidates
-- by the configured road-routing provider's ETA.
create or replace function public.dispatch_offer_driver(
  p_order_id uuid,
  p_driver_id uuid,
  p_eta_seconds integer,
  p_route_distance_meters integer,
  p_response_window_seconds integer default 45,
  p_location_max_age_seconds integer default 180
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_driver public.drivers%rowtype;
  v_dispatch public.delivery_dispatches%rowtype;
  v_zone_id uuid;
  v_assignment_id uuid;
  v_latest_location timestamptz;
begin
  if p_eta_seconds < 0 or p_eta_seconds > 86400 or p_route_distance_meters < 0
     or p_response_window_seconds < 15 or p_response_window_seconds > 180
     or p_location_max_age_seconds < 30 or p_location_max_age_seconds > 900 then
    raise exception 'Invalid dispatch parameters' using errcode = '22023';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.status <> 'ready' then
    return jsonb_build_object('ok', false, 'reason', 'order_not_ready');
  end if;

  select * into v_dispatch from public.delivery_dispatches where order_id = p_order_id for update;
  if not found or v_dispatch.status <> 'pending' or v_dispatch.next_attempt_at > now() then
    return jsonb_build_object('ok', false, 'reason', 'dispatch_not_due');
  end if;
  if exists (select 1 from public.delivery_assignments where order_id = p_order_id and status in ('offered','accepted')) then
    return jsonb_build_object('ok', false, 'reason', 'order_already_has_active_assignment');
  end if;

  select z.id into v_zone_id
  from public.delivery_zones z
  join public.restaurants r on r.id = v_order.restaurant_id
  where z.is_active and z.boundary is not null and r.location is not null
    and extensions.st_covers(z.boundary::extensions.geometry, v_order.delivery_location::extensions.geometry)
    and extensions.st_covers(z.boundary::extensions.geometry, r.location::extensions.geometry)
  order by z.name limit 1;
  if v_zone_id is null then
    update public.delivery_dispatches set last_error = 'no_active_delivery_zone', next_attempt_at = now() + interval '2 minutes'
      where order_id = p_order_id;
    return jsonb_build_object('ok', false, 'reason', 'no_active_delivery_zone');
  end if;

  select * into v_driver from public.drivers where id = p_driver_id for update;
  if not found or v_driver.approval_status <> 'approved' or v_driver.availability_status <> 'available'
     or v_driver.service_zone_id is distinct from v_zone_id
     or not exists (select 1 from public.profiles p where p.id = v_driver.user_id and p.is_active) then
    return jsonb_build_object('ok', false, 'reason', 'driver_not_eligible');
  end if;

  select dl.received_at into v_latest_location
  from public.driver_locations dl where dl.driver_id = p_driver_id
  order by dl.received_at desc, dl.id desc limit 1;
  if v_latest_location is null or v_latest_location < now() - make_interval(secs => p_location_max_age_seconds)
     or v_latest_location > now() + interval '30 seconds' then
    return jsonb_build_object('ok', false, 'reason', 'driver_location_stale');
  end if;

  if exists (select 1 from public.delivery_assignments a where a.driver_id = p_driver_id and a.status in ('offered','accepted')) then
    return jsonb_build_object('ok', false, 'reason', 'driver_has_active_assignment');
  end if;
  if exists (
    select 1 from public.delivery_assignments a
    where a.order_id = p_order_id and a.driver_id = p_driver_id
      and coalesce((a.dispatch_metadata->>'cycle')::integer, 1) = v_dispatch.dispatch_cycle
  ) then
    return jsonb_build_object('ok', false, 'reason', 'driver_already_tried_in_cycle');
  end if;

  insert into public.delivery_assignments(
    order_id, driver_id, status, response_deadline, dispatch_rank, dispatch_metadata
  ) values (
    p_order_id, p_driver_id, 'offered', now() + make_interval(secs => p_response_window_seconds),
    v_dispatch.attempt_count + 1,
    jsonb_build_object('source','automatic_dispatch','cycle',v_dispatch.dispatch_cycle,
      'route_eta_seconds',p_eta_seconds,'route_distance_meters',p_route_distance_meters,
      'driver_location_received_at',v_latest_location)
  ) returning id into v_assignment_id;

  update public.delivery_dispatches
  set status = 'offered', attempt_count = attempt_count + 1,
      attempted_driver_ids = array_append(attempted_driver_ids, p_driver_id),
      last_attempt_at = now(), last_error = null
  where order_id = p_order_id;

  return jsonb_build_object('ok', true, 'assignment_id', v_assignment_id,
    'driver_id', p_driver_id, 'response_deadline', now() + make_interval(secs => p_response_window_seconds));
exception when unique_violation then
  return jsonb_build_object('ok', false, 'reason', 'concurrent_assignment_conflict');
end;
$$;

-- Worker calls this after routing failure/no eligible candidate. The queue stays
-- visible to operations and retries with bounded backoff.
create or replace function public.dispatch_defer_order(
  p_order_id uuid,
  p_reason text,
  p_retry_seconds integer default 60,
  p_cycle_exhausted boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_dispatch public.delivery_dispatches%rowtype;
begin
  if p_retry_seconds < 15 or p_retry_seconds > 900 then raise exception 'Invalid retry interval' using errcode = '22023'; end if;
  select * into v_dispatch from public.delivery_dispatches where order_id = p_order_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','dispatch_not_found'); end if;
  if exists (select 1 from public.delivery_assignments where order_id = p_order_id and status in ('offered','accepted')) then
    return jsonb_build_object('ok',false,'reason','active_assignment_exists');
  end if;
  update public.delivery_dispatches
  set status = 'pending',
      dispatch_cycle = dispatch_cycle + case when p_cycle_exhausted then 1 else 0 end,
      next_attempt_at = now() + make_interval(secs => p_retry_seconds),
      last_attempt_at = now(), last_error = left(coalesce(p_reason,'no_eligible_driver'), 300),
      attempted_driver_ids = case when p_cycle_exhausted then '{}'::uuid[] else attempted_driver_ids end
  where order_id = p_order_id;
  return jsonb_build_object('ok',true,'next_attempt_at',now() + make_interval(secs => p_retry_seconds));
end;
$$;

-- Expired offers are closed and returned to the queue. The Worker then offers
-- the next eligible driver; no order can have two active offers simultaneously.
create or replace function public.dispatch_expire_offers()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare v_count integer;
begin
  with expired as (
    update public.delivery_assignments
      set status = 'expired', responded_at = now()
    where status = 'offered' and response_deadline <= now()
    returning order_id
  )
  update public.delivery_dispatches d
  set status = 'pending', next_attempt_at = now(), last_error = 'offer_expired'
  where d.order_id in (select order_id from expired) and d.status = 'offered';
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Keep dispatch state synchronized with the driver's accept/reject actions.
create or replace function public.sync_dispatch_after_driver_response()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    if new.status = 'accepted' then
      update public.delivery_dispatches
      set status = 'assigned', assigned_driver_id = new.driver_id, last_error = null
      where order_id = new.order_id;
    elsif new.status in ('rejected','expired','cancelled') then
      update public.delivery_dispatches
      set status = 'pending', assigned_driver_id = null, next_attempt_at = now(),
          last_error = 'driver_' || new.status
      where order_id = new.order_id and status = 'offered';
    elsif new.status = 'completed' then
      update public.delivery_dispatches
      set status = 'assigned'
      where order_id = new.order_id;
    end if;
  end if;
  return new;
end;
$$;
create trigger delivery_assignment_sync_dispatch
  after update of status on public.delivery_assignments
  for each row execute function public.sync_dispatch_after_driver_response();

-- Foreground location heartbeat used by dispatch eligibility. Background tracking
-- and customer live-map streaming are intentionally reserved for Session 13.
create or replace function public.driver_record_dispatch_location(
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy_meters real default null,
  p_heading_degrees real default null,
  p_speed_mps real default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_driver public.drivers%rowtype;
  v_last_location timestamptz;
begin
  if auth.uid() is null then raise exception 'يجب تسجيل الدخول أولاً' using errcode = '28000'; end if;
  if p_latitude is null or p_longitude is null or p_latitude not between -90 and 90 or p_longitude not between -180 and 180 then
    raise exception 'إحداثيات الموقع غير صحيحة' using errcode = '22023';
  end if;
  if p_accuracy_meters is not null and (p_accuracy_meters < 0 or p_accuracy_meters > 10000) then
    raise exception 'دقة الموقع غير صحيحة' using errcode = '22023';
  end if;
  select * into v_driver from public.drivers where user_id = auth.uid() for update;
  if not found or v_driver.approval_status <> 'approved' then
    raise exception 'حساب السائق غير موجود أو غير معتمد' using errcode = '42501';
  end if;
  if v_driver.availability_status <> 'available' then
    return jsonb_build_object('ok',false,'reason','driver_not_available');
  end if;
  select dl.received_at into v_last_location from public.driver_locations dl
    where dl.driver_id = v_driver.id order by dl.received_at desc, dl.id desc limit 1;
  if v_last_location is not null and v_last_location > now() - interval '10 seconds' then
    return jsonb_build_object('ok',false,'reason','location_rate_limited');
  end if;
  insert into public.driver_locations(driver_id, location, accuracy_meters, heading_degrees, speed_mps)
  values (v_driver.id,
    extensions.st_setsrid(extensions.st_makepoint(p_longitude,p_latitude),4326)::extensions.geography,
    p_accuracy_meters, p_heading_degrees, p_speed_mps);
  return jsonb_build_object('ok',true,'recorded_at',now());
end;
$$;
revoke all on function public.driver_record_dispatch_location(double precision,double precision,real,real,real) from public, anon;
grant execute on function public.driver_record_dispatch_location(double precision,double precision,real,real,real) to authenticated;

-- Service-role-only entry points. No browser/mobile client can create offers.
revoke all on function public.dispatch_get_due_orders(integer) from public, anon, authenticated;
revoke all on function public.dispatch_get_candidates(uuid,integer,integer,boolean) from public, anon, authenticated;
revoke all on function public.dispatch_offer_driver(uuid,uuid,integer,integer,integer,integer) from public, anon, authenticated;
revoke all on function public.dispatch_defer_order(uuid,text,integer,boolean) from public, anon, authenticated;
revoke all on function public.dispatch_expire_offers() from public, anon, authenticated;
grant execute on function public.dispatch_get_due_orders(integer) to service_role;
grant execute on function public.dispatch_get_candidates(uuid,integer,integer,boolean) to service_role;
grant execute on function public.dispatch_offer_driver(uuid,uuid,integer,integer,integer,integer) to service_role;
grant execute on function public.dispatch_defer_order(uuid,text,integer,boolean) to service_role;
grant execute on function public.dispatch_expire_offers() to service_role;

comment on table public.delivery_dispatches is
  'Automatic dispatch queue. Visible to company staff; mutations are restricted to service-role dispatch RPCs.';
comment on function public.dispatch_get_candidates(uuid,integer,integer,boolean) is
  'Returns approved available drivers in the order delivery zone with a fresh GPS fix and no active task. Road ETA ranking is performed by the configured routing provider.';
comment on function public.dispatch_offer_driver(uuid,uuid,integer,integer,integer,integer) is
  'Atomically offers one ready order to one still-eligible driver using road ETA metadata supplied by the trusted dispatch Worker.';
