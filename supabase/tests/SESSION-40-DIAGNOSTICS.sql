-- Session 40: read-only database integrity and security diagnostics.
-- Run AFTER applying all migrations through 20261204004000 on a disposable/test database.
-- This file performs catalog reads only. It does not mutate business data.

-- 1) Assert the Session 39 Push completion regression is corrected.
do $$
declare
  v_def text;
begin
  select regexp_replace(lower(pg_get_functiondef(
    'public.worker_complete_advertising_push_delivery(uuid,text,text,text,integer)'::regprocedure
  )), '\s+', '', 'g') into v_def;
  if position('next_attempt_at=coalesce(v_next,now())' in v_def) = 0 then
    raise exception 'Session 40 regression check failed: final Push outcomes can still set next_attempt_at to NULL';
  end if;
  if position('p_outcomeisnull' in v_def) = 0 or position('p_retry_secondsisnull' in v_def) = 0 then
    raise exception 'Session 40 regression check failed: Push completion does not reject NULL outcome/retry values';
  end if;

  select regexp_replace(lower(pg_get_functiondef(
    'public.worker_expand_advertising_campaigns(integer,integer)'::regprocedure
  )), '\s+', '', 'g') into v_def;
  if position('p_campaign_limitisnull' in v_def) = 0 or position('p_batch_sizeisnull' in v_def) = 0 then
    raise exception 'Session 40 regression check failed: campaign expansion does not reject NULL batch bounds';
  end if;

  select regexp_replace(lower(pg_get_functiondef(
    'public.worker_claim_advertising_push_deliveries(integer)'::regprocedure
  )), '\s+', '', 'g') into v_def;
  if position('p_limitisnull' in v_def) = 0 then
    raise exception 'Session 40 regression check failed: Push claim does not reject NULL limit';
  end if;

  select regexp_replace(lower(pg_get_functiondef(
    'public.complete_notification_delivery(uuid,text,text,text,text,integer)'::regprocedure
  )), '\s+', '', 'g') into v_def;
  if position('p_outcomeisnull' in v_def) = 0 or position('p_retry_secondsisnull' in v_def) = 0 then
    raise exception 'Session 40 regression check failed: notification completion does not reject NULL outcome/retry values';
  end if;
end;
$$;

-- 2) All application tables in public should have RLS enabled.
select n.nspname as schema_name, c.relname as table_name, c.relrowsecurity as rls_enabled
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind in ('r','p')
  and not c.relrowsecurity
order by c.relname;

-- 3) List RLS-enabled tables with no policies. Some worker-only tables intentionally
-- have no client policy; review the list rather than blindly adding permissive policies.
select n.nspname as schema_name, c.relname as table_name
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind in ('r','p')
  and c.relrowsecurity
  and not exists (select 1 from pg_policy p where p.polrelid = c.oid)
order by c.relname;

-- 4) SECURITY DEFINER functions must pin search_path explicitly.
select n.nspname as schema_name, p.proname as function_name,
       pg_get_function_identity_arguments(p.oid) as arguments
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.prosecdef
  and not exists (
    select 1 from unnest(coalesce(p.proconfig, array[]::text[])) setting
    where setting like 'search_path=%'
  )
order by p.proname;

-- 5) Confirm client roles cannot directly mutate protected financial, audit, rating,
-- notification-attempt or advertising-attempt records. All returned rows are failures.
with protected_tables(table_name) as (values
  ('financial_transactions'),
  ('financial_order_postings'),
  ('financial_account_entries'),
  ('order_payment_transactions'),
  ('company_expense_ledger'),
  ('audit_logs'),
  ('driver_ratings'),
  ('restaurant_ratings'),
  ('delivery_experience_ratings'),
  ('advertising_push_attempts'),
  ('notification_delivery_attempts')
), roles(role_name) as (values ('anon'), ('authenticated'))
select r.role_name, t.table_name, privilege.privilege
from protected_tables t
cross join roles r
cross join lateral (values ('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE')) privilege(privilege)
where has_table_privilege(r.role_name, format('public.%I',t.table_name), privilege.privilege)
order by t.table_name, r.role_name, privilege.privilege;

