-- Session 33: management, operational and financial reporting in whole Syrian pounds (SYP).
-- Adds an append-only company expense ledger and a single permission-checked reporting RPC.

create table if not exists public.company_expense_ledger (
  id uuid primary key default gen_random_uuid(),
  event_type text not null check (event_type in ('expense','adjustment')),
  expense_date date not null,
  category text not null check (category in (
    'salaries','rent','fuel','vehicle_maintenance','communications','utilities','marketing','supplies','bank_fees','other'
  )),
  amount_syp bigint not null check (amount_syp <> 0 and amount_syp between -9007199254740991 and 9007199254740991),
  description text not null check (length(trim(description)) between 3 and 1000),
  reference text check (reference is null or length(reference) <= 200),
  original_expense_id uuid references public.company_expense_ledger(id) on delete restrict,
  correction_reason text check (correction_reason is null or length(trim(correction_reason)) between 3 and 1000),
  currency_code char(3) not null default 'SYP' check (currency_code = 'SYP'),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint company_expense_event_shape check (
    (event_type = 'expense' and amount_syp > 0 and original_expense_id is null and correction_reason is null)
    or
    (event_type = 'adjustment' and original_expense_id is not null and correction_reason is not null)
  )
);
create index if not exists company_expense_ledger_date_idx
  on public.company_expense_ledger(expense_date desc, created_at desc);
create index if not exists company_expense_ledger_original_idx
  on public.company_expense_ledger(original_expense_id) where original_expense_id is not null;
create index if not exists company_expense_ledger_category_idx
  on public.company_expense_ledger(category, expense_date desc);

create index if not exists orders_management_delivered_at_idx
  on public.orders(delivered_at desc) where status='delivered';
create index if not exists orders_management_cancelled_at_idx
  on public.orders(cancelled_at desc) where status='cancelled';
create index if not exists orders_management_ready_at_idx
  on public.orders(ready_at desc) where ready_at is not null;
create index if not exists delivery_assignments_completed_at_idx
  on public.delivery_assignments(completed_at desc) where completed_at is not null;

alter table public.company_expense_ledger enable row level security;
revoke all on public.company_expense_ledger from public, anon, authenticated;

create or replace function public.prevent_company_expense_history_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'سجل مصروفات الشركة تاريخي ولا يُعدّل أو يُحذف؛ استخدم قيد تصحيح موثقاً' using errcode = '55000';
end;
$$;
drop trigger if exists company_expense_ledger_immutable on public.company_expense_ledger;
create trigger company_expense_ledger_immutable
before update or delete on public.company_expense_ledger
for each row execute function public.prevent_company_expense_history_mutation();

