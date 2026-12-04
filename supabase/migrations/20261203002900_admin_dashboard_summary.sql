-- Session 28: secure main administration dashboard summary.
-- All financial values are whole Syrian pounds (SYP). Daily windows use Syria local time.

create index if not exists orders_dashboard_created_at_idx
  on public.orders(created_at desc);
create index if not exists orders_dashboard_delivered_at_idx
  on public.orders(delivered_at desc) where status = 'delivered';
create index if not exists orders_dashboard_prep_delay_idx
  on public.orders(status, placed_at) where status in ('placed','confirmed','preparing');
create index if not exists drivers_dashboard_availability_idx
  on public.drivers(approval_status, employment_status, availability_status);
create index if not exists financial_account_entries_account_code_idx
  on public.financial_account_entries(account_code) include (balance_delta_syp);

create or replace function public.admin_get_dashboard_summary()
returns table(
  report_date date,
  timezone_name text,
  today_orders bigint,
  active_orders bigint,
  delayed_orders bigint,
  cancelled_orders bigint,
  available_drivers bigint,
  busy_drivers bigint,
  active_restaurants bigint,
  delivery_fees_today_syp bigint,
  restaurant_commissions_today_syp bigint,
  company_revenue_today_syp bigint,
  restaurant_payables_syp bigint,
  driver_earnings_due_syp bigint,
  driver_cash_held_syp bigint,
  restaurant_commissions_due_syp bigint,
  service_breakdown jsonb,
  generated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today_start timestamptz;
  v_tomorrow_start timestamptz;
  v_report_date date;
begin
  if not (
    public.has_role('owner')
    or public.has_role('admin')
    or public.has_role('accountant')
  ) then
    raise exception 'غير مصرح بعرض لوحة الإدارة الرئيسية' using errcode = '42501';
  end if;

  v_report_date := timezone('Asia/Damascus', now())::date;
  v_today_start := v_report_date::timestamp at time zone 'Asia/Damascus';
  v_tomorrow_start := (v_report_date + 1)::timestamp at time zone 'Asia/Damascus';

  return query
  select
    v_report_date,
    'Asia/Damascus'::text,

    -- Orders created today, regardless of their current status.
    (select count(*)::bigint
       from public.orders o
      where o.created_at >= v_today_start and o.created_at < v_tomorrow_start),

    -- Orders that have not reached a terminal state.
    (select count(*)::bigint
       from public.orders o
      where o.status in ('placed','confirmed','preparing','ready','assigned','picked_up','on_the_way')),

    -- Preparation delay: the restaurant's configured preparation estimate plus a
    -- 10-minute grace period. Orders without a restaurant (for example, direct delivery)
    -- use a 20-minute fallback estimate plus the same grace period. No road-arrival SLA exists.
    (select count(*)::bigint
       from public.orders o
       left join public.restaurants r on r.id = o.restaurant_id
      where o.status in ('placed','confirmed','preparing')
        and o.placed_at + make_interval(mins => coalesce(r.estimated_prep_minutes, 20) + 10) < now()),

    -- Cancelled today by cancellation timestamp (fallback to updated_at for legacy rows).
    (select count(*)::bigint
       from public.orders o
      where o.status = 'cancelled'
        and coalesce(o.cancelled_at, o.updated_at) >= v_today_start
        and coalesce(o.cancelled_at, o.updated_at) < v_tomorrow_start),

    (select count(*)::bigint
       from public.drivers d
      where d.approval_status = 'approved'
        and d.employment_status = 'active'
        and d.availability_status = 'available'),

    (select count(*)::bigint
       from public.drivers d
      where d.approval_status = 'approved'
        and d.employment_status = 'active'
        and d.availability_status = 'busy'),

    (select count(*)::bigint
       from public.restaurants r
      where r.status = 'active'),

    -- Recognized delivery fees from orders actually delivered today.
    (select coalesce(sum(o.delivery_fee_minor), 0)::bigint
       from public.orders o
      where o.status = 'delivered'
        and o.delivered_at >= v_today_start and o.delivered_at < v_tomorrow_start),

    (select coalesce(sum(o.restaurant_commission_minor), 0)::bigint
       from public.orders o
      where o.status = 'delivered'
        and o.delivered_at >= v_today_start and o.delivered_at < v_tomorrow_start),

    -- Company revenue = restaurant commission + delivery charge + service fee.
    -- Area surcharge is already included in delivery_fee_minor and is not added twice.
    (select coalesce(sum(o.restaurant_commission_minor + o.delivery_fee_minor + o.service_fee_minor), 0)::bigint
       from public.orders o
      where o.status = 'delivered'
        and o.delivered_at >= v_today_start and o.delivered_at < v_tomorrow_start),

    -- Clamp each entity balance before summing so one negative/credit account
    -- never offsets another restaurant's or driver's payable balance.
    (select coalesce(sum(greatest(account_balance.balance_syp, 0)), 0)::bigint
       from (
         select e.restaurant_id, sum(e.balance_delta_syp) as balance_syp
           from public.financial_account_entries e
          where e.account_code = 'restaurant_payable' and e.restaurant_id is not null
          group by e.restaurant_id
       ) account_balance),

    (select coalesce(sum(greatest(account_balance.balance_syp, 0)), 0)::bigint
       from (
         select e.driver_id, sum(e.balance_delta_syp) as balance_syp
           from public.financial_account_entries e
          where e.account_code = 'driver_earnings_due' and e.driver_id is not null
          group by e.driver_id
       ) account_balance),

    (select coalesce(sum(greatest(account_balance.balance_syp, 0)), 0)::bigint
       from (
         select e.driver_id, sum(e.balance_delta_syp) as balance_syp
           from public.financial_account_entries e
          where e.account_code = 'driver_cash_due' and e.driver_id is not null
          group by e.driver_id
       ) account_balance),

    (select coalesce(sum(greatest(account_balance.balance_syp, 0)), 0)::bigint
       from (
         select e.restaurant_id, sum(e.balance_delta_syp) as balance_syp
           from public.financial_account_entries e
          where e.account_code = 'restaurant_commission_due' and e.restaurant_id is not null
          group by e.restaurant_id
       ) account_balance),

    coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'order_channel', grouped.order_channel,
          'fulfillment_type', grouped.fulfillment_type,
          'orders_count', grouped.orders_count
        ) order by grouped.order_channel, grouped.fulfillment_type
      )
      from (
        select coalesce(o.order_channel, 'platform') as order_channel,
               coalesce(o.fulfillment_type, 'delivery') as fulfillment_type,
               count(*)::bigint as orders_count
          from public.orders o
         where o.created_at >= v_today_start and o.created_at < v_tomorrow_start
         group by coalesce(o.order_channel, 'platform'), coalesce(o.fulfillment_type, 'delivery')
      ) grouped
    ), '[]'::jsonb),

    now();
end;
$$;

revoke all on function public.admin_get_dashboard_summary() from public, anon;
grant execute on function public.admin_get_dashboard_summary() to authenticated;

comment on function public.admin_get_dashboard_summary() is
  'Session 28 management dashboard KPIs. Daily orders and realized revenue use Asia/Damascus local-day boundaries. Delayed means a preparation-stage order exceeding the restaurant estimate by 10 minutes; road ETA is not yet modeled.';
