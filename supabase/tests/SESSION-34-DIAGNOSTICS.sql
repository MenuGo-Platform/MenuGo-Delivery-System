-- Session 34 read-only security diagnostics. Run as a database administrator on staging.
-- These queries inspect database configuration; they do not alter data.

-- 1) RLS enabled/forced status for every public table.
select
  n.nspname as schema_name,
  c.relname as table_name,
  c.relrowsecurity as rls_enabled,
  c.relforcerowsecurity as rls_forced
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind in ('r','p')
order by c.relname;

-- 2) Policies including roles, command, USING and WITH CHECK expressions.
select
  schemaname,
  tablename,
  policyname,
  permissive,
  roles,
  cmd,
  qual as using_expression,
  with_check
from pg_policies
where schemaname = 'public'
order by tablename, policyname;

-- 3) Public/anon/authenticated direct DML and TRUNCATE privileges.
-- Any row should be reviewed; some mutable tables intentionally expose narrowly scoped DML.
select
  table_name,
  grantee,
  privilege_type
from information_schema.table_privileges
where table_schema = 'public'
  and grantee in ('PUBLIC','anon','authenticated')
  and privilege_type in ('INSERT','UPDATE','DELETE','TRUNCATE')
order by table_name, grantee, privilege_type;

-- 4) Security-definer functions without an explicit function-level search_path.
select
  n.nspname as schema_name,
  p.proname as function_name,
  pg_get_function_identity_arguments(p.oid) as arguments,
  p.proconfig
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.prosecdef
  and not exists (
    select 1
    from unnest(coalesce(p.proconfig, array[]::text[])) as setting
    where setting like 'search_path=%'
  )
order by p.proname;

-- 5) Security-definer functions executable by PUBLIC or anon.
-- Some public-facing read/verification RPCs may be intentional; inspect each result.
select
  n.nspname as schema_name,
  p.proname as function_name,
  pg_get_function_identity_arguments(p.oid) as arguments,
  case when acl.grantee = 0 then 'PUBLIC' else pg_get_userbyid(acl.grantee) end as grantee,
  acl.privilege_type
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) as acl
where n.nspname = 'public'
  and p.prosecdef
  and acl.privilege_type = 'EXECUTE'
  and (acl.grantee = 0 or acl.grantee = to_regrole('anon')::oid)
order by p.proname, grantee;

-- 6) Append-only triggers installed by Session 34 or earlier.
select
  c.relname as table_name,
  t.tgname as trigger_name,
  pg_get_triggerdef(t.oid) as trigger_definition
from pg_trigger t
join pg_class c on c.oid = t.tgrelid
join pg_namespace n on n.oid = c.relnamespace
where not t.tgisinternal
  and n.nspname = 'public'
  and (
    t.tgname like '%append_only%'
    or t.tgname in ('support_ticket_events_immutable','financial_order_postings_immutable',
      'financial_account_entries_immutable','order_payment_transactions_immutable',
      'company_expense_ledger_immutable')
  )
order by c.relname, t.tgname;

-- 7) Storage buckets. Verify that driver identity documents remain private.
select id, name, public, file_size_limit, allowed_mime_types
from storage.buckets
order by name;

-- 8) Storage object policies.
select schemaname, tablename, policyname, roles, cmd, qual, with_check
from pg_policies
where schemaname = 'storage'
order by tablename, policyname;

-- 9) Current role definitions and profile activation state (never export this result publicly).
select r.code, count(*) as assigned_users,
       count(*) filter (where p.is_active) as active_profiles,
       count(*) filter (where not p.is_active) as inactive_profiles
from public.roles r
left join public.user_roles ur on ur.role_id = r.id
left join public.profiles p on p.id = ur.user_id
group by r.code
order by r.code;
