-- Session 30 diagnostics. Read-only; run after migrations through 20261203003100.

-- 1) Restaurant counts by state and channel configuration.
select
  status,
  count(*) as restaurants,
  count(*) filter (where restaurant_portal_enabled) as portal_enabled,
  count(*) filter (where online_orders_enabled) as platform_orders_enabled,
  count(*) filter (where whatsapp_orders_enabled) as whatsapp_enabled,
  count(*) filter (where phone_orders_enabled) as phone_enabled
from public.restaurants
group by status
order by status;

-- 2) Restaurants without QR records (expected: zero).
select r.id, r.name, r.slug, r.status
from public.restaurants r
left join public.restaurant_qr_codes q on q.restaurant_id = r.id
where q.id is null;

-- 3) Duplicate QR links or public codes (both expected: zero rows).
select restaurant_id, count(*)
from public.restaurant_qr_codes
group by restaurant_id
having count(*) > 1;
select public_code, count(*)
from public.restaurant_qr_codes
group by public_code
having count(*) > 1;

-- 4) Verify private notes table is protected and has RLS enabled.
select
  c.relname as table_name,
  c.relrowsecurity as rls_enabled,
  has_table_privilege('anon', 'public.restaurant_management_private', 'select') as anon_can_select,
  has_table_privilege('authenticated', 'public.restaurant_management_private', 'select') as authenticated_can_select
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname = 'restaurant_management_private';

-- 5) Verify Session 30 functions and triggers exist.
select p.proname, pg_get_function_identity_arguments(p.oid) as arguments
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'admin_get_restaurant_management',
    'admin_create_managed_restaurant',
    'admin_update_restaurant_profile',
    'admin_set_restaurant_status',
    'admin_set_restaurant_hours',
    'admin_set_restaurant_member_by_identity',
    'can_manage_restaurant',
    'can_manage_restaurant_settings',
    'enforce_restaurant_order_channel_settings'
  )
order by p.proname;

select t.tgname, c.relname as table_name, pg_get_triggerdef(t.oid) as definition
from pg_trigger t
join pg_class c on c.oid = t.tgrelid
join pg_namespace n on n.oid = c.relnamespace
where not t.tgisinternal
  and n.nspname = 'public'
  and t.tgname in ('trg_enforce_restaurant_order_channel_settings','restaurants_create_qr_code')
order by c.relname, t.tgname;

-- 6) Current membership levels. Review restaurants with no owner before assigning staff.
select
  r.id as restaurant_id,
  r.name,
  count(ru.user_id) filter (where ru.access_level = 'owner') as owners,
  count(ru.user_id) filter (where ru.access_level = 'manager') as managers,
  count(ru.user_id) filter (where ru.access_level = 'staff') as staff
from public.restaurants r
left join public.restaurant_users ru on ru.restaurant_id = r.id
group by r.id, r.name
order by r.name;

-- 7) QR scan totals; no raw IP is part of this schema.
select
  r.id,
  r.name,
  q.public_code,
  count(e.id) as total_scans,
  count(e.id) filter (where e.scanned_at >= now() - interval '7 days') as scans_last_7_days,
  max(e.scanned_at) as last_scan_at
from public.restaurants r
left join public.restaurant_qr_codes q on q.restaurant_id = r.id
left join public.qr_scan_events e on e.qr_code_id = q.id
group by r.id, r.name, q.public_code
order by r.name;
