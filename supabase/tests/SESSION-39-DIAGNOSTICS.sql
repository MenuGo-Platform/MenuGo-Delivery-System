-- Session 39 diagnostics. Run manually against a non-production Supabase project.

-- 1. Tables and RLS state.
select n.nspname as schema_name,c.relname as table_name,c.relrowsecurity as rls_enabled
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname in (
  'web_push_subscriptions','advertising_campaigns','advertising_campaign_recipients',
  'advertising_push_deliveries','advertising_push_attempts'
)
order by c.relname;

-- 2. Direct client privileges should be absent for protected tables.
select table_name,privilege_type,grantee
from information_schema.table_privileges
where table_schema='public' and table_name in (
  'web_push_subscriptions','advertising_campaigns','advertising_campaign_recipients',
  'advertising_push_deliveries','advertising_push_attempts'
) and grantee in ('anon','authenticated')
order by table_name,grantee,privilege_type;

-- 3. Campaign aggregate metrics (no recipient PII).
select c.id,c.title,c.audience,c.status,c.send_push,c.show_on_website,c.scheduled_at,
  count(distinct r.user_id) as recipients,
  count(distinct r.user_id) filter (where r.opened_at is not null) as opened,
  count(distinct r.user_id) filter (where r.clicked_at is not null) as clicked,
  count(distinct d.id) filter (where d.status='queued') as push_queued,
  count(distinct d.id) filter (where d.status='sent') as push_accepted,
  count(distinct d.id) filter (where d.status='failed') as push_failed,
  count(distinct d.id) filter (where d.status='skipped') as push_skipped
from public.advertising_campaigns c
left join public.advertising_campaign_recipients r on r.campaign_id=c.id
left join public.advertising_push_deliveries d on d.campaign_id=c.id
group by c.id
order by c.created_at desc limit 50;

-- 4. Any user over the campaign Push frequency cap (should return no rows).
select user_id,count(distinct campaign_id) as push_campaigns_last_24h
from public.advertising_push_deliveries
where created_at>now()-interval '24 hours' and status in ('queued','sent','failed')
group by user_id having count(distinct campaign_id)>3;

-- 5. Orphan campaign notifications (should return no rows).
select n.id,n.user_id,n.data->>'campaign_id' as campaign_id
from public.notifications n
where n.channel='in_app' and n.data->>'notification_type'='marketing_campaign'
  and not exists(select 1 from public.advertising_campaign_recipients r where r.in_app_notification_id=n.id);

-- 6. Active subscriptions by transport (aggregated only).
select 'web_push' as transport,count(*) as active_subscriptions
from public.web_push_subscriptions where is_active
union all
select 'expo',count(*) from public.device_push_tokens where is_active;

-- 7. Public website display is restricted to active broad-audience campaigns.
select id,title,audience,status,show_on_website,started_at
from public.advertising_campaigns
where show_on_website and audience<>'all_customers'; -- should return no rows

-- 8. Confirm the public RPC has only the expected execution grants.
select routine_name,grantee,privilege_type
from information_schema.routine_privileges
where routine_schema='public' and routine_name='get_active_public_advertising_campaigns'
order by grantee;

-- 9. Untrusted endpoint hosts should not exist in the subscription table.
select id,user_id,endpoint
from public.web_push_subscriptions
where endpoint !~* '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/'; -- should return no rows
