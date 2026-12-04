-- Session 26 read-only diagnostics. Run after applying migrations and preparing test data.

-- 1) Counts: posted delivered orders versus delivered orders still awaiting posting.
select
  (select count(*) from public.financial_order_postings) as posted_orders,
  (select count(*) from public.orders o where o.status='delivered'
    and not exists (select 1 from public.financial_order_postings fp where fp.order_id=o.id)) as delivered_orders_not_posted;

-- 2) Platform restaurant commission posted to the financial ledger.
select coalesce(sum(balance_delta_syp),0) as posted_company_commission_syp
from public.financial_account_entries
where account_code='platform_commission_earned';

-- 3) Driver balances: positive cash due means cash held by the driver and owed to the company;
-- positive earnings due means the company owes the driver.
select d.id as driver_id,p.full_name,
  coalesce(sum(e.balance_delta_syp) filter(where e.account_code='driver_cash_due'),0) as cash_due_to_company_syp,
  coalesce(sum(e.balance_delta_syp) filter(where e.account_code='driver_earnings_due'),0) as earnings_due_to_driver_syp,
  max(e.created_at) as last_financial_entry_at
from public.drivers d
join public.profiles p on p.id=d.user_id
left join public.financial_account_entries e on e.driver_id=d.id
group by d.id,p.full_name
order by p.full_name;

-- 4) Restaurant balances remain separate: company payable versus commission due from restaurant.
select r.id as restaurant_id,r.name,
  coalesce(sum(e.balance_delta_syp) filter(where e.account_code='restaurant_payable'),0) as payable_to_restaurant_syp,
  coalesce(sum(e.balance_delta_syp) filter(where e.account_code='restaurant_commission_due'),0) as commission_due_from_restaurant_syp,
  (coalesce(sum(e.balance_delta_syp) filter(where e.account_code='restaurant_payable'),0)
    - coalesce(sum(e.balance_delta_syp) filter(where e.account_code='restaurant_commission_due'),0)) as net_balance_syp,
  max(e.created_at) as last_financial_entry_at
from public.restaurants r
left join public.financial_account_entries e on e.restaurant_id=r.id
group by r.id,r.name
order by r.name;

-- 5) Check order posting balances according to the fulfillment type.
select order_id,fulfillment_type,gross_sales_syp,restaurant_commission_syp,
  restaurant_net_payable_syp,restaurant_commission_due_syp
from public.financial_order_postings
where restaurant_id is not null and (
  (fulfillment_type='delivery' and (restaurant_net_payable_syp <> greatest(gross_sales_syp-restaurant_commission_syp,0)
    or restaurant_commission_due_syp <> 0))
  or (fulfillment_type='pickup' and (restaurant_net_payable_syp <> 0
    or restaurant_commission_due_syp <> restaurant_commission_syp))
);

-- 6) Confirm restaurant commission remittances were recorded against the commission-due account.
select restaurant_id,coalesce(sum(balance_delta_syp),0) as commission_due_remaining_syp
from public.financial_account_entries
where account_code='restaurant_commission_due'
group by restaurant_id
order by restaurant_id;

-- 7) Event groups with an unexpected number of entries for driver-to-restaurant transfers.
select event_id,count(*) as entry_count,
  array_agg(distinct entry_type) as entry_types,
  array_agg(distinct account_code) as account_codes
from public.financial_account_entries
group by event_id
having bool_or(entry_type='driver_paid_restaurant')
  and count(*) <> 2;
