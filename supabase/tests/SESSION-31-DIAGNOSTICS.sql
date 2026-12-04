-- Session 31 diagnostics. Run as project owner after applying migration 032.

-- Address archive schema and current active/default counts.
select column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema='public' and table_name='customer_addresses'
  and column_name in ('is_active','archived_at','archived_by')
order by column_name;

select customer_id,
       count(*) filter (where is_active) as active_addresses,
       count(*) filter (where not is_active) as archived_addresses,
       count(*) filter (where is_active and is_default) as active_defaults
from public.customer_addresses
group by customer_id
having count(*) filter (where is_active and is_default) > 1
    or count(*) filter (where is_active) > 0;

-- Customer directory summary; no contact details are included in this diagnostic query.
select count(*) as customer_accounts,
       count(*) filter (where p.is_active) as active_accounts,
       count(*) filter (where not p.is_active) as inactive_accounts
from public.customers c
join public.profiles p on p.id=c.id;

-- Recent customer-management audit actions.
select id, actor_user_id, action, entity_table, entity_id, created_at, after_data
from public.audit_logs
where action in ('customer_profile_updated','customer_address_updated','customer_address_archived')
order by created_at desc
limit 100;

-- Verify the management/history RPCs and the account-order guard trigger exist.
select n.nspname as schema_name, p.proname as function_name,
       pg_get_function_identity_arguments(p.oid) as arguments
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public'
  and p.proname in (
    'admin_list_customers','admin_get_customer_details','admin_update_customer_profile',
    'admin_update_customer_address','admin_archive_customer_address',
    'get_customer_order_history','guard_customer_order_insert'
  )
order by p.proname;

select tgname, tgenabled
from pg_trigger
where tgrelid='public.orders'::regclass and not tgisinternal
  and tgname='trg_guard_customer_order_insert';

-- Inspect the tightened profile/customer/address policies.
select schemaname, tablename, policyname, roles, cmd, qual, with_check
from pg_policies
where schemaname='public'
  and tablename in ('profiles','customers','customer_addresses')
order by tablename, policyname;

-- Verify the database prevents hard deletion of address rows for authenticated users.
select grantee, privilege_type
from information_schema.role_table_grants
where table_schema='public' and table_name='customer_addresses'
  and grantee='authenticated'
order by privilege_type;
