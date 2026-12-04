-- Session 28 diagnostics. Run as an authorized admin/owner/accountant in Supabase SQL editor.

-- 1) Inspect dashboard function signature and definition.
select p.oid::regprocedure as function_signature,
       pg_get_function_result(p.oid) as result_shape,
       p.prosecdef as security_definer,
       p.proconfig as function_settings
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname = 'admin_get_dashboard_summary';

-- 2) Execute the dashboard RPC with an authorized JWT/session.
select * from public.admin_get_dashboard_summary();

-- 3) Independently compare the current financial balances with the dashboard data.
select e.account_code,
       coalesce(e.driver_id::text, e.restaurant_id::text) as entity_id,
       sum(e.balance_delta_syp)::bigint as balance_syp,
       greatest(sum(e.balance_delta_syp), 0)::bigint as positive_balance_syp
from public.financial_account_entries e
where e.account_code in (
  'restaurant_payable',
  'driver_earnings_due',
  'driver_cash_due',
  'restaurant_commission_due'
)
group by e.account_code, coalesce(e.driver_id::text, e.restaurant_id::text)
order by e.account_code, entity_id;

-- 4) Inspect the today's service grouping using Damascus local time.
with bounds as (
  select (timezone('Asia/Damascus', now())::date::timestamp at time zone 'Asia/Damascus') as day_start,
         ((timezone('Asia/Damascus', now())::date + 1)::timestamp at time zone 'Asia/Damascus') as day_end
)
select coalesce(o.order_channel,'platform') as order_channel,
       coalesce(o.fulfillment_type,'delivery') as fulfillment_type,
       count(*)::bigint as orders_count
from public.orders o cross join bounds b
where o.created_at >= b.day_start and o.created_at < b.day_end
group by 1,2
order by 1,2;

-- 5) Confirm the function is not executable by anonymous/public roles.
select has_function_privilege('anon', 'public.admin_get_dashboard_summary()', 'execute') as anon_can_execute,
       has_function_privilege('authenticated', 'public.admin_get_dashboard_summary()', 'execute') as authenticated_can_execute;
