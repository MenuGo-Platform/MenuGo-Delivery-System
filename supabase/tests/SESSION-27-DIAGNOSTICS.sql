-- Session 27 read-only diagnostics. Run after applying migrations and preparing test data.

-- 1) Compare the Session 26 financial receipt ledger with the Session 27 transaction history.
select
  (select count(*) from public.financial_account_entries e
    where e.entry_type='order_cash_collected' and e.account_code='driver_cash_due') as financial_cash_receipts,
  (select count(*) from public.order_payment_transactions t
    where t.payment_method='cash' and t.transaction_type='cash_collection'
      and t.source_financial_entry_id is not null) as mirrored_payment_transactions,
  (select count(*) from public.financial_account_entries e
    left join public.order_payment_transactions t on t.source_financial_entry_id=e.id
    where e.entry_type='order_cash_collected' and e.account_code='driver_cash_due'
      and t.id is null) as receipts_missing_payment_mirror;

-- 2) Per-order customer payment status and remaining balance.
select o.order_number, fp.order_total_syp,
  coalesce(sum(t.amount_syp) filter (
    where t.status='confirmed' and t.transaction_type in ('cash_collection','electronic_capture')
  ),0)
  - coalesce(sum(t.amount_syp) filter (
    where t.status='confirmed' and t.transaction_type='refund'
  ),0) as net_paid_syp,
  greatest(fp.order_total_syp - (
    coalesce(sum(t.amount_syp) filter (
      where t.status='confirmed' and t.transaction_type in ('cash_collection','electronic_capture')
    ),0)
    - coalesce(sum(t.amount_syp) filter (
      where t.status='confirmed' and t.transaction_type='refund'
    ),0)
  ),0) as remaining_due_syp,
  o.payment_status
from public.financial_order_postings fp
join public.orders o on o.id=fp.order_id
left join public.order_payment_transactions t on t.order_id=fp.order_id
group by o.id, o.order_number, fp.order_total_syp
order by o.order_number desc;

-- 3) Identify any customer over-collection (this query should return no rows).
select fp.order_id, o.order_number, fp.order_total_syp,
  coalesce(sum(t.amount_syp) filter (
    where t.status='confirmed' and t.transaction_type in ('cash_collection','electronic_capture')
  ),0)
  - coalesce(sum(t.amount_syp) filter (
    where t.status='confirmed' and t.transaction_type='refund'
  ),0) as net_paid_syp
from public.financial_order_postings fp
join public.orders o on o.id=fp.order_id
join public.order_payment_transactions t on t.order_id=fp.order_id
group by fp.order_id, o.order_number, fp.order_total_syp
having coalesce(sum(t.amount_syp) filter (
    where t.status='confirmed' and t.transaction_type in ('cash_collection','electronic_capture')
  ),0)
  - coalesce(sum(t.amount_syp) filter (
    where t.status='confirmed' and t.transaction_type='refund'
  ),0) > fp.order_total_syp;

-- 4) Provider registry state. No provider should be enabled before real verification.
select provider_code, display_name, operating_country, settlement_currency,
  integration_status, is_enabled
from public.payment_provider_registry
order by provider_code;

-- 5) Ensure no electronic transaction exists without a provider (the table constraint should prevent this).
select id, order_id, provider_code, provider_transaction_id
from public.order_payment_transactions
where payment_method='electronic' and provider_code is null;

-- 6) Payment status on orders should match confirmed net receipts (no rows expected).
with balances as (
  select fp.order_id, fp.order_total_syp,
    coalesce(sum(t.amount_syp) filter (
      where t.status='confirmed' and t.transaction_type in ('cash_collection','electronic_capture')
    ),0)
    - coalesce(sum(t.amount_syp) filter (
      where t.status='confirmed' and t.transaction_type='refund'
    ),0) as net_paid_syp
  from public.financial_order_postings fp
  left join public.order_payment_transactions t on t.order_id=fp.order_id
  group by fp.order_id, fp.order_total_syp
)
select o.id as order_id, o.order_number, o.payment_status,
  case
    when exists (select 1 from public.order_payment_transactions t where t.order_id=b.order_id and t.status='confirmed' and t.transaction_type='refund') and b.net_paid_syp <= 0 then 'refunded'
    when b.net_paid_syp >= b.order_total_syp then 'paid'
    else 'unpaid'
  end as expected_payment_status
from balances b
join public.orders o on o.id=b.order_id
where o.payment_status is distinct from case
  when exists (select 1 from public.order_payment_transactions t where t.order_id=b.order_id and t.status='confirmed' and t.transaction_type='refund') and b.net_paid_syp <= 0 then 'refunded'
  when b.net_paid_syp >= b.order_total_syp then 'paid'
  else 'unpaid'
end;
