-- Expand automatic dispatch from 5 km to 10 km and 20 km when no eligible
-- driver can be offered at the nearer radius. The worker still ranks by road ETA.
create or replace function public.dispatch_get_candidates_in_radius(
  p_order_id uuid,
  p_max_location_age_seconds integer default 180,
  p_limit integer default 50,
  p_exclude_tried boolean default true,
  p_radius_meters integer default 5000
)
returns table(
  driver_id uuid,
  latitude double precision,
  longitude double precision,
  location_received_at timestamptz,
  service_zone_id uuid
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_pickup extensions.geography;
begin
  if p_max_location_age_seconds is null or p_max_location_age_seconds < 30 or p_max_location_age_seconds > 900 then
    raise exception 'Invalid location freshness window' using errcode = '22023';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'Invalid candidate limit' using errcode = '22023';
  end if;
  if p_radius_meters is null or p_radius_meters < 1000 or p_radius_meters > 50000 then
    raise exception 'Invalid driver search radius' using errcode = '22023';
  end if;

  select r.location into v_pickup
  from public.orders o
  join public.restaurants r on r.id = o.restaurant_id
  where o.id = p_order_id
    and o.status = 'ready'
    and o.fulfillment_type = 'delivery';

  if v_pickup is null then
    return;
  end if;

  return query
  select c.driver_id, c.latitude, c.longitude, c.location_received_at, c.service_zone_id
  from public.dispatch_get_candidates(
    p_order_id,
    p_max_location_age_seconds,
    100,
    p_exclude_tried
  ) c
  join public.drivers d on d.id = c.driver_id
  where d.employment_status = 'active'
    and extensions.st_dwithin(
      v_pickup,
      extensions.st_setsrid(extensions.st_makepoint(c.longitude, c.latitude), 4326)::extensions.geography,
      p_radius_meters
    )
  order by
    extensions.st_distance(
      v_pickup,
      extensions.st_setsrid(extensions.st_makepoint(c.longitude, c.latitude), 4326)::extensions.geography
    ),
    c.location_received_at desc
  limit p_limit;
end;
$$;

revoke all on function public.dispatch_get_candidates_in_radius(uuid,integer,integer,boolean,integer)
  from public, anon, authenticated;
grant execute on function public.dispatch_get_candidates_in_radius(uuid,integer,integer,boolean,integer)
  to service_role;

comment on function public.dispatch_get_candidates_in_radius(uuid,integer,integer,boolean,integer) is
  'Returns fresh, approved, available, employed drivers without active assignments inside a radius from the pickup point. A trusted worker ranks the returned candidates by road ETA.';


-- Revalidate employment status atomically when the offer is created, so a driver
-- terminated after candidate selection cannot receive a new delivery.
CREATE OR REPLACE FUNCTION public.dispatch_offer_driver(p_order_id uuid, p_driver_id uuid, p_eta_seconds integer, p_route_distance_meters integer, p_response_window_seconds integer DEFAULT 45, p_location_max_age_seconds integer DEFAULT 180)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
                                                                                                                                                                                   if not found or v_order.status <> 'ready' or v_order.fulfillment_type <> 'delivery' then
                                                                                                                                                                                       return jsonb_build_object('ok', false, 'reason', 'order_not_dispatchable');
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
                                                                                                                                                                                                                                                        or v_driver.employment_status <> 'active'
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
                                                                                                                                                                                                                                                                                                                                                                                  $function$
;
