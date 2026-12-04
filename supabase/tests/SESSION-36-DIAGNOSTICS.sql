-- Session 36 read-only diagnostics. Run after migration 036 on staging.

-- 1) Session 36 tables and RLS state.
select c.relname as table_name, c.relrowsecurity as rls_enabled, c.relforcerowsecurity as force_rls
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in ('platform_qr_codes','platform_qr_scan_events','restaurant_qr_analytics_events','website_analytics_events','platform_analytics_settings')
order by c.relname;

-- 2) Row counts and stable platform QR identity.
select 'platform_qr_codes' as object_name, count(*)::bigint as rows from public.platform_qr_codes
union all
select 'platform_qr_scan_events', count(*)::bigint from public.platform_qr_scan_events
union all
select 'restaurant_qr_analytics_events', count(*)::bigint from public.restaurant_qr_analytics_events
union all
select 'website_analytics_events', count(*)::bigint from public.website_analytics_events;

select singleton, length(public_code) as code_length, created_at, updated_at
from public.platform_qr_codes;

-- 3) Analytics event type distribution and date range.
select event_type, count(*) as event_count, min(occurred_at) as first_event, max(occurred_at) as last_event
from public.website_analytics_events
group by event_type
order by event_type;

-- 4) QR scan totals for main platform and restaurant QR separately.
select count(*) as platform_qr_scans, min(scanned_at) as first_scan, max(scanned_at) as last_scan
from public.platform_qr_scan_events;
select count(*) as restaurant_qr_scans,
       min(scanned_at) as first_scan, max(scanned_at) as last_scan
from public.qr_scan_events;

-- Session/campaign/device/browser dimensions are intentionally kept separately
-- and only exist when the visitor accepted optional analytics.
select count(distinct session_key) as consented_unique_sessions,
       count(*) filter (where campaign is not null) as scans_with_campaign,
       count(*) as consented_detail_rows
from public.restaurant_qr_analytics_events
where scanned_at >= now() - interval '30 days';

select q.source, a.campaign, a.device_type, a.browser_family, count(*) as scans
from public.restaurant_qr_analytics_events a
join public.qr_scan_events q on q.id = a.scan_event_id
where a.scanned_at >= now() - interval '30 days'
group by q.source, a.campaign, a.device_type, a.browser_family
order by scans desc
limit 50;

-- 5) Current retention configuration.
select retention_days, updated_at, updated_by
from public.platform_analytics_settings;

-- 6) Function privileges and security-definer/search_path flags.
select p.proname,
       p.prosecdef as security_definer,
       p.proconfig,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon_can_execute,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_can_execute
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'resolve_platform_qr','record_platform_qr_scan','record_restaurant_qr_scan','record_website_analytics_event',
    'customer_record_website_order_conversion','get_nearby_restaurants',
    'admin_get_platform_analytics','admin_get_restaurant_locations',
    'admin_get_platform_analytics_settings','admin_update_platform_analytics_retention',
    'admin_purge_expired_platform_analytics'
  )
order by p.proname;

-- 7) Restaurant location coverage.
select count(*) as total_restaurants,
       count(*) filter (where location is not null) as restaurants_with_location,
       count(*) filter (where location is null) as restaurants_missing_location
from public.restaurants;

-- 8) Current delivery zone/pricing coverage.
select z.id, z.name, z.city, z.is_active,
       count(pr.id) filter (where pr.is_active and (pr.valid_from is null or pr.valid_from <= now()) and (pr.valid_until is null or pr.valid_until > now())) as active_pricing_rules
from public.delivery_zones z
left join public.pricing_rules pr on pr.zone_id = z.id
group by z.id, z.name, z.city, z.is_active
order by z.city, z.name;

-- 9) Recent administrative retention actions.
select action, created_at, actor_user_id, before_data, after_data
from public.audit_logs
where entity_table in ('platform_analytics_settings','platform_analytics_events')
order by created_at desc
limit 50;