-- 6) Confirm append-only row guards exist for ledgers, ratings, and Push attempt logs.
with expected(table_name, trigger_name) as (values
  ('financial_transactions','financial_transactions_append_only_rows'),
  ('financial_order_postings','financial_order_postings_immutable'),
  ('financial_account_entries','financial_account_entries_immutable'),
  ('order_payment_transactions','order_payment_transactions_immutable'),
  ('company_expense_ledger','company_expense_ledger_immutable'),
  ('support_ticket_events','support_ticket_events_immutable'),
  ('driver_ratings','driver_ratings_append_only_rows'),
  ('restaurant_ratings','restaurant_ratings_append_only_rows'),
  ('delivery_experience_ratings','delivery_experience_ratings_append_only_rows'),
  ('advertising_push_attempts','advertising_push_attempts_append_only_rows')
)
select e.table_name, e.trigger_name
from expected e
left join pg_class c on c.oid = to_regclass(format('public.%I',e.table_name))
left join pg_trigger t on t.tgrelid = c.oid and t.tgname = e.trigger_name and not t.tgisinternal
where c.oid is null or t.oid is null or t.tgenabled = 'D'
order by e.table_name;

-- 7) Confirm truncate guards exist for append-only histories. Returned rows are failures.
with expected(table_name, trigger_name) as (values
  ('audit_logs','trg_audit_logs_append_only_truncate'),
  ('order_status_history','trg_order_status_history_append_only_truncate'),
  ('driver_status_history','trg_driver_status_history_append_only_truncate'),
  ('order_note_history','trg_order_note_history_append_only_truncate'),
  ('delivery_operations_events','trg_delivery_operations_events_append_only_truncate'),
  ('direct_delivery_events','trg_direct_delivery_events_append_only_truncate'),
  ('phone_order_events','trg_phone_order_events_append_only_truncate'),
  ('whatsapp_order_events','trg_whatsapp_order_events_append_only_truncate'),
  ('system_setting_audit','trg_system_setting_audit_append_only_truncate'),
  ('platform_revenue_settings_audit','trg_platform_revenue_settings_audit_append_only_truncate'),
  ('restaurant_commission_audit','trg_restaurant_commission_audit_append_only_truncate'),
  ('qr_scan_events','trg_qr_scan_events_append_only_truncate'),
  ('financial_transactions','financial_transactions_append_only_truncate'),
  ('financial_order_postings','financial_order_postings_append_only_truncate'),
  ('financial_account_entries','financial_account_entries_append_only_truncate'),
  ('order_payment_transactions','order_payment_transactions_append_only_truncate'),
  ('company_expense_ledger','company_expense_ledger_append_only_truncate'),
  ('support_ticket_events','support_ticket_events_append_only_truncate'),
  ('driver_ratings','driver_ratings_append_only_truncate'),
  ('restaurant_ratings','restaurant_ratings_append_only_truncate'),
  ('delivery_experience_ratings','delivery_experience_ratings_append_only_truncate'),
  ('advertising_push_attempts','advertising_push_attempts_append_only_truncate'),
  ('notification_delivery_attempts','notification_delivery_attempts_append_only_truncate')
)
select e.table_name, e.trigger_name
from expected e
left join pg_class c on c.oid = to_regclass(format('public.%I',e.table_name))
left join pg_trigger t on t.tgrelid = c.oid and t.tgname = e.trigger_name and not t.tgisinternal
where c.oid is null or t.oid is null or t.tgenabled = 'D'
order by e.table_name;

-- 8) Review who can execute SECURITY DEFINER functions. This is an inventory, not
-- an automatic failure: each callable function must validate auth/role or be safe by design.
select p.proname as function_name,
       pg_get_function_identity_arguments(p.oid) as arguments,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon_can_execute,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_can_execute
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prosecdef
  and (has_function_privilege('anon', p.oid, 'EXECUTE')
    or has_function_privilege('authenticated', p.oid, 'EXECUTE'))
order by p.proname;
