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
