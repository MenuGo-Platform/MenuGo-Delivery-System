-- Session 36: platform QR, privacy-conscious website analytics, and nearby restaurants.
-- Uses the existing PostGIS locations, delivery zones, pricing rules, and restaurant QR records.

-- A single stable QR identity for the platform homepage, independent of restaurant QR codes.
create table if not exists public.platform_qr_codes (
  singleton boolean primary key default true check (singleton is true),
  public_code text not null unique default encode(extensions.gen_random_bytes(12), 'hex'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
insert into public.platform_qr_codes(singleton) values (true) on conflict (singleton) do nothing;
alter table public.platform_qr_codes enable row level security;
revoke all on public.platform_qr_codes from public, anon, authenticated;

create table if not exists public.platform_qr_scan_events (
  id bigint generated always as identity primary key,
  qr_singleton boolean not null default true references public.platform_qr_codes(singleton) on delete restrict,
  scanned_at timestamptz not null default now(),
  source text,
  campaign text,
  visitor_key uuid,
  session_key uuid,
  device_type text not null default 'unknown' check (device_type in ('mobile','tablet','desktop','unknown')),
  browser_family text not null default 'other' check (browser_family in ('chrome','safari','firefox','edge','other'))
);
create index if not exists platform_qr_scan_events_date_idx
  on public.platform_qr_scan_events(scanned_at desc);
alter table public.platform_qr_scan_events enable row level security;
revoke all on public.platform_qr_scan_events from public, anon, authenticated;

-- Keep the existing restaurant QR ledger intact. Consent-linked dimensions live in a
-- separate retention-managed table so immutable historical scan totals do not retain visitor IDs.
create table if not exists public.restaurant_qr_analytics_events (
  id bigint generated always as identity primary key,
  scan_event_id bigint not null unique references public.qr_scan_events(id) on delete cascade,
  qr_code_id uuid not null references public.restaurant_qr_codes(id) on delete restrict,
  scanned_at timestamptz not null default now(),
  campaign text,
  visitor_key uuid not null,
  session_key uuid not null,
  device_type text not null default 'unknown' check (device_type in ('mobile','tablet','desktop','unknown')),
  browser_family text not null default 'other' check (browser_family in ('chrome','safari','firefox','edge','other'))
);
create index if not exists restaurant_qr_analytics_events_date_idx
  on public.restaurant_qr_analytics_events(scanned_at desc);
create index if not exists restaurant_qr_analytics_events_session_idx
  on public.restaurant_qr_analytics_events(qr_code_id, session_key, scanned_at desc);
alter table public.restaurant_qr_analytics_events enable row level security;
revoke all on public.restaurant_qr_analytics_events from public, anon, authenticated;

-- Replace the original three-argument recorder with a backward-compatible signature.
-- The base QR ledger always receives an anonymous scan count; identifiers/dimensions are
-- written to the retention-managed table only when consent produced both first-party keys.
drop function if exists public.record_restaurant_qr_scan(text,text,text);
create or replace function public.record_restaurant_qr_scan(
  p_public_code text,
  p_source text default null,
  p_coarse_region text default null,
  p_campaign text default null,
  p_visitor_key uuid default null,
  p_session_key uuid default null,
  p_device_type text default 'unknown',
  p_browser_family text default 'other'
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_qr_id uuid;
  v_scan_event_id bigint;
begin
  select q.id into v_qr_id
    from public.restaurant_qr_codes q
    join public.restaurants r on r.id = q.restaurant_id
    where q.public_code = left(coalesce(p_public_code, ''), 80) and r.status = 'active';
  if v_qr_id is null then return false; end if;

  insert into public.qr_scan_events (qr_code_id, source, coarse_region)
  values (
    v_qr_id,
    left(nullif(regexp_replace(coalesce(p_source, ''), '[^A-Za-z0-9_.-]', '', 'g'), ''), 40),
    left(nullif(regexp_replace(coalesce(p_coarse_region, ''), '[^A-Za-z0-9_.-]', '', 'g'), ''), 80)
  ) returning id into v_scan_event_id;

  if p_visitor_key is not null and p_session_key is not null then
    insert into public.restaurant_qr_analytics_events(
      scan_event_id, qr_code_id, campaign, visitor_key, session_key, device_type, browser_family
    ) values (
      v_scan_event_id, v_qr_id,
      left(nullif(regexp_replace(coalesce(p_campaign, ''), '[^A-Za-z0-9_.-]', '', 'g'), ''), 100),
      p_visitor_key, p_session_key,
      case when p_device_type in ('mobile','tablet','desktop') then p_device_type else 'unknown' end,
      case when p_browser_family in ('chrome','safari','firefox','edge') then p_browser_family else 'other' end
    );
  end if;
  return true;
end;
$$;
revoke all on function public.record_restaurant_qr_scan(text,text,text,text,uuid,uuid,text,text) from public;
grant execute on function public.record_restaurant_qr_scan(text,text,text,text,uuid,uuid,text,text) to anon, authenticated;

-- Only non-identifying, first-party aggregate analytics are retained. No raw IP, names,
-- phone numbers, full referrer URLs, or free-form event payloads are stored.
create table if not exists public.website_analytics_events (
  id bigint generated always as identity primary key,
  event_type text not null check (event_type in (
    'page_view','restaurant_list_view','restaurant_open','add_to_cart','checkout_start','order_submitted'
  )),
  visitor_key uuid not null,
  session_key uuid not null,
  path text not null default '/',
  referrer_host text,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  device_type text not null default 'unknown' check (device_type in ('mobile','tablet','desktop','unknown')),
  browser_family text not null default 'other' check (browser_family in ('chrome','safari','firefox','edge','other')),
  restaurant_id uuid references public.restaurants(id) on delete set null,
  order_id uuid references public.orders(id) on delete set null,
  occurred_at timestamptz not null default now()
);
create index if not exists website_analytics_events_date_idx
  on public.website_analytics_events(occurred_at desc);
create index if not exists website_analytics_events_session_idx
  on public.website_analytics_events(session_key, occurred_at desc);
create index if not exists website_analytics_events_type_date_idx
  on public.website_analytics_events(event_type, occurred_at desc);
create unique index if not exists website_analytics_order_conversion_uidx
  on public.website_analytics_events(order_id)
  where event_type = 'order_submitted' and order_id is not null;
alter table public.website_analytics_events enable row level security;
revoke all on public.website_analytics_events from public, anon, authenticated;

-- Analytics records are not audit/financial history: API roles cannot mutate them directly,
-- while an owner/admin may purge expired analytics through the audited retention RPC below.

create table if not exists public.platform_analytics_settings (
  singleton boolean primary key default true check (singleton is true),
  retention_days integer not null default 365 check (retention_days between 30 and 730),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);
insert into public.platform_analytics_settings(singleton) values (true)
on conflict (singleton) do nothing;
alter table public.platform_analytics_settings enable row level security;
revoke all on public.platform_analytics_settings from public, anon, authenticated;

create or replace function public.admin_get_platform_analytics_settings()
returns table(retention_days integer, updated_at timestamptz, updated_by uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'Only owner or admin can view analytics settings' using errcode = '42501';
  end if;
  return query
    select s.retention_days, s.updated_at, s.updated_by
    from public.platform_analytics_settings s where s.singleton is true;
end;
$$;
revoke all on function public.admin_get_platform_analytics_settings() from public, anon;
grant execute on function public.admin_get_platform_analytics_settings() to authenticated;

create or replace function public.admin_update_platform_analytics_retention(p_retention_days integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before integer;
begin
  if auth.uid() is null or not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'Only owner or admin can update analytics settings' using errcode = '42501';
  end if;
  if p_retention_days is null or p_retention_days not in (30, 90, 180, 365, 730) then
    raise exception 'Retention must be 30, 90, 180, 365 or 730 days' using errcode = '22023';
  end if;
  select s.retention_days into v_before
    from public.platform_analytics_settings s where s.singleton is true for update;
  update public.platform_analytics_settings
    set retention_days = p_retention_days, updated_at = now(), updated_by = auth.uid()
    where singleton is true;
  insert into public.audit_logs(actor_user_id, action, entity_table, entity_id, before_data, after_data)
  values (auth.uid(), 'platform_analytics_retention_updated', 'platform_analytics_settings', 'platform',
    jsonb_build_object('retention_days', v_before),
    jsonb_build_object('retention_days', p_retention_days));
  return jsonb_build_object('ok', true, 'retention_days', p_retention_days);
end;
$$;
revoke all on function public.admin_update_platform_analytics_retention(integer) from public, anon;
grant execute on function public.admin_update_platform_analytics_retention(integer) to authenticated;

create or replace function public.admin_purge_expired_platform_analytics()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_retention_days integer;
  v_website_deleted bigint := 0;
  v_qr_deleted bigint := 0;
  v_restaurant_qr_detail_deleted bigint := 0;
begin
  if auth.uid() is null or not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'Only owner or admin can purge analytics' using errcode = '42501';
  end if;
  select s.retention_days into v_retention_days
    from public.platform_analytics_settings s where s.singleton is true;
  if v_retention_days is null then raise exception 'Analytics retention settings are missing'; end if;

  delete from public.website_analytics_events
    where occurred_at < now() - make_interval(days => v_retention_days);
  get diagnostics v_website_deleted = row_count;
  delete from public.platform_qr_scan_events
    where scanned_at < now() - make_interval(days => v_retention_days);
  get diagnostics v_qr_deleted = row_count;
  delete from public.restaurant_qr_analytics_events
    where scanned_at < now() - make_interval(days => v_retention_days);
  get diagnostics v_restaurant_qr_detail_deleted = row_count;

  insert into public.audit_logs(actor_user_id, action, entity_table, entity_id, after_data)
  values (auth.uid(), 'platform_analytics_retention_purge', 'platform_analytics_events', 'expired',
    jsonb_build_object('retention_days', v_retention_days,
      'website_events_deleted', v_website_deleted, 'platform_qr_scans_deleted', v_qr_deleted,
      'restaurant_qr_analytics_deleted', v_restaurant_qr_detail_deleted));
  return jsonb_build_object('ok', true, 'retention_days', v_retention_days,
    'website_events_deleted', v_website_deleted, 'platform_qr_scans_deleted', v_qr_deleted,
    'restaurant_qr_analytics_deleted', v_restaurant_qr_detail_deleted);
end;
$$;
revoke all on function public.admin_purge_expired_platform_analytics() from public, anon;
grant execute on function public.admin_purge_expired_platform_analytics() to authenticated;

create or replace function public.resolve_platform_qr(p_public_code text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.platform_qr_codes q
    where q.singleton is true and q.public_code = left(coalesce(p_public_code, ''), 80)
  );
$$;
revoke all on function public.resolve_platform_qr(text) from public;
grant execute on function public.resolve_platform_qr(text) to anon, authenticated;

create or replace function public.record_platform_qr_scan(
  p_public_code text,
  p_source text default null,
  p_campaign text default null,
  p_visitor_key uuid default null,
  p_session_key uuid default null,
  p_device_type text default 'unknown',
  p_browser_family text default 'other'
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare v_exists boolean;
begin
  select exists (
    select 1 from public.platform_qr_codes q
    where q.singleton is true and q.public_code = left(coalesce(p_public_code, ''), 80)
  ) into v_exists;
  if not v_exists then return false; end if;

  insert into public.platform_qr_scan_events(
    qr_singleton, source, campaign, visitor_key, session_key, device_type, browser_family
  ) values (
    true,
    left(nullif(regexp_replace(coalesce(p_source, ''), '[^A-Za-z0-9_.-]', '', 'g'), ''), 100),
    left(nullif(regexp_replace(coalesce(p_campaign, ''), '[^A-Za-z0-9_.-]', '', 'g'), ''), 100),
    p_visitor_key, p_session_key,
    case when p_device_type in ('mobile','tablet','desktop') then p_device_type else 'unknown' end,
    case when p_browser_family in ('chrome','safari','firefox','edge') then p_browser_family else 'other' end
  );
  return true;
end;
$$;
revoke all on function public.record_platform_qr_scan(text,text,text,uuid,uuid,text,text) from public;
grant execute on function public.record_platform_qr_scan(text,text,text,uuid,uuid,text,text) to anon, authenticated;

create or replace function public.record_website_analytics_event(
  p_event_type text,
  p_visitor_key uuid,
  p_session_key uuid,
  p_path text default '/',
  p_referrer_host text default null,
  p_utm_source text default null,
  p_utm_medium text default null,
  p_utm_campaign text default null,
  p_device_type text default 'unknown',
  p_browser_family text default 'other',
  p_restaurant_id uuid default null,
  p_analytics_consent boolean default false
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare v_restaurant_id uuid;
begin
  if p_analytics_consent is not true then return false; end if;
  if p_event_type not in ('page_view','restaurant_list_view','restaurant_open','add_to_cart','checkout_start') then
    raise exception 'Unsupported analytics event' using errcode = '22023';
  end if;
  if p_visitor_key is null or p_session_key is null then
    raise exception 'Analytics visitor/session keys are required' using errcode = '22023';
  end if;

  if p_restaurant_id is not null then
    select r.id into v_restaurant_id from public.restaurants r
    where r.id = p_restaurant_id and r.status = 'active';
    if v_restaurant_id is null then return false; end if;
  end if;

  -- Prevent accidental duplicate React events and basic event flooding per session.
  if (select count(*) from public.website_analytics_events e
      where e.session_key = p_session_key and e.occurred_at > now() - interval '1 minute') >= 40 then
    return false;
  end if;
  if exists (
    select 1 from public.website_analytics_events e
    where e.session_key = p_session_key and e.event_type = p_event_type
      and e.path = left(coalesce(p_path, '/'), 300)
      and e.restaurant_id is not distinct from v_restaurant_id
      and e.occurred_at > now() - interval '3 seconds'
  ) then return false; end if;

  insert into public.website_analytics_events(
    event_type, visitor_key, session_key, path, referrer_host,
    utm_source, utm_medium, utm_campaign, device_type, browser_family, restaurant_id
  ) values (
    p_event_type, p_visitor_key, p_session_key,
    case when left(coalesce(p_path, '/'), 1) = '/' then left(coalesce(p_path, '/'), 300) else '/' end,
    left(nullif(regexp_replace(coalesce(p_referrer_host, ''), '[^A-Za-z0-9.-]', '', 'g'), ''), 150),
    left(nullif(regexp_replace(coalesce(p_utm_source, ''), '[^A-Za-z0-9_.-]', '', 'g'), ''), 100),
    left(nullif(regexp_replace(coalesce(p_utm_medium, ''), '[^A-Za-z0-9_.-]', '', 'g'), ''), 100),
    left(nullif(regexp_replace(coalesce(p_utm_campaign, ''), '[^A-Za-z0-9_.-]', '', 'g'), ''), 100),
    case when p_device_type in ('mobile','tablet','desktop') then p_device_type else 'unknown' end,
    case when p_browser_family in ('chrome','safari','firefox','edge') then p_browser_family else 'other' end,
    v_restaurant_id
  );
  return true;
end;
$$;
revoke all on function public.record_website_analytics_event(text,uuid,uuid,text,text,text,text,text,text,text,uuid,boolean) from public;
grant execute on function public.record_website_analytics_event(text,uuid,uuid,text,text,text,text,text,text,text,uuid,boolean) to anon, authenticated;

-- Order conversions are recorded only after the authenticated customer has a real order row.
create or replace function public.customer_record_website_order_conversion(
  p_order_id uuid,
  p_visitor_key uuid,
  p_session_key uuid,
  p_analytics_consent boolean default false
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare v_order public.orders%rowtype;
begin
  if p_analytics_consent is not true then return false; end if;
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_visitor_key is null or p_session_key is null then raise exception 'Analytics session keys are required' using errcode = '22023'; end if;
  select * into v_order from public.orders o
  where o.id = p_order_id and o.customer_id = auth.uid() and o.created_at >= now() - interval '24 hours';
  if not found then raise exception 'Order not found for this customer' using errcode = '42501'; end if;

  insert into public.website_analytics_events(
    event_type, visitor_key, session_key, path, device_type, browser_family, restaurant_id, order_id
  ) values (
    'order_submitted', p_visitor_key, p_session_key, '/order-confirmed', 'unknown', 'other', v_order.restaurant_id, v_order.id
  ) on conflict (order_id) where event_type = 'order_submitted' and order_id is not null do nothing;
  return true;
end;
$$;
revoke all on function public.customer_record_website_order_conversion(uuid,uuid,uuid,boolean) from public, anon;
grant execute on function public.customer_record_website_order_conversion(uuid,uuid,uuid,boolean) to authenticated;

-- Return nearby active restaurants sorted by straight-line proximity for discovery only.
-- Delivery eligibility mirrors checkout: both points must lie in the same active zone
-- with an active pricing rule. Final delivery fees still use the road-routing provider.
create or replace function public.get_nearby_restaurants(
  p_latitude double precision,
  p_longitude double precision,
  p_limit integer default 30
)
returns table(
  restaurant_id uuid,
  name text,
  slug text,
  description text,
  city text,
  address_line text,
  logo_path text,
  cover_path text,
  estimated_prep_minutes integer,
  online_orders_enabled boolean,
  whatsapp_orders_enabled boolean,
  phone_orders_enabled boolean,
  distance_meters double precision,
  is_open_now boolean,
  is_deliverable boolean,
  delivery_zone_name text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_customer_point extensions.geography;
  v_local_now timestamp without time zone := now() at time zone 'Asia/Damascus';
  v_weekday integer;
  v_local_time time without time zone;
  v_limit integer := greatest(1, least(coalesce(p_limit, 30), 50));
begin
  if p_latitude is null or p_latitude not between -90 and 90
     or p_longitude is null or p_longitude not between -180 and 180 then
    raise exception 'Invalid customer coordinates' using errcode = '22023';
  end if;
  v_customer_point := extensions.st_setsrid(extensions.st_makepoint(p_longitude, p_latitude), 4326)::extensions.geography;
  v_weekday := extract(dow from v_local_now)::integer;
  v_local_time := v_local_now::time;

  return query
  select
    r.id, r.name, r.slug, r.description, r.city, r.address_line,
    r.logo_path, r.cover_path, r.estimated_prep_minutes,
    r.online_orders_enabled, r.whatsapp_orders_enabled, r.phone_orders_enabled,
    extensions.st_distance(r.location, v_customer_point)::double precision,
    case
      when not exists (select 1 from public.restaurant_hours hx where hx.restaurant_id = r.id) then null
      else exists (
        select 1 from public.restaurant_hours h
        where h.restaurant_id = r.id and not h.is_closed and (
          (h.weekday = v_weekday and (
            (h.opens_at < h.closes_at and v_local_time >= h.opens_at and v_local_time < h.closes_at)
            or (h.opens_at > h.closes_at and v_local_time >= h.opens_at)
          ))
          or (h.weekday = ((v_weekday + 6) % 7) and not h.is_closed and h.opens_at > h.closes_at and v_local_time < h.closes_at)
        )
      )
    end as is_open_now,
    coalesce(zone_pick.has_active_pricing, false) as is_deliverable,
    zone_pick.zone_name
  from public.restaurants r
  left join lateral (
    -- Match checkout's zone choice exactly: choose the first covering zone by name,
    -- then check whether that selected zone has an active pricing rule.
    select z.id as zone_id, z.name as zone_name, exists (
      select 1 from public.pricing_rules pr
      where pr.zone_id = z.id and pr.is_active
        and (pr.valid_from is null or pr.valid_from <= now())
        and (pr.valid_until is null or pr.valid_until > now())
    ) as has_active_pricing
    from public.delivery_zones z
    where z.is_active and z.boundary is not null and z.city = r.city
      and extensions.st_covers(z.boundary::extensions.geometry, v_customer_point::extensions.geometry)
      and extensions.st_covers(z.boundary::extensions.geometry, r.location::extensions.geometry)
    order by z.name
    limit 1
  ) zone_pick on true
  where r.status = 'active' and r.location is not null
  order by extensions.st_distance(r.location, v_customer_point), r.name
  limit v_limit;
end;
$$;
revoke all on function public.get_nearby_restaurants(double precision,double precision,integer) from public;
grant execute on function public.get_nearby_restaurants(double precision,double precision,integer) to anon, authenticated;

-- One admin-only summary RPC returns aggregates, never raw visitor/session identifiers.
create or replace function public.admin_get_platform_analytics(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_days integer := greatest(1, least(coalesce(p_days, 30), 365));
  v_code text;
  v_result jsonb;
begin
  if auth.uid() is null or not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'Only owner or admin can view platform analytics' using errcode = '42501';
  end if;
  select q.public_code into v_code from public.platform_qr_codes q where q.singleton is true;

  select jsonb_build_object(
    'generated_at', now(),
    'period_days', v_days,
    'website', jsonb_build_object(
      'page_views', (select count(*) from public.website_analytics_events e where e.event_type = 'page_view' and e.occurred_at >= now() - make_interval(days => v_days)),
      'restaurant_list_views', (select count(*) from public.website_analytics_events e where e.event_type = 'restaurant_list_view' and e.occurred_at >= now() - make_interval(days => v_days)),
      'visits', (select count(distinct e.session_key) from public.website_analytics_events e where e.event_type = 'page_view' and e.occurred_at >= now() - make_interval(days => v_days)),
      'unique_visitors', (select count(distinct e.visitor_key) from public.website_analytics_events e where e.event_type = 'page_view' and e.occurred_at >= now() - make_interval(days => v_days)),
      'restaurant_opens', (select count(*) from public.website_analytics_events e where e.event_type = 'restaurant_open' and e.occurred_at >= now() - make_interval(days => v_days)),
      'add_to_cart', (select count(*) from public.website_analytics_events e where e.event_type = 'add_to_cart' and e.occurred_at >= now() - make_interval(days => v_days)),
      'checkout_starts', (select count(*) from public.website_analytics_events e where e.event_type = 'checkout_start' and e.occurred_at >= now() - make_interval(days => v_days)),
      'registered_orders', (select count(*) from public.website_analytics_events e where e.event_type = 'order_submitted' and e.occurred_at >= now() - make_interval(days => v_days)),
      'conversion_rate_percent', case
        when (select count(distinct e.session_key) from public.website_analytics_events e where e.event_type = 'page_view' and e.occurred_at >= now() - make_interval(days => v_days)) = 0 then 0
        else round(100.0 * (select count(distinct e.session_key) from public.website_analytics_events e where e.event_type = 'order_submitted' and e.occurred_at >= now() - make_interval(days => v_days)) /
          (select count(distinct e.session_key) from public.website_analytics_events e where e.event_type = 'page_view' and e.occurred_at >= now() - make_interval(days => v_days)), 2)
      end,
      'by_day', coalesce((
        select jsonb_agg(jsonb_build_object('day', d.day, 'page_views', d.page_views, 'visits', d.visits) order by d.day)
        from (
          select (e.occurred_at at time zone 'Asia/Damascus')::date as day,
            count(*) filter (where e.event_type = 'page_view') as page_views,
            count(distinct e.session_key) filter (where e.event_type = 'page_view') as visits
          from public.website_analytics_events e
          where e.occurred_at >= now() - make_interval(days => v_days)
          group by (e.occurred_at at time zone 'Asia/Damascus')::date
        ) d
      ), '[]'::jsonb),
      'sources', coalesce((
        select jsonb_agg(jsonb_build_object('source', s.source, 'visits', s.visits) order by s.visits desc)
        from (
          select coalesce(nullif(e.utm_source,''), nullif(e.referrer_host,''), 'مباشر') as source,
            count(distinct e.session_key) as visits
          from public.website_analytics_events e
          where e.event_type = 'page_view' and e.occurred_at >= now() - make_interval(days => v_days)
          group by coalesce(nullif(e.utm_source,''), nullif(e.referrer_host,''), 'مباشر')
          order by visits desc limit 12
        ) s
      ), '[]'::jsonb),
      'devices', coalesce((
        select jsonb_agg(jsonb_build_object('device', d.device_type, 'visits', d.visits) order by d.visits desc)
        from (
          select e.device_type, count(distinct e.session_key) as visits
          from public.website_analytics_events e
          where e.event_type = 'page_view' and e.occurred_at >= now() - make_interval(days => v_days)
          group by e.device_type
        ) d
      ), '[]'::jsonb),
      'browsers', coalesce((
        select jsonb_agg(jsonb_build_object('browser', d.browser_family, 'visits', d.visits) order by d.visits desc)
        from (
          select e.browser_family, count(distinct e.session_key) as visits
          from public.website_analytics_events e
          where e.event_type = 'page_view' and e.occurred_at >= now() - make_interval(days => v_days)
          group by e.browser_family
        ) d
      ), '[]'::jsonb)
    ),
    'platform_qr', jsonb_build_object(
      'public_code', v_code,
      'total_scans', (select count(*) from public.platform_qr_scan_events e where e.scanned_at >= now() - make_interval(days => v_days)),
      'unique_sessions', (select count(distinct e.session_key) from public.platform_qr_scan_events e where e.scanned_at >= now() - make_interval(days => v_days) and e.session_key is not null),
      'scans_7d', (select count(*) from public.platform_qr_scan_events e where e.scanned_at >= now() - interval '7 days'),
      'last_scan_at', (select max(e.scanned_at) from public.platform_qr_scan_events e),
      'by_day', coalesce((
        select jsonb_agg(jsonb_build_object('day', d.day, 'scans', d.scans) order by d.day)
        from (
          select (e.scanned_at at time zone 'Asia/Damascus')::date as day, count(*) as scans
          from public.platform_qr_scan_events e
          where e.scanned_at >= now() - make_interval(days => v_days)
          group by (e.scanned_at at time zone 'Asia/Damascus')::date
        ) d
      ), '[]'::jsonb),
      'sources', coalesce((
        select jsonb_agg(jsonb_build_object('source', s.source, 'scans', s.scans) order by s.scans desc)
        from (
          select coalesce(nullif(e.source,''), 'غير محدد') as source, count(*) as scans
          from public.platform_qr_scan_events e
          where e.scanned_at >= now() - make_interval(days => v_days)
          group by coalesce(nullif(e.source,''), 'غير محدد')
          order by scans desc limit 10
        ) s
      ), '[]'::jsonb),
      'campaigns', coalesce((
        select jsonb_agg(jsonb_build_object('campaign', c.campaign, 'scans', c.scans) order by c.scans desc)
        from (
          select coalesce(nullif(e.campaign,''), 'غير محددة') as campaign, count(*) as scans
          from public.platform_qr_scan_events e
          where e.scanned_at >= now() - make_interval(days => v_days)
          group by coalesce(nullif(e.campaign,''), 'غير محددة')
          order by scans desc limit 10
        ) c
      ), '[]'::jsonb),
      'devices', coalesce((
        select jsonb_agg(jsonb_build_object('device', d.device_type, 'scans', d.scans) order by d.scans desc)
        from (
          select e.device_type, count(*) as scans from public.platform_qr_scan_events e
          where e.scanned_at >= now() - make_interval(days => v_days) group by e.device_type
        ) d
      ), '[]'::jsonb),
      'browsers', coalesce((
        select jsonb_agg(jsonb_build_object('browser', d.browser_family, 'scans', d.scans) order by d.scans desc)
        from (
          select e.browser_family, count(*) as scans from public.platform_qr_scan_events e
          where e.scanned_at >= now() - make_interval(days => v_days) group by e.browser_family
        ) d
      ), '[]'::jsonb)
    ),
    'restaurant_qr', jsonb_build_object(
      'total_scans', (select count(*) from public.qr_scan_events e where e.scanned_at >= now() - make_interval(days => v_days)),
      'unique_sessions', (select count(distinct e.session_key) from public.restaurant_qr_analytics_events e where e.scanned_at >= now() - make_interval(days => v_days)),
      'by_day', coalesce((
        select jsonb_agg(jsonb_build_object('day', d.day, 'scans', d.scans) order by d.day)
        from (
          select (e.scanned_at at time zone 'Asia/Damascus')::date as day, count(*) as scans
          from public.qr_scan_events e
          where e.scanned_at >= now() - make_interval(days => v_days)
          group by (e.scanned_at at time zone 'Asia/Damascus')::date
        ) d
      ), '[]'::jsonb),
      'sources', coalesce((
        select jsonb_agg(jsonb_build_object('source', s.source, 'scans', s.scans) order by s.scans desc)
        from (
          select coalesce(nullif(e.source,''), 'غير محدد') as source, count(*) as scans
          from public.qr_scan_events e where e.scanned_at >= now() - make_interval(days => v_days)
          group by coalesce(nullif(e.source,''), 'غير محدد') order by scans desc limit 12
        ) s
      ), '[]'::jsonb),
      'campaigns', coalesce((
        select jsonb_agg(jsonb_build_object('campaign', c.campaign, 'scans', c.scans) order by c.scans desc)
        from (
          select coalesce(nullif(e.campaign,''), 'غير محددة') as campaign, count(*) as scans
          from public.restaurant_qr_analytics_events e where e.scanned_at >= now() - make_interval(days => v_days)
          group by coalesce(nullif(e.campaign,''), 'غير محددة') order by scans desc limit 12
        ) c
      ), '[]'::jsonb),
      'devices', coalesce((
        select jsonb_agg(jsonb_build_object('device', d.device_type, 'scans', d.scans) order by d.scans desc)
        from (
          select e.device_type, count(*) as scans from public.restaurant_qr_analytics_events e
          where e.scanned_at >= now() - make_interval(days => v_days) group by e.device_type
        ) d
      ), '[]'::jsonb),
      'browsers', coalesce((
        select jsonb_agg(jsonb_build_object('browser', d.browser_family, 'scans', d.scans) order by d.scans desc)
        from (
          select e.browser_family, count(*) as scans from public.restaurant_qr_analytics_events e
          where e.scanned_at >= now() - make_interval(days => v_days) group by e.browser_family
        ) d
      ), '[]'::jsonb),
      'restaurants', coalesce((
        select jsonb_agg(jsonb_build_object(
          'restaurant_id', r.id, 'name', r.name,
          'total_scans', x.total_scans, 'scans_7d', x.scans_7d,
          'unique_sessions', x.unique_sessions,
          'attributed_orders', x.attributed_orders,
          'last_scan_at', x.last_scan_at,
          'sources', x.sources, 'campaigns', x.campaigns
        ) order by x.total_scans desc, r.name)
        from (
          select q.restaurant_id,
            count(e.id) filter (where e.scanned_at >= now() - make_interval(days => v_days)) as total_scans,
            count(e.id) filter (where e.scanned_at >= now() - interval '7 days') as scans_7d,
            (select count(distinct ae.session_key)
              from public.restaurant_qr_analytics_events ae
              join public.restaurant_qr_codes aqr on aqr.id = ae.qr_code_id
              where aqr.restaurant_id = q.restaurant_id and ae.scanned_at >= now() - make_interval(days => v_days)) as unique_sessions,
            (
              select count(distinct we.order_id)
              from public.restaurant_qr_analytics_events ex
              join public.restaurant_qr_codes exq on exq.id = ex.qr_code_id
              join public.website_analytics_events we on we.session_key = ex.session_key
                and we.event_type = 'order_submitted'
                and we.restaurant_id = q.restaurant_id
                and we.occurred_at >= ex.scanned_at
                and we.occurred_at >= now() - make_interval(days => v_days)
              where exq.restaurant_id = q.restaurant_id
                and ex.scanned_at >= now() - make_interval(days => v_days)
            ) as attributed_orders,
            max(e.scanned_at) filter (where e.scanned_at >= now() - make_interval(days => v_days)) as last_scan_at,
            coalesce((
              select jsonb_agg(jsonb_build_object('source', sr.source, 'scans', sr.scans) order by sr.scans desc)
              from (
                select coalesce(nullif(es.source,''), 'غير محدد') as source, count(*) as scans
                from public.qr_scan_events es
                join public.restaurant_qr_codes qs on qs.id = es.qr_code_id
                where qs.restaurant_id = q.restaurant_id and es.scanned_at >= now() - make_interval(days => v_days)
                group by coalesce(nullif(es.source,''), 'غير محدد') order by scans desc limit 8
              ) sr
            ), '[]'::jsonb) as sources,
            coalesce((
              select jsonb_agg(jsonb_build_object('campaign', cr.campaign, 'scans', cr.scans) order by cr.scans desc)
              from (
                select coalesce(nullif(ec.campaign,''), 'غير محددة') as campaign, count(*) as scans
                from public.restaurant_qr_analytics_events ec
                join public.restaurant_qr_codes ecq on ecq.id = ec.qr_code_id
                where ecq.restaurant_id = q.restaurant_id and ec.scanned_at >= now() - make_interval(days => v_days)
                group by coalesce(nullif(ec.campaign,''), 'غير محددة') order by scans desc limit 8
              ) cr
            ), '[]'::jsonb) as campaigns
          from public.restaurant_qr_codes q
          left join public.qr_scan_events e on e.qr_code_id = q.id
            and e.scanned_at >= now() - make_interval(days => greatest(v_days, 7))
          group by q.restaurant_id
        ) x
        join public.restaurants r on r.id = x.restaurant_id
      ), '[]'::jsonb)
    )
  ) into v_result;
  return v_result;
end;
$$;
revoke all on function public.admin_get_platform_analytics(integer) from public, anon;
grant execute on function public.admin_get_platform_analytics(integer) to authenticated;

comment on table public.platform_qr_codes is 'One stable QR identity for the public platform homepage, separate from restaurant QR codes.';
comment on table public.platform_qr_scan_events is 'Append-only platform homepage QR scans; no raw IP addresses or direct personal identifiers.';
comment on table public.restaurant_qr_analytics_events is 'Consent-linked restaurant QR dimensions in a separate retention-managed table; the original QR scan ledger remains unchanged.';
comment on table public.website_analytics_events is 'Consent-gated, privacy-minimized first-party website funnel analytics; retention is controlled by owner/admin RPC.';
comment on table public.platform_analytics_settings is 'Owner/admin settings for analytics data retention; default 365 days.';
comment on function public.get_nearby_restaurants(double precision,double precision,integer) is 'Nearby discovery sorted by straight-line distance; is_deliverable reflects shared active delivery zone and pricing rule. Final fee uses road distance.';

-- Administrative restaurant location map data; raw coordinates remain admin-only.
create or replace function public.admin_get_restaurant_locations()
returns table(
  restaurant_id uuid,
  restaurant_name text,
  city text,
  address_line text,
  status text,
  latitude double precision,
  longitude double precision
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'Only owner or admin can view restaurant locations' using errcode = '42501';
  end if;
  return query
  select r.id, r.name, r.city, r.address_line, r.status,
    extensions.st_y(r.location::extensions.geometry),
    extensions.st_x(r.location::extensions.geometry)
  from public.restaurants r
  order by r.city, r.name;
end;
$$;
revoke all on function public.admin_get_restaurant_locations() from public, anon;
grant execute on function public.admin_get_restaurant_locations() to authenticated;

comment on function public.admin_get_restaurant_locations() is 'Owner/admin-only restaurant locations and missing-location records for the management map.';
