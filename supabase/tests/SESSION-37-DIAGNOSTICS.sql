-- Session 37 diagnostics. Run with a privileged SQL editor in the test project.
-- Deliberately avoids selecting phone numbers, emails, or raw push tokens.

-- 1) Channel configuration; all external channels should start disabled.
select channel, provider, is_enabled, integration_status, last_verified_at, updated_at
from public.notification_channel_settings
order by channel;

-- 2) RLS enabled state for the new tables.
select c.relname as table_name, c.relrowsecurity as rls_enabled, c.relforcerowsecurity as force_rls
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public'
  and c.relname in ('notification_channel_settings','notification_templates','user_notification_preferences','device_push_tokens','notification_test_push_tokens','notification_delivery_attempts')
order by c.relname;

-- 3) Policy inventory for the new tables.
select tablename, policyname, roles, cmd
from pg_policies
where schemaname='public'
  and tablename in ('notification_channel_settings','notification_templates','user_notification_preferences','device_push_tokens','notification_test_push_tokens','notification_delivery_attempts')
order by tablename, policyname;

-- 4) Delivery queue counts, grouped without recipient identifiers.
select channel, delivery_status, count(*) as row_count,
       count(*) filter (where data->>'is_test'='true') as test_rows
from public.notifications
where channel <> 'in_app'
group by channel, delivery_status
order by channel, delivery_status;

-- 5) Attempt outcomes; error_code values are provider codes only.
select channel, a.outcome, count(*) as attempt_count,
       max(a.attempted_at) as latest_attempt_at
from public.notification_delivery_attempts a
join public.notifications n on n.id=a.notification_id
where n.channel <> 'in_app'
group by channel, a.outcome
order by channel, a.outcome;

-- 6) Preference counts only, without user identifiers.
select channel, enabled, count(*) as preference_count
from public.user_notification_preferences
group by channel, enabled
order by channel, enabled;

-- 7) Push token counts only; never select push_token itself in routine diagnostics.
select platform, is_active, count(*) as token_count
from public.device_push_tokens
group by platform, is_active
order by platform, is_active;

-- 8) Verify default template coverage per channel.
select channel, count(*) as template_count,
       count(*) filter (where is_enabled) as enabled_templates
from public.notification_templates
group by channel
order by channel;

-- 9) Company test-device count only; never reveal the test token.
select count(*) as company_test_device_count
from public.notification_test_push_tokens;