create or replace function public.admin_record_company_expense(
  p_expense_date date,
  p_category text,
  p_amount_syp bigint,
  p_description text,
  p_reference text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_description text := nullif(trim(coalesce(p_description,'')), '');
  v_reference text := nullif(trim(coalesce(p_reference,'')), '');
begin
  if not (public.has_role('owner') or public.has_role('admin') or public.has_role('accountant')) then
    raise exception 'غير مصرح بتسجيل مصروفات الشركة' using errcode = '42501';
  end if;
  if p_expense_date is null or p_expense_date > timezone('Asia/Damascus', now())::date
    or p_category is null or p_category not in ('salaries','rent','fuel','vehicle_maintenance','communications','utilities','marketing','supplies','bank_fees','other')
    or p_amount_syp is null or p_amount_syp <= 0 or p_amount_syp > 9007199254740991
    or v_description is null or length(v_description) < 3 or length(v_description) > 1000
    or (v_reference is not null and length(v_reference) > 200) then
    raise exception 'بيانات المصروف غير صالحة؛ تحقق من التاريخ والتصنيف والمبلغ والوصف' using errcode = '22023';
  end if;
  insert into public.company_expense_ledger(
    event_type, expense_date, category, amount_syp, description, reference, created_by
  ) values (
    'expense', p_expense_date, p_category, p_amount_syp, v_description, v_reference, auth.uid()
  ) returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.admin_record_company_expense(date,text,bigint,text,text) from public, anon;
grant execute on function public.admin_record_company_expense(date,text,bigint,text,text) to authenticated;

create or replace function public.admin_adjust_company_expense(
  p_expense_id uuid,
  p_amount_delta_syp bigint,
  p_correction_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expense public.company_expense_ledger%rowtype;
  v_current_net bigint;
  v_reason text := nullif(trim(coalesce(p_correction_reason,'')), '');
  v_id uuid;
begin
  if not (public.has_role('owner') or public.has_role('admin') or public.has_role('accountant')) then
    raise exception 'غير مصرح بتصحيح مصروفات الشركة' using errcode = '42501';
  end if;
  if p_expense_id is null or p_amount_delta_syp is null or p_amount_delta_syp = 0
    or p_amount_delta_syp < -9007199254740991 or p_amount_delta_syp > 9007199254740991
    or v_reason is null or length(v_reason) < 3 or length(v_reason) > 1000 then
    raise exception 'بيانات قيد التصحيح غير صالحة' using errcode = '22023';
  end if;
  select * into v_expense from public.company_expense_ledger
   where id = p_expense_id and event_type = 'expense' for update;
  if not found then raise exception 'المصروف الأصلي غير موجود' using errcode = 'P0002'; end if;
  select coalesce(sum(e.amount_syp),0)::bigint into v_current_net
    from public.company_expense_ledger e
   where e.id = p_expense_id or e.original_expense_id = p_expense_id;
  if v_current_net + p_amount_delta_syp < 0 then
    raise exception 'لا يمكن أن يتجاوز التصحيح صافي المصروف الأصلي' using errcode = '22023';
  end if;
  insert into public.company_expense_ledger(
    event_type, expense_date, category, amount_syp, description, reference,
    original_expense_id, correction_reason, created_by
  ) values (
    'adjustment', v_expense.expense_date, v_expense.category, p_amount_delta_syp,
    v_expense.description, v_expense.reference, v_expense.id, v_reason, auth.uid()
  ) returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.admin_adjust_company_expense(uuid,bigint,text) from public, anon;
grant execute on function public.admin_adjust_company_expense(uuid,bigint,text) to authenticated;

create or replace function public.admin_get_management_reports(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_start timestamptz;
  v_end timestamptz;
  v_summary jsonb;
  v_daily jsonb;
  v_weekly jsonb;
  v_monthly jsonb;
  v_restaurants jsonb;
  v_drivers jsonb;
  v_services jsonb;
  v_revenue jsonb;
  v_cancelled jsonb;
  v_settlements jsonb;
  v_driver_performance jsonb;
  v_prep_times jsonb;
  v_expenses jsonb;
  v_expense_categories jsonb;
begin
  if not (public.has_role('owner') or public.has_role('admin') or public.has_role('accountant')) then
    raise exception 'غير مصرح بعرض التقارير الإدارية والمالية' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or (p_to - p_from) > 730 then
    raise exception 'فترة التقرير غير صالحة؛ الحد الأقصى 731 يوماً' using errcode = '22023';
  end if;
  v_start := p_from::timestamp at time zone 'Asia/Damascus';
  v_end := (p_to + 1)::timestamp at time zone 'Asia/Damascus';

  select jsonb_build_object(
    'orders_created', (select count(*)::bigint from public.orders o where o.created_at >= v_start and o.created_at < v_end),
    'orders_delivered', (select count(*)::bigint from public.orders o where o.status='delivered' and o.delivered_at >= v_start and o.delivered_at < v_end),
    'orders_cancelled', (select count(*)::bigint from public.orders o where o.status='cancelled' and coalesce(o.cancelled_at,o.updated_at) >= v_start and coalesce(o.cancelled_at,o.updated_at) < v_end),
    'delivery_fees_syp', (select coalesce(sum(greatest(o.delivery_fee_minor-coalesce(o.area_fee_minor,0),0)),0)::bigint from public.orders o where o.status='delivered' and coalesce(o.fulfillment_type,'delivery')='delivery' and o.delivered_at >= v_start and o.delivered_at < v_end),
    'area_fees_syp', (select coalesce(sum(coalesce(o.area_fee_minor,0)),0)::bigint from public.orders o where o.status='delivered' and coalesce(o.fulfillment_type,'delivery')='delivery' and o.delivered_at >= v_start and o.delivered_at < v_end),
    'restaurant_commissions_syp', (select coalesce(sum(o.restaurant_commission_minor),0)::bigint from public.orders o where o.status='delivered' and o.delivered_at >= v_start and o.delivered_at < v_end),
    'service_fees_syp', (select coalesce(sum(o.service_fee_minor),0)::bigint from public.orders o where o.status='delivered' and o.delivered_at >= v_start and o.delivered_at < v_end),
    'company_revenue_syp', (select coalesce(sum(o.restaurant_commission_minor + o.delivery_fee_minor + o.service_fee_minor),0)::bigint from public.orders o where o.status='delivered' and o.delivered_at >= v_start and o.delivered_at < v_end),
    'expenses_syp', (select coalesce(sum(e.amount_syp),0)::bigint from public.company_expense_ledger e where e.expense_date between p_from and p_to),
    'net_after_expenses_syp',
      (select coalesce(sum(o.restaurant_commission_minor + o.delivery_fee_minor + o.service_fee_minor),0)::bigint from public.orders o where o.status='delivered' and o.delivered_at >= v_start and o.delivered_at < v_end)
      - (select coalesce(sum(e.amount_syp),0)::bigint from public.company_expense_ledger e where e.expense_date between p_from and p_to)
  ) into v_summary;

  select coalesce(jsonb_agg(jsonb_build_object(
    'report_date', d.day::date,
    'orders_created', (select count(*)::bigint from public.orders o where o.created_at >= (d.day::date)::timestamp at time zone 'Asia/Damascus' and o.created_at < ((d.day::date)+1)::timestamp at time zone 'Asia/Damascus'),
    'orders_delivered', (select count(*)::bigint from public.orders o where o.status='delivered' and o.delivered_at >= (d.day::date)::timestamp at time zone 'Asia/Damascus' and o.delivered_at < ((d.day::date)+1)::timestamp at time zone 'Asia/Damascus'),
    'orders_cancelled', (select count(*)::bigint from public.orders o where o.status='cancelled' and coalesce(o.cancelled_at,o.updated_at) >= (d.day::date)::timestamp at time zone 'Asia/Damascus' and coalesce(o.cancelled_at,o.updated_at) < ((d.day::date)+1)::timestamp at time zone 'Asia/Damascus'),
    'company_revenue_syp', (select coalesce(sum(o.restaurant_commission_minor+o.delivery_fee_minor+o.service_fee_minor),0)::bigint from public.orders o where o.status='delivered' and o.delivered_at >= (d.day::date)::timestamp at time zone 'Asia/Damascus' and o.delivered_at < ((d.day::date)+1)::timestamp at time zone 'Asia/Damascus'),
    'expenses_syp', (select coalesce(sum(e.amount_syp),0)::bigint from public.company_expense_ledger e where e.expense_date=d.day::date)
  ) order by d.day), '[]'::jsonb) into v_daily
  from generate_series(p_from::timestamp,p_to::timestamp,interval '1 day') d(day);

  select coalesce(jsonb_agg(jsonb_build_object(
    'week_start', w.week_start,
    'week_end', least(w.week_start+6,p_to),
    'orders_created', (select count(*)::bigint from public.orders o where o.created_at >= greatest(w.week_start,p_from)::timestamp at time zone 'Asia/Damascus' and o.created_at < (least(w.week_start+6,p_to)+1)::timestamp at time zone 'Asia/Damascus'),
    'orders_delivered', (select count(*)::bigint from public.orders o where o.status='delivered' and o.delivered_at >= greatest(w.week_start,p_from)::timestamp at time zone 'Asia/Damascus' and o.delivered_at < (least(w.week_start+6,p_to)+1)::timestamp at time zone 'Asia/Damascus'),
    'orders_cancelled', (select count(*)::bigint from public.orders o where o.status='cancelled' and coalesce(o.cancelled_at,o.updated_at) >= greatest(w.week_start,p_from)::timestamp at time zone 'Asia/Damascus' and coalesce(o.cancelled_at,o.updated_at) < (least(w.week_start+6,p_to)+1)::timestamp at time zone 'Asia/Damascus'),
    'company_revenue_syp', (select coalesce(sum(o.restaurant_commission_minor+o.delivery_fee_minor+o.service_fee_minor),0)::bigint from public.orders o where o.status='delivered' and o.delivered_at >= greatest(w.week_start,p_from)::timestamp at time zone 'Asia/Damascus' and o.delivered_at < (least(w.week_start+6,p_to)+1)::timestamp at time zone 'Asia/Damascus'),
    'expenses_syp', (select coalesce(sum(e.amount_syp),0)::bigint from public.company_expense_ledger e where e.expense_date between greatest(w.week_start,p_from) and least(w.week_start+6,p_to))
  ) order by w.week_start), '[]'::jsonb) into v_weekly
  from (select distinct date_trunc('week',g.day)::date as week_start
        from generate_series(p_from::timestamp,p_to::timestamp,interval '1 day') g(day)) w;

  select coalesce(jsonb_agg(jsonb_build_object(
    'month_start', m.month_start,
    'month_end', least((m.month_start+interval '1 month - 1 day')::date,p_to),
    'orders_created', (select count(*)::bigint from public.orders o where o.created_at >= greatest(m.month_start,p_from)::timestamp at time zone 'Asia/Damascus' and o.created_at < (least((m.month_start+interval '1 month - 1 day')::date,p_to)+1)::timestamp at time zone 'Asia/Damascus'),
    'orders_delivered', (select count(*)::bigint from public.orders o where o.status='delivered' and o.delivered_at >= greatest(m.month_start,p_from)::timestamp at time zone 'Asia/Damascus' and o.delivered_at < (least((m.month_start+interval '1 month - 1 day')::date,p_to)+1)::timestamp at time zone 'Asia/Damascus'),
    'orders_cancelled', (select count(*)::bigint from public.orders o where o.status='cancelled' and coalesce(o.cancelled_at,o.updated_at) >= greatest(m.month_start,p_from)::timestamp at time zone 'Asia/Damascus' and coalesce(o.cancelled_at,o.updated_at) < (least((m.month_start+interval '1 month - 1 day')::date,p_to)+1)::timestamp at time zone 'Asia/Damascus'),
    'company_revenue_syp', (select coalesce(sum(o.restaurant_commission_minor+o.delivery_fee_minor+o.service_fee_minor),0)::bigint from public.orders o where o.status='delivered' and o.delivered_at >= greatest(m.month_start,p_from)::timestamp at time zone 'Asia/Damascus' and o.delivered_at < (least((m.month_start+interval '1 month - 1 day')::date,p_to)+1)::timestamp at time zone 'Asia/Damascus'),
    'expenses_syp', (select coalesce(sum(e.amount_syp),0)::bigint from public.company_expense_ledger e where e.expense_date between greatest(m.month_start,p_from) and least((m.month_start+interval '1 month - 1 day')::date,p_to))
  ) order by m.month_start), '[]'::jsonb) into v_monthly
  from (select distinct date_trunc('month',g.day)::date as month_start
        from generate_series(p_from::timestamp,p_to::timestamp,interval '1 day') g(day)) m;

  select coalesce(jsonb_agg(jsonb_build_object(
    'restaurant_id', q.restaurant_id, 'restaurant_name', q.restaurant_name, 'delivered_orders', q.delivered_orders, 'cancelled_orders', q.cancelled_orders,
    'gross_sales_syp', q.gross_sales_syp, 'restaurant_commission_syp', q.restaurant_commission_syp,
    'delivery_fees_syp', q.delivery_fees_syp, 'area_fees_syp', q.area_fees_syp,
    'service_fees_syp', q.service_fees_syp, 'company_revenue_syp', q.company_revenue_syp,
    'average_prep_minutes', q.average_prep_minutes, 'estimated_prep_minutes', q.estimated_prep_minutes
  ) order by q.delivered_orders desc,q.restaurant_name), '[]'::jsonb) into v_restaurants
  from (
    select r.id as restaurant_id, coalesce(r.name,'دليفري مباشر / دون مطعم') as restaurant_name,
      count(*) filter(where o.status='delivered' and o.delivered_at >= v_start and o.delivered_at < v_end)::bigint as delivered_orders,
      count(*) filter(where o.status='cancelled' and coalesce(o.cancelled_at,o.updated_at) >= v_start and coalesce(o.cancelled_at,o.updated_at) < v_end)::bigint as cancelled_orders,
      coalesce(sum(greatest(o.subtotal_minor-o.discount_minor,0)) filter(where o.status='delivered' and o.delivered_at >= v_start and o.delivered_at < v_end),0)::bigint as gross_sales_syp,
      coalesce(sum(o.restaurant_commission_minor) filter(where o.status='delivered' and o.delivered_at >= v_start and o.delivered_at < v_end),0)::bigint as restaurant_commission_syp,
      coalesce(sum(case when coalesce(o.fulfillment_type,'delivery')='delivery' then greatest(o.delivery_fee_minor-coalesce(o.area_fee_minor,0),0) else 0 end) filter(where o.status='delivered' and o.delivered_at >= v_start and o.delivered_at < v_end),0)::bigint as delivery_fees_syp,
      coalesce(sum(case when coalesce(o.fulfillment_type,'delivery')='delivery' then coalesce(o.area_fee_minor,0) else 0 end) filter(where o.status='delivered' and o.delivered_at >= v_start and o.delivered_at < v_end),0)::bigint as area_fees_syp,
      coalesce(sum(o.service_fee_minor) filter(where o.status='delivered' and o.delivered_at >= v_start and o.delivered_at < v_end),0)::bigint as service_fees_syp,
      coalesce(sum(o.restaurant_commission_minor+o.delivery_fee_minor+o.service_fee_minor) filter(where o.status='delivered' and o.delivered_at >= v_start and o.delivered_at < v_end),0)::bigint as company_revenue_syp,
      round(avg(extract(epoch from (o.ready_at-coalesce(o.confirmed_at,o.placed_at)))/60.0) filter(where o.ready_at is not null and coalesce(o.confirmed_at,o.placed_at) is not null and o.ready_at >= v_start and o.ready_at < v_end),1) as average_prep_minutes,
      max(r.estimated_prep_minutes)::integer as estimated_prep_minutes
    from public.orders o left join public.restaurants r on r.id=o.restaurant_id
    where (o.status='delivered' and o.delivered_at >= v_start and o.delivered_at < v_end)
       or (o.status='cancelled' and coalesce(o.cancelled_at,o.updated_at) >= v_start and coalesce(o.cancelled_at,o.updated_at) < v_end)
    group by r.id,r.name
  ) q;

  select coalesce(jsonb_agg(jsonb_build_object(
    'driver_id', q.driver_id, 'driver_name', q.driver_name, 'delivered_orders', q.delivered_orders,
    'driver_earnings_syp', q.driver_earnings_syp, 'average_delivery_minutes', q.average_delivery_minutes,
    'completed_assignments', q.completed_assignments, 'rejected_assignments', q.rejected_assignments
  ) order by q.delivered_orders desc,q.driver_name), '[]'::jsonb) into v_drivers
  from (
    select d.id as driver_id, p.full_name as driver_name,
      count(distinct o.id)::bigint as delivered_orders,
      coalesce(sum(fp.driver_earning_syp),0)::bigint as driver_earnings_syp,
      round(avg(extract(epoch from (a.completed_at-coalesce(a.responded_at,a.assigned_at,a.offered_at)))/60.0),1) as average_delivery_minutes,
      count(*) filter(where a.status='completed')::bigint as completed_assignments,
      count(*) filter(where a.status='rejected')::bigint as rejected_assignments
    from public.delivery_assignments a
    join public.orders o on o.id=a.order_id and o.status='delivered' and o.delivered_at >= v_start and o.delivered_at < v_end
    join public.drivers d on d.id=a.driver_id
    join public.profiles p on p.id=d.user_id
    left join public.financial_order_postings fp on fp.order_id=o.id
    where a.status in ('completed','accepted')
      and a.id = (select a2.id from public.delivery_assignments a2 where a2.order_id=o.id and a2.status in ('completed','accepted') order by coalesce(a2.completed_at,a2.assigned_at,a2.offered_at) desc,a2.created_at desc limit 1)
    group by d.id,p.full_name
  ) q;

  select coalesce(jsonb_agg(jsonb_build_object(
    'order_channel', q.order_channel, 'fulfillment_type', q.fulfillment_type,
    'orders_created', q.orders_created, 'delivered_orders', q.delivered_orders, 'cancelled_orders', q.cancelled_orders
  ) order by q.order_channel,q.fulfillment_type), '[]'::jsonb) into v_services
  from (
    select coalesce(o.order_channel,'platform') as order_channel,coalesce(o.fulfillment_type,'delivery') as fulfillment_type,
      count(*) filter(where o.created_at >= v_start and o.created_at < v_end)::bigint as orders_created,
      count(*) filter(where o.status='delivered' and o.delivered_at >= v_start and o.delivered_at < v_end)::bigint as delivered_orders,
      count(*) filter(where o.status='cancelled' and coalesce(o.cancelled_at,o.updated_at) >= v_start and coalesce(o.cancelled_at,o.updated_at) < v_end)::bigint as cancelled_orders
    from public.orders o
    where (o.created_at >= v_start and o.created_at < v_end)
       or (o.status='delivered' and o.delivered_at >= v_start and o.delivered_at < v_end)
       or (o.status='cancelled' and coalesce(o.cancelled_at,o.updated_at) >= v_start and coalesce(o.cancelled_at,o.updated_at) < v_end)
    group by coalesce(o.order_channel,'platform'),coalesce(o.fulfillment_type,'delivery')
  ) q;

  select coalesce(jsonb_agg(jsonb_build_object(
    'revenue_source', q.revenue_source, 'orders_count', q.orders_count, 'amount_syp', q.amount_syp
  ) order by q.sort_order), '[]'::jsonb) into v_revenue
  from (
    select 1 as sort_order,'عمولات المطاعم'::text as revenue_source,count(*)::bigint as orders_count,coalesce(sum(o.restaurant_commission_minor),0)::bigint as amount_syp
      from public.orders o where o.status='delivered' and o.delivered_at >= v_start and o.delivered_at < v_end
    union all
    select 2,'أجرة التوصيل دون رسم المنطقة',count(*)::bigint,coalesce(sum(greatest(o.delivery_fee_minor-coalesce(o.area_fee_minor,0),0)),0)::bigint
      from public.orders o where o.status='delivered' and coalesce(o.fulfillment_type,'delivery')='delivery' and o.delivered_at >= v_start and o.delivered_at < v_end
    union all
    select 3,'رسوم المناطق',count(*)::bigint,coalesce(sum(coalesce(o.area_fee_minor,0)),0)::bigint
      from public.orders o where o.status='delivered' and coalesce(o.fulfillment_type,'delivery')='delivery' and o.delivered_at >= v_start and o.delivered_at < v_end
    union all
    select 4,'رسوم الخدمة',count(*)::bigint,coalesce(sum(o.service_fee_minor),0)::bigint
      from public.orders o where o.status='delivered' and o.delivered_at >= v_start and o.delivered_at < v_end
  ) q;

  select coalesce(jsonb_agg(jsonb_build_object(
    'order_number',o.order_number,'cancelled_at',coalesce(o.cancelled_at,o.updated_at),
    'restaurant_name',r.name,'order_channel',coalesce(o.order_channel,'platform'),
    'fulfillment_type',coalesce(o.fulfillment_type,'delivery'),'total_syp',o.total_minor,'cancellation_note',h.note
  ) order by coalesce(o.cancelled_at,o.updated_at) desc), '[]'::jsonb) into v_cancelled
  from public.orders o left join public.restaurants r on r.id=o.restaurant_id
  left join lateral (
    select osh.note from public.order_status_history osh
    where osh.order_id=o.id and osh.new_status='cancelled'
    order by osh.created_at desc limit 1
  ) h on true
  where o.status='cancelled' and coalesce(o.cancelled_at,o.updated_at) >= v_start and coalesce(o.cancelled_at,o.updated_at) < v_end;

  select coalesce(jsonb_agg(jsonb_build_object(
    'movement_type',e.entry_type,'entity_type',e.entity_type,
    'entity_name',coalesce(p.full_name,r.name,'حساب غير محدد'),
    'order_number',o.order_number,'amount_syp',e.amount_syp,
    'balance_delta_syp',e.balance_delta_syp,'reference',e.reference,'note',e.note,
    'actor_name',actor.full_name,'created_at',e.created_at
  ) order by e.created_at desc,e.id desc), '[]'::jsonb) into v_settlements
  from public.financial_account_entries e
  left join public.drivers d on d.id=e.driver_id
  left join public.profiles p on p.id=d.user_id
  left join public.restaurants r on r.id=e.restaurant_id
  left join public.orders o on o.id=e.order_id
  left join public.profiles actor on actor.id=e.created_by
  where e.created_at >= v_start and e.created_at < v_end
    and e.entry_type in ('cash_handover','driver_paid_restaurant','driver_payment','restaurant_payment','restaurant_remittance');

  select coalesce(jsonb_agg(jsonb_build_object(
    'driver_id',q.driver_id,'driver_name',q.driver_name,'completed_assignments',q.completed_assignments,
    'rejected_assignments',q.rejected_assignments,'expired_assignments',q.expired_assignments,
    'average_delivery_minutes',q.average_delivery_minutes
  ) order by q.completed_assignments desc,q.driver_name), '[]'::jsonb) into v_driver_performance
  from (
    select d.id as driver_id,p.full_name as driver_name,
      count(*) filter(where a.status='completed')::bigint as completed_assignments,
      count(*) filter(where a.status='rejected')::bigint as rejected_assignments,
      count(*) filter(where a.status='expired')::bigint as expired_assignments,
      round(avg(extract(epoch from (a.completed_at-coalesce(a.responded_at,a.assigned_at,a.offered_at)))/60.0) filter(where a.status='completed' and a.completed_at is not null),1) as average_delivery_minutes
    from public.delivery_assignments a
    join public.drivers d on d.id=a.driver_id join public.profiles p on p.id=d.user_id
    where coalesce(a.completed_at,a.responded_at,a.offered_at,a.created_at) >= v_start
      and coalesce(a.completed_at,a.responded_at,a.offered_at,a.created_at) < v_end
    group by d.id,p.full_name
  ) q;

  select coalesce(jsonb_agg(jsonb_build_object(
    'restaurant_id',q.restaurant_id,'restaurant_name',q.restaurant_name,'prepared_orders',q.prepared_orders,
    'average_prep_minutes',q.average_prep_minutes,'median_prep_minutes',q.median_prep_minutes,
    'estimated_prep_minutes',q.estimated_prep_minutes
  ) order by q.prepared_orders desc,q.restaurant_name), '[]'::jsonb) into v_prep_times
  from (
    select r.id as restaurant_id,r.name as restaurant_name,count(*)::bigint as prepared_orders,
      round(avg(extract(epoch from (o.ready_at-coalesce(o.confirmed_at,o.placed_at)))/60.0),1) as average_prep_minutes,
      round((percentile_cont(0.5) within group (order by extract(epoch from (o.ready_at-coalesce(o.confirmed_at,o.placed_at)))/60.0))::numeric,1) as median_prep_minutes,
      r.estimated_prep_minutes
    from public.orders o join public.restaurants r on r.id=o.restaurant_id
    where o.ready_at is not null and coalesce(o.confirmed_at,o.placed_at) is not null
      and o.ready_at >= v_start and o.ready_at < v_end and o.ready_at >= coalesce(o.confirmed_at,o.placed_at)
    group by r.id,r.name,r.estimated_prep_minutes
  ) q;

  select coalesce(jsonb_agg(jsonb_build_object(
    'expense_id',e.id,'original_expense_id',e.original_expense_id,'expense_date',e.expense_date,
    'event_type',e.event_type,'category',e.category,'amount_syp',e.amount_syp,
    'description',e.description,'reference',e.reference,'correction_reason',e.correction_reason,
    'created_by_name',p.full_name,'created_at',e.created_at
  ) order by e.expense_date desc,e.created_at desc), '[]'::jsonb) into v_expenses
  from public.company_expense_ledger e left join public.profiles p on p.id=e.created_by
  where e.expense_date between p_from and p_to;

  select coalesce(jsonb_agg(jsonb_build_object('category',q.category,'amount_syp',q.amount_syp,'entries_count',q.entries_count)
    order by q.amount_syp desc,q.category), '[]'::jsonb) into v_expense_categories
  from (
    select e.category,sum(e.amount_syp)::bigint as amount_syp,count(*)::bigint as entries_count
    from public.company_expense_ledger e where e.expense_date between p_from and p_to
    group by e.category
  ) q;

  return jsonb_build_object(
    'currency_code','SYP','timezone_name','Asia/Damascus','period_from',p_from,'period_to',p_to,
    'generated_at',now(),'summary',v_summary,'daily',v_daily,'weekly',v_weekly,'monthly',v_monthly,
    'restaurants',v_restaurants,'drivers',v_drivers,'services',v_services,'revenue',v_revenue,
    'cancelled',v_cancelled,'settlements',v_settlements,'driver_performance',v_driver_performance,
    'prep_times',v_prep_times,'expenses',v_expenses,'expense_categories',v_expense_categories
  );
end;
$$;
revoke all on function public.admin_get_management_reports(date,date) from public, anon;
grant execute on function public.admin_get_management_reports(date,date) to authenticated;

comment on table public.company_expense_ledger is
  'Append-only company expenses in whole Syrian pounds (SYP). Corrections are separate signed entries linked to the original expense; rows can never be updated or deleted.';
comment on function public.admin_get_management_reports(date,date) is
  'Session 33 management reports. All daily boundaries use Asia/Damascus. Realized revenue includes only delivered orders; delivery fee and area surcharge are shown separately but counted once in total revenue. The report does not claim road on-time performance because an ETA commitment is not stored.';
