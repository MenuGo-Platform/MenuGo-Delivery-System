-- Session 43: read-only integrity diagnostics for the complete order and finance lifecycle.
-- Safe for production reads, but run against staging first to validate expected volumes.
-- This file contains SELECT statements only; it does not mutate application data.

-- 1) Delivery orders in ready state should have a dispatch queue row. Pickup orders are excluded.
select
  'ready_delivery_without_dispatch_queue' as diagnostic,
  o.id as order_id,
  o.order_number,
  o.order_channel,
  o.fulfillment_type,
  o.created_at
from public.orders o
where o.status = 'ready'
  and coalesce(o.fulfillment_type, 'delivery') = 'delivery'
  and not exists (select 1 from public.delivery_dispatches d where d.order_id = o.id)
order by o.created_at desc;

-- 2) Dispatch queue states should match an active offer or an accepted/completed assignment.
select
  'dispatch_assignment_state_mismatch' as diagnostic,
  d.order_id,
  d.status as dispatch_status,
  d.assigned_driver_id,
  a.id as assignment_id,
  a.status as assignment_status,
  a.driver_id as assignment_driver_id
from public.delivery_dispatches d
left join lateral (
  select a0.*
  from public.delivery_assignments a0
  where a0.order_id = d.order_id
  order by a0.created_at desc, a0.id desc
  limit 1
) a on true
where (d.status = 'offered' and (a.status is distinct from 'offered' or a.driver_id is distinct from d.assigned_driver_id))
   or (d.status = 'assigned' and (a.status not in ('accepted','completed') or a.driver_id is distinct from d.assigned_driver_id));

-- 3) Orders and assignment status should be consistent across the driver lifecycle.
select
  'order_assignment_state_mismatch' as diagnostic,
  o.id as order_id,
  o.order_number,
  o.status as order_status,
  a.id as assignment_id,
  a.status as assignment_status,
  a.driver_id
from public.delivery_assignments a
join public.orders o on o.id = a.order_id
where (a.status = 'offered' and o.status <> 'ready')
   or (a.status = 'accepted' and o.status not in ('assigned','picked_up','on_the_way'))
   or (a.status = 'completed' and o.status <> 'delivered');

-- 4) A driver must not hold multiple simultaneously offered/accepted assignments.
select
  'driver_multiple_active_assignments' as diagnostic,
  a.driver_id,
  count(*) as active_assignment_count,
  array_agg(a.order_id order by a.created_at) as order_ids
from public.delivery_assignments a
where a.status in ('offered','accepted')
group by a.driver_id
having count(*) > 1;

-- 5) Direct orders must have their detail record and required purchase must be complete before pickup.
select
  'direct_delivery_detail_or_purchase_mismatch' as diagnostic,
  o.id as order_id,
  o.order_number,
  o.status as order_status,
  dd.purchase_required,
  dd.purchase_status
from public.orders o
left join public.direct_delivery_details dd on dd.order_id = o.id
where o.order_channel = 'direct'
  and (dd.order_id is null or (dd.purchase_required and o.status in ('picked_up','on_the_way','delivered') and dd.purchase_status <> 'purchased'));

-- 6) Driver-calls phone orders must not be picked up before purchase is recorded.
select
  'phone_order_picked_up_before_purchase' as diagnostic,
  o.id as order_id,
  o.order_number,
  o.status as order_status,
  pod.workflow_status,
  pod.approval_status
from public.orders o
join public.phone_order_details pod on pod.order_id = o.id
where pod.contact_mode = 'driver_calls'
  and o.status in ('picked_up','on_the_way','delivered')
  and pod.workflow_status <> 'purchased';

-- 7) Delivered but unposted orders are a normal finance work queue; review and post them.
select
  'delivered_order_waiting_financial_posting' as diagnostic,
  o.id as order_id,
  o.order_number,
  o.order_channel,
  o.fulfillment_type,
  o.total_minor,
  o.payment_method,
  o.delivered_at
from public.orders o
where o.status = 'delivered'
  and not exists (select 1 from public.financial_order_postings fp where fp.order_id = o.id)
order by o.delivered_at nulls first, o.order_number;

-- 8) A financial posting should only exist for a delivered order.
select
  'financial_posting_for_non_delivered_order' as diagnostic,
  fp.order_id,
  o.order_number,
  o.status as order_status,
  fp.order_total_syp,
  fp.created_at as posting_created_at
from public.financial_order_postings fp
join public.orders o on o.id = fp.order_id
where o.status <> 'delivered';

-- 9) Confirmed payment totals must not exceed order total after refunds; refunds must not exceed captures.
with payment_totals as (
  select
    t.order_id,
    coalesce(sum(t.amount_syp) filter (
      where t.status = 'confirmed' and t.transaction_type in ('cash_collection','electronic_capture')
    ), 0)::bigint as collected_syp,
    coalesce(sum(t.amount_syp) filter (
      where t.status = 'confirmed' and t.transaction_type = 'refund'
    ), 0)::bigint as refunded_syp
  from public.order_payment_transactions t
  group by t.order_id
)
select
  'payment_total_out_of_bounds' as diagnostic,
  o.id as order_id,
  o.order_number,
  coalesce(fp.order_total_syp, o.total_minor) as order_total_syp,
  coalesce(pt.collected_syp, 0) as collected_syp,
  coalesce(pt.refunded_syp, 0) as refunded_syp
from public.orders o
left join public.financial_order_postings fp on fp.order_id = o.id
left join payment_totals pt on pt.order_id = o.id
where coalesce(pt.refunded_syp, 0) > coalesce(pt.collected_syp, 0)
   or coalesce(pt.collected_syp, 0) - coalesce(pt.refunded_syp, 0) > coalesce(fp.order_total_syp, o.total_minor);

-- 10) Cash order payment_status should reflect confirmed cash transactions.
with payment_totals as (
  select
    t.order_id,
    coalesce(sum(t.amount_syp) filter (
      where t.status = 'confirmed' and t.transaction_type in ('cash_collection','electronic_capture')
    ), 0)::bigint as collected_syp,
    coalesce(sum(t.amount_syp) filter (
      where t.status = 'confirmed' and t.transaction_type = 'refund'
    ), 0)::bigint as refunded_syp
  from public.order_payment_transactions t
  group by t.order_id
), expected as (
  select
    o.id as order_id,
    o.order_number,
    o.payment_status,
    case
      when coalesce(pt.collected_syp, 0) > 0 and coalesce(pt.refunded_syp, 0) >= coalesce(pt.collected_syp, 0) then 'refunded'
      when greatest(coalesce(pt.collected_syp, 0) - coalesce(pt.refunded_syp, 0), 0) >= coalesce(fp.order_total_syp, o.total_minor) then 'paid'
      else 'unpaid'
    end as expected_payment_status
  from public.orders o
  left join public.financial_order_postings fp on fp.order_id = o.id
  left join payment_totals pt on pt.order_id = o.id
  where o.payment_method = 'cash' and o.payment_status <> 'failed'
)
select 'cash_payment_status_mismatch' as diagnostic, *
from expected
where payment_status is distinct from expected_payment_status;
