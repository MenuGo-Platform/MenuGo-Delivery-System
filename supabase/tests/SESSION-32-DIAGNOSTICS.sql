-- Session 32 read-only diagnostics. Run on staging after migration 033.
-- These queries do not alter project data.

-- 1) Support role and current active staff counts.
select r.code, r.display_name, count(*) filter (where p.is_active) as active_users
from public.roles r
left join public.user_roles ur on ur.role_id = r.id
left join public.profiles p on p.id = ur.user_id
where r.code = 'support'
group by r.code, r.display_name;

-- 2) Ticket queue counts by status and priority.
select status, priority, count(*) as ticket_count,
       min(created_at) as oldest_ticket_at, max(updated_at) as latest_updated_at
from public.support_tickets
group by status, priority
order by case priority when 'urgent' then 1 when 'high' then 2 when 'normal' then 3 else 4 end, status;

-- 3) Tickets with an order but missing derived restaurant/driver associations.
select st.id, st.order_id, st.category, st.status,
       st.restaurant_id, st.driver_id, o.order_channel, o.restaurant_id as order_restaurant_id
from public.support_tickets st
join public.orders o on o.id = st.order_id
where (o.order_channel <> 'direct' and st.restaurant_id is null)
   or (st.driver_id is null and exists (
       select 1 from public.delivery_assignments da
       where da.order_id = st.order_id and da.status in ('accepted','completed')
   ))
order by st.created_at desc;

-- 4) Append-only event volume and internal/public split.
select event_type, is_internal, count(*) as event_count,
       min(created_at) as first_event_at, max(created_at) as last_event_at
from public.support_ticket_events
group by event_type, is_internal
order by event_type, is_internal;

-- 5) Verify immutable trigger and RLS are present.
select c.relname as table_name, c.relrowsecurity as rls_enabled,
       t.tgname as trigger_name, t.tgenabled as trigger_enabled
from pg_class c
left join pg_trigger t on t.tgrelid = c.oid and not t.tgisinternal
  and t.tgname = 'support_ticket_events_immutable'
where c.relnamespace = 'public'::regnamespace
  and c.relname in ('support_tickets','support_ticket_events','driver_ratings','restaurant_ratings','delivery_experience_ratings')
order by c.relname;

-- 6) Policies on support and rating tables.
select schemaname, tablename, policyname, cmd, roles, qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename in ('support_tickets','support_ticket_events','driver_ratings','restaurant_ratings','delivery_experience_ratings')
order by tablename, policyname;

-- 7) Ratings counts and averages by type.
select 'restaurant' as rating_type, count(*) as rating_count, round(avg(rating)::numeric,2) as average_rating
from public.restaurant_ratings
union all
select 'driver', count(*), round(avg(rating)::numeric,2) from public.driver_ratings
union all
select 'delivery', count(*), round(avg(rating)::numeric,2) from public.delivery_experience_ratings;

-- 8) Ensure the support RPCs exist, are SECURITY DEFINER, and have a locked search_path.
select p.oid::regprocedure as function_name, p.prosecdef as security_definer,
       p.proconfig as function_settings
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'is_support_staff','customer_create_support_ticket','customer_reply_support_ticket',
    'support_get_agents','support_get_ticket_queue','support_update_ticket',
    'customer_submit_order_ratings','get_customer_order_history','support_get_rating_overview'
  )
order by p.proname;

-- 9) Inspect notification volume for support-related notifications.
select title, count(*) as notification_count,
       max(created_at) as latest_notification_at
from public.notifications
where title in ('شكوى جديدة','رد جديد من العميل','رد من فريق الدعم')
group by title
order by title;
