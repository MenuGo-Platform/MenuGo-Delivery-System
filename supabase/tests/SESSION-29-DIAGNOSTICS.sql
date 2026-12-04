-- Session 29 diagnostics. Run after all migrations through 20261203003000.

-- 1) Operations event table, RLS and indexes.
select c.relname, c.relrowsecurity
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname = 'delivery_operations_events';

select indexname, indexdef
from pg_indexes
where schemaname = 'public'
  and tablename = 'delivery_operations_events'
order by indexname;

-- 2) Security posture and definitions of the operations RPCs.
select p.proname,
       p.prosecdef as security_definer,
       coalesce(array_to_string(p.proconfig, ', '), '') as function_settings,
       pg_get_function_identity_arguments(p.oid) as arguments
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'admin_get_operations_center',
    'admin_record_order_intervention',
    'admin_assign_driver_to_order',
    'capture_delivery_assignment_operations_event'
  )
order by p.proname;

-- 3) Table grants: authenticated may read through RLS, but must not mutate directly.
select grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name = 'delivery_operations_events'
  and grantee in ('anon', 'authenticated')
order by grantee, privilege_type;

-- 4) Active operational queue (counts only; no customer contact fields).
select status, order_channel, fulfillment_type, count(*) as order_count
from public.orders
where status in ('placed','confirmed','preparing','ready','assigned','picked_up','on_the_way')
group by status, order_channel, fulfillment_type
order by status, order_channel, fulfillment_type;

-- 5) Current unassigned delivery work and active driver workload.
select count(*) as unassigned_delivery_orders
from public.orders o
where o.fulfillment_type = 'delivery'
  and o.status in ('ready','assigned','picked_up','on_the_way')
  and not exists (
    select 1 from public.delivery_assignments a
    where a.order_id = o.id and a.status in ('offered','accepted')
  );

select d.availability_status, count(*) as active_driver_count
from public.drivers d
join public.profiles p on p.id = d.user_id and p.is_active
where d.approval_status = 'approved' and d.employment_status = 'active'
group by d.availability_status
order by d.availability_status;

-- 6) Recent audit history (staff identity is resolved through profiles).
select e.id, e.order_id, o.order_number, e.event_type, e.reason,
       actor.full_name as actor_name, driver_profile.full_name as driver_name,
       e.created_at, e.details
from public.delivery_operations_events e
join public.orders o on o.id = e.order_id
left join public.profiles actor on actor.id = e.actor_user_id
left join public.drivers d on d.id = e.driver_id
left join public.profiles driver_profile on driver_profile.id = d.user_id
order by e.created_at desc, e.id desc
limit 100;


-- 7) Realtime publication coverage for the operational center.
select schemaname, tablename
from pg_publication_tables
where pubname = 'supabase_realtime'
  and schemaname = 'public'
  and tablename in (
    'orders', 'delivery_assignments', 'delivery_dispatches',
    'delivery_operations_events', 'driver_locations', 'driver_live_locations'
  )
order by tablename;
