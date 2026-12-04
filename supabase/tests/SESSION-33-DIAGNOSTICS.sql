-- Session 33 read-only diagnostics. Run using an authorized SQL editor after applying migration 034.

-- 1) Expense ledger and indexes.
select to_regclass('public.company_expense_ledger') as expense_ledger_table;
select indexname, indexdef
from pg_indexes
where schemaname='public'
  and tablename in ('company_expense_ledger','orders','delivery_assignments')
  and indexname in (
    'company_expense_ledger_date_idx','company_expense_ledger_original_idx','company_expense_ledger_category_idx',
    'orders_management_delivered_at_idx','orders_management_cancelled_at_idx','orders_management_ready_at_idx',
    'delivery_assignments_completed_at_idx'
  )
order by tablename,indexname;

-- 2) Required report and expense RPC signatures.
select p.proname, pg_get_function_identity_arguments(p.oid) as arguments,
       pg_get_function_result(p.oid) as result
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public'
  and p.proname in ('admin_get_management_reports','admin_record_company_expense','admin_adjust_company_expense')
order by p.proname;

-- 3) All expense rows must be whole SYP values and event shapes must be valid.
select count(*) filter(where currency_code <> 'SYP') as non_syp_rows,
       count(*) filter(where amount_syp = 0 or amount_syp::numeric <> trunc(amount_syp::numeric)) as invalid_amount_rows,
       count(*) filter(where event_type='expense' and (amount_syp <= 0 or original_expense_id is not null or correction_reason is not null)) as malformed_expenses,
       count(*) filter(where event_type='adjustment' and (original_expense_id is null or correction_reason is null)) as malformed_adjustments
from public.company_expense_ledger;

-- 4) Expense balances cannot become negative.
select base.id, base.description, sum(all_rows.amount_syp)::bigint as net_expense_syp
from public.company_expense_ledger base
join public.company_expense_ledger all_rows
  on all_rows.id=base.id or all_rows.original_expense_id=base.id
where base.event_type='expense'
group by base.id,base.description
having sum(all_rows.amount_syp) < 0;

-- 5) Direct DML should not be granted to authenticated/anon.
select grantee, privilege_type
from information_schema.role_table_grants
where table_schema='public' and table_name='company_expense_ledger'
  and grantee in ('anon','authenticated')
order by grantee,privilege_type;

-- 6) All report outputs are generated in Asia/Damascus and SYP; call this only after signing in
-- as owner/admin/accountant from the application or authenticated RPC context.
-- select public.admin_get_management_reports(current_date-29,current_date) -> 'currency_code';
-- select public.admin_get_management_reports(current_date-29,current_date) -> 'timezone_name';
