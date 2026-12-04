-- Session 26: driver and restaurant accounts, immutable financial entries and cash settlement.
-- All monetary values are whole Syrian pounds (SYP). Historical entries are never updated or deleted.

create table if not exists public.financial_order_postings (
  order_id uuid primary key references public.orders(id) on delete restrict,
  restaurant_id uuid references public.restaurants(id) on delete restrict,
  driver_id uuid references public.drivers(id) on delete restrict,
  order_channel text not null,
  fulfillment_type text not null,
  payment_method text not null check (payment_method in ('cash','online','card','other')),
  order_total_syp bigint not null check (order_total_syp between 0 and 9007199254740991),
  gross_sales_syp bigint not null default 0 check (gross_sales_syp between 0 and 9007199254740991),
  restaurant_commission_syp bigint not null default 0 check (restaurant_commission_syp between 0 and 9007199254740991),
  restaurant_net_payable_syp bigint not null default 0 check (restaurant_net_payable_syp between 0 and 9007199254740991),
  restaurant_commission_due_syp bigint not null default 0 check (restaurant_commission_due_syp between 0 and 9007199254740991),
  driver_earning_syp bigint not null default 0 check (driver_earning_syp between 0 and 9007199254740991),
  cash_collected_at_posting_syp bigint not null default 0 check (cash_collected_at_posting_syp between 0 and 9007199254740991),
  currency_code char(3) not null default 'SYP' check (currency_code = 'SYP'),
  note text,
  created_by uuid,
  created_at timestamptz not null default now(),
  constraint financial_order_postings_net_check check (restaurant_net_payable_syp <= gross_sales_syp)
);
create index if not exists financial_order_postings_driver_idx
  on public.financial_order_postings(driver_id, created_at desc);
create index if not exists financial_order_postings_restaurant_idx
  on public.financial_order_postings(restaurant_id, created_at desc);

create table if not exists public.financial_account_entries (
  id bigint generated always as identity primary key,
  event_id uuid not null default gen_random_uuid(),
  entity_type text not null check (entity_type in ('driver','restaurant','platform')),
  driver_id uuid references public.drivers(id) on delete restrict,
  restaurant_id uuid references public.restaurants(id) on delete restrict,
  account_code text not null check (account_code in (
    'driver_cash_due','driver_earnings_due','restaurant_payable','restaurant_commission_due','platform_commission_earned'
  )),
  entry_type text not null check (entry_type in (
    'order_cash_collected','order_driver_earning','order_restaurant_payable','order_restaurant_commission_due','order_platform_commission',
    'cash_handover','driver_paid_restaurant','driver_payment','restaurant_payment','restaurant_remittance','adjustment'
  )),
  order_id uuid references public.orders(id) on delete restrict,
  amount_syp bigint not null check (amount_syp between 1 and 9007199254740991),
  balance_delta_syp bigint not null check (balance_delta_syp between -9007199254740991 and 9007199254740991),
  currency_code char(3) not null default 'SYP' check (currency_code = 'SYP'),
  reference text,
  note text not null,
  created_by uuid,
  created_at timestamptz not null default now(),
  constraint financial_account_entries_amount_matches_delta
    check (balance_delta_syp = amount_syp or balance_delta_syp = -amount_syp),
  constraint financial_account_entries_entity_account_check check (
    (entity_type = 'driver' and driver_id is not null and restaurant_id is null
      and account_code in ('driver_cash_due','driver_earnings_due'))
    or
    (entity_type = 'restaurant' and restaurant_id is not null and driver_id is null
      and account_code in ('restaurant_payable','restaurant_commission_due'))
    or
    (entity_type = 'platform' and driver_id is null and restaurant_id is null
      and account_code = 'platform_commission_earned')
  )
);
create index if not exists financial_account_entries_driver_idx
  on public.financial_account_entries(driver_id, account_code, created_at desc) where driver_id is not null;
create index if not exists financial_account_entries_restaurant_idx
  on public.financial_account_entries(restaurant_id, account_code, created_at desc) where restaurant_id is not null;
create index if not exists financial_account_entries_order_idx
  on public.financial_account_entries(order_id, created_at desc);
create index if not exists financial_account_entries_event_idx
  on public.financial_account_entries(event_id);

alter table public.financial_order_postings enable row level security;
alter table public.financial_account_entries enable row level security;
revoke all on public.financial_order_postings from anon, authenticated;
revoke all on public.financial_account_entries from anon, authenticated;
grant select on public.financial_order_postings to authenticated;
grant select on public.financial_account_entries to authenticated;

create policy financial_order_postings_staff_read on public.financial_order_postings
  for select to authenticated
  using (public.has_role('owner') or public.has_role('admin') or public.has_role('accountant'));
create policy financial_account_entries_staff_read on public.financial_account_entries
  for select to authenticated
  using (public.has_role('owner') or public.has_role('admin') or public.has_role('accountant'));
create policy financial_account_entries_driver_self_read on public.financial_account_entries
  for select to authenticated
  using (entity_type='driver' and exists (
    select 1 from public.drivers d where d.id=driver_id and d.user_id=auth.uid()
  ));
create policy financial_account_entries_restaurant_self_read on public.financial_account_entries
  for select to authenticated
  using (entity_type='restaurant' and public.can_manage_restaurant(restaurant_id));

create or replace function public.prevent_financial_history_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'السجلات المالية التاريخية لا تُعدّل ولا تُحذف؛ سجّل قيد تصحيح جديداً' using errcode = '55000';
end;
$$;
drop trigger if exists financial_order_postings_immutable on public.financial_order_postings;
create trigger financial_order_postings_immutable
before update or delete on public.financial_order_postings
for each row execute function public.prevent_financial_history_mutation();
drop trigger if exists financial_account_entries_immutable on public.financial_account_entries;
create trigger financial_account_entries_immutable
before update or delete on public.financial_account_entries
for each row execute function public.prevent_financial_history_mutation();

-- Queue of delivered orders that have not yet been posted to the financial accounts.
create or replace function public.admin_get_unposted_financial_orders()
returns table(
  order_id uuid,
  order_number bigint,
  order_channel text,
  fulfillment_type text,
  restaurant_id uuid,
  restaurant_name text,
  driver_id uuid,
  driver_name text,
  subtotal_syp bigint,
  discount_syp bigint,
  restaurant_commission_syp bigint,
  delivery_fee_syp bigint,
  service_fee_syp bigint,
  total_syp bigint,
  payment_method text,
  payment_status text,
  delivered_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (public.has_role('owner') or public.has_role('admin') or public.has_role('accountant')) then
    raise exception 'غير مصرح بعرض الطلبات المالية' using errcode = '42501';
  end if;
  return query
  select o.id,o.order_number,coalesce(o.order_channel,'platform'),coalesce(o.fulfillment_type,'delivery'),
    o.restaurant_id,r.name,da.driver_id,p.full_name,
    o.subtotal_minor,o.discount_minor,o.restaurant_commission_minor,o.delivery_fee_minor,o.service_fee_minor,
    o.total_minor,o.payment_method,o.payment_status,o.delivered_at
  from public.orders o
  left join public.restaurants r on r.id=o.restaurant_id
  left join lateral (
    select a.driver_id
    from public.delivery_assignments a
    where a.order_id=o.id and a.status in ('completed','accepted')
    order by coalesce(a.completed_at,a.assigned_at,a.created_at) desc
    limit 1
  ) da on true
  left join public.drivers d on d.id=da.driver_id
  left join public.profiles p on p.id=d.user_id
  where o.status='delivered'
    and not exists (select 1 from public.financial_order_postings fp where fp.order_id=o.id)
  order by o.delivered_at nulls last,o.order_number;
end;
$$;
revoke all on function public.admin_get_unposted_financial_orders() from public, anon;
grant execute on function public.admin_get_unposted_financial_orders() to authenticated;

-- Post a delivered order exactly once. Customer cash collection is entered only when confirmed;
-- it is not inferred from the payment method or from the order status.
create or replace function public.admin_post_delivered_order_financials(
  p_order_id uuid,
  p_driver_earning_syp bigint default 0,
  p_cash_collected_syp bigint default 0,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_driver_id uuid;
  v_gross bigint;
  v_restaurant_net bigint;
  v_restaurant_commission_due bigint;
  v_event_id uuid := gen_random_uuid();
  v_note text := nullif(trim(coalesce(p_note,'')),'');
begin
  if not (public.has_role('owner') or public.has_role('admin') or public.has_role('accountant')) then
    raise exception 'غير مصرح بترحيل الطلب مالياً' using errcode = '42501';
  end if;
  if p_order_id is null or p_driver_earning_syp is null or p_cash_collected_syp is null
    or p_driver_earning_syp < 0 or p_cash_collected_syp < 0
    or p_driver_earning_syp > 9007199254740991 or p_cash_collected_syp > 9007199254740991
    or (v_note is not null and length(v_note)>1000) then
    raise exception 'قيم الترحيل المالي غير صالحة' using errcode = '22023';
  end if;
  select * into v_order from public.orders where id=p_order_id for update;
  if not found then raise exception 'الطلب غير موجود' using errcode = 'P0002'; end if;
  if v_order.status <> 'delivered' then
    raise exception 'لا يمكن ترحيل حساب الطلب قبل تسليمه' using errcode = '22023';
  end if;
  if exists(select 1 from public.financial_order_postings where order_id=p_order_id) then
    raise exception 'تم ترحيل هذا الطلب مالياً مسبقاً؛ استخدم قيد تصحيح عند الحاجة' using errcode = '23505';
  end if;
  if coalesce(v_order.currency_code,'SYP') <> 'SYP' then
    raise exception 'العملة المعتمدة هي الليرة السورية فقط' using errcode = '22023';
  end if;
  select a.driver_id into v_driver_id
  from public.delivery_assignments a
  where a.order_id=p_order_id and a.status in ('completed','accepted')
  order by coalesce(a.completed_at,a.assigned_at,a.created_at) desc
  limit 1;

  if coalesce(v_order.fulfillment_type,'delivery')='pickup' then
    if p_driver_earning_syp <> 0 or p_cash_collected_syp <> 0 then
      raise exception 'طلب الاستلام الذاتي لا ينشئ مستحقات أو تحصيل سائق' using errcode = '22023';
    end if;
    v_driver_id := null;
  elsif v_driver_id is null and (p_driver_earning_syp > 0 or p_cash_collected_syp > 0) then
    raise exception 'لا يوجد سائق مرتبط بالطلب؛ لا يمكن تسجيل مستحق أو تحصيل باسمه' using errcode = '22023';
  end if;
  if p_driver_earning_syp > v_order.total_minor then
    raise exception 'مستحق السائق لا يمكن أن يتجاوز إجمالي الطلب' using errcode = '22023';
  end if;
  if p_cash_collected_syp > v_order.total_minor then
    raise exception 'المبلغ المحصل لا يمكن أن يتجاوز إجمالي الطلب' using errcode = '22023';
  end if;
  if p_cash_collected_syp > 0 and v_order.payment_method <> 'cash' then
    raise exception 'لا يمكن تسجيل تحصيل نقدي لطلب غير نقدي' using errcode = '22023';
  end if;

  v_gross := greatest(v_order.subtotal_minor-v_order.discount_minor,0);
  v_restaurant_net := 0;
  v_restaurant_commission_due := 0;
  if v_order.restaurant_id is not null then
    if coalesce(v_order.fulfillment_type,'delivery')='pickup' then
      v_restaurant_commission_due := v_order.restaurant_commission_minor;
    else
      v_restaurant_net := greatest(v_gross-v_order.restaurant_commission_minor,0);
    end if;
  end if;
  if v_restaurant_net > v_gross then
    raise exception 'صافي مستحق المطعم غير صالح' using errcode = '22023';
  end if;

  insert into public.financial_order_postings(
    order_id,restaurant_id,driver_id,order_channel,fulfillment_type,payment_method,order_total_syp,gross_sales_syp,
    restaurant_commission_syp,restaurant_net_payable_syp,restaurant_commission_due_syp,driver_earning_syp,
    cash_collected_at_posting_syp,note,created_by
  ) values (
    v_order.id,v_order.restaurant_id,v_driver_id,coalesce(v_order.order_channel,'platform'),
    coalesce(v_order.fulfillment_type,'delivery'),v_order.payment_method,v_order.total_minor,v_gross,
    case when v_order.restaurant_id is null then 0 else v_order.restaurant_commission_minor end,
    v_restaurant_net,v_restaurant_commission_due,p_driver_earning_syp,p_cash_collected_syp,v_note,auth.uid()
  );

  update public.orders set driver_payout_minor=p_driver_earning_syp where id=p_order_id;

  if v_order.restaurant_id is not null and v_restaurant_net > 0 then
    insert into public.financial_account_entries(
      event_id,entity_type,restaurant_id,account_code,entry_type,order_id,amount_syp,balance_delta_syp,note,created_by
    ) values (
      v_event_id,'restaurant',v_order.restaurant_id,'restaurant_payable','order_restaurant_payable',
      p_order_id,v_restaurant_net,v_restaurant_net,coalesce(v_note,'مستحق مبيعات الطلب بعد خصم عمولة الشركة'),auth.uid()
    );
  end if;
  if v_order.restaurant_id is not null and v_restaurant_commission_due > 0 then
    insert into public.financial_account_entries(
      event_id,entity_type,restaurant_id,account_code,entry_type,order_id,amount_syp,balance_delta_syp,note,created_by
    ) values (
      v_event_id,'restaurant',v_order.restaurant_id,'restaurant_commission_due','order_restaurant_commission_due',
      p_order_id,v_restaurant_commission_due,v_restaurant_commission_due,
      'عمولة مستحقة للشركة عن طلب استلام ذاتي',auth.uid()
    );
  end if;
  if v_order.restaurant_id is not null and v_order.restaurant_commission_minor > 0 then
    insert into public.financial_account_entries(
      event_id,entity_type,account_code,entry_type,order_id,amount_syp,balance_delta_syp,note,created_by
    ) values (
      v_event_id,'platform','platform_commission_earned','order_platform_commission',p_order_id,
      v_order.restaurant_commission_minor,v_order.restaurant_commission_minor,
      'عمولة الشركة المسجلة على الطلب',auth.uid()
    );
  end if;
  if v_driver_id is not null and p_driver_earning_syp > 0 then
    insert into public.financial_account_entries(
      event_id,entity_type,driver_id,account_code,entry_type,order_id,amount_syp,balance_delta_syp,note,created_by
    ) values (
      v_event_id,'driver',v_driver_id,'driver_earnings_due','order_driver_earning',p_order_id,
      p_driver_earning_syp,p_driver_earning_syp,coalesce(v_note,'مستحق السائق عن الطلب المسلّم'),auth.uid()
    );
  end if;
  if v_driver_id is not null and p_cash_collected_syp > 0 then
    insert into public.financial_account_entries(
      event_id,entity_type,driver_id,account_code,entry_type,order_id,amount_syp,balance_delta_syp,note,created_by
    ) values (
      v_event_id,'driver',v_driver_id,'driver_cash_due','order_cash_collected',p_order_id,
      p_cash_collected_syp,p_cash_collected_syp,coalesce(v_note,'تحصيل نقدي مؤكد من العميل'),auth.uid()
    );
  end if;

  return jsonb_build_object(
    'ok',true,'order_id',p_order_id,'driver_id',v_driver_id,
    'gross_sales_syp',v_gross,'restaurant_commission_syp',case when v_order.restaurant_id is null then 0 else v_order.restaurant_commission_minor end,
    'restaurant_net_payable_syp',v_restaurant_net,'restaurant_commission_due_syp',v_restaurant_commission_due,
    'driver_earning_syp',p_driver_earning_syp,
    'cash_collected_syp',p_cash_collected_syp,'event_id',v_event_id
  );
end;
$$;
revoke all on function public.admin_post_delivered_order_financials(uuid,bigint,bigint,text) from public, anon;
grant execute on function public.admin_post_delivered_order_financials(uuid,bigint,bigint,text) to authenticated;

-- Record receipts and payments. Each operation creates new immutable ledger entries.
create or replace function public.admin_record_financial_movement(
  p_entity_type text,
  p_entity_id uuid,
  p_movement_type text,
  p_amount_syp bigint,
  p_order_id uuid default null,
  p_reference text default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid := gen_random_uuid();
  v_balance bigint;
  v_restaurant_id uuid;
  v_driver_id uuid;
  v_order_total bigint;
  v_collected bigint;
  v_note text := nullif(trim(coalesce(p_note,'')),'');
  v_reference text := nullif(trim(coalesce(p_reference,'')),'');
begin
  if not (public.has_role('owner') or public.has_role('admin') or public.has_role('accountant')) then
    raise exception 'غير مصرح بتسجيل الحركة المالية' using errcode = '42501';
  end if;
  if p_entity_type is null or p_entity_type not in ('driver','restaurant') or p_entity_id is null
    or p_movement_type is null or p_movement_type not in ('cash_collected','cash_handover','driver_paid_restaurant','driver_payment','restaurant_payment','restaurant_remittance')
    or p_amount_syp is null or p_amount_syp <= 0 or p_amount_syp > 9007199254740991
    or v_note is null or length(v_note)>1000 or (v_reference is not null and length(v_reference)>200) then
    raise exception 'بيانات الحركة المالية غير صالحة؛ أدخل مبلغاً موجباً وملاحظة واضحة' using errcode = '22023';
  end if;

  if p_movement_type in ('cash_collected','cash_handover','driver_paid_restaurant','driver_payment') then
    if p_entity_type <> 'driver' or not exists(select 1 from public.drivers where id=p_entity_id) then
      raise exception 'الحركة المحددة تتطلب حساب سائق موجوداً' using errcode = '22023';
    end if;
    perform 1 from public.drivers where id=p_entity_id for update;
    v_driver_id := p_entity_id;
  else
    if p_entity_type <> 'restaurant' or not exists(select 1 from public.restaurants where id=p_entity_id) then
      raise exception 'الحركة المحددة تتطلب حساب مطعم موجوداً' using errcode = '22023';
    end if;
    perform 1 from public.restaurants where id=p_entity_id for update;
    v_restaurant_id := p_entity_id;
  end if;

  if p_movement_type='cash_collected' then
    if p_order_id is null then raise exception 'اربط التحصيل بطلب محدد' using errcode='22023'; end if;
    select fp.order_total_syp into v_order_total
    from public.financial_order_postings fp
    where fp.order_id=p_order_id and fp.driver_id=v_driver_id and fp.payment_method='cash';
    if not found then raise exception 'الطلب غير مرحل مالياً أو لا يخص هذا السائق أو ليس نقدياً' using errcode='P0002'; end if;
    select coalesce(sum(e.amount_syp),0) into v_collected
    from public.financial_account_entries e
    where e.driver_id=v_driver_id and e.order_id=p_order_id and e.account_code='driver_cash_due'
      and e.entry_type='order_cash_collected';
    if v_collected + p_amount_syp > v_order_total then
      raise exception 'إجمالي التحصيل المسجل سيتجاوز قيمة الطلب' using errcode='22023';
    end if;
    insert into public.financial_account_entries(
      event_id,entity_type,driver_id,account_code,entry_type,order_id,amount_syp,balance_delta_syp,reference,note,created_by
    ) values(v_event_id,'driver',v_driver_id,'driver_cash_due','order_cash_collected',p_order_id,
      p_amount_syp,p_amount_syp,v_reference,v_note,auth.uid());

  elsif p_movement_type='cash_handover' then
    select coalesce(sum(e.balance_delta_syp),0) into v_balance
    from public.financial_account_entries e
    where e.driver_id=v_driver_id and e.account_code='driver_cash_due'
      and (p_order_id is null or e.order_id=p_order_id);
    if p_amount_syp > v_balance then raise exception 'مبلغ التسليم أكبر من النقد المستحق على السائق' using errcode='22023'; end if;
    insert into public.financial_account_entries(
      event_id,entity_type,driver_id,account_code,entry_type,order_id,amount_syp,balance_delta_syp,reference,note,created_by
    ) values(v_event_id,'driver',v_driver_id,'driver_cash_due','cash_handover',p_order_id,
      p_amount_syp,-p_amount_syp,v_reference,v_note,auth.uid());

  elsif p_movement_type='driver_paid_restaurant' then
    if p_order_id is null then raise exception 'يلزم تحديد الطلب الذي دفع السائق للمطعم عنه' using errcode='22023'; end if;
    select fp.restaurant_id into v_restaurant_id
    from public.financial_order_postings fp
    where fp.order_id=p_order_id and fp.driver_id=v_driver_id and fp.restaurant_id is not null;
    if not found then raise exception 'الطلب غير مرحل أو لا يخص هذا السائق أو لا يرتبط بمطعم' using errcode='P0002'; end if;
    -- Lock both sides: restaurant settlements and this paired movement must serialize.
    perform 1 from public.restaurants where id=v_restaurant_id for update;
    select coalesce(sum(e.balance_delta_syp),0) into v_balance
    from public.financial_account_entries e
    where e.driver_id=v_driver_id and e.account_code='driver_cash_due' and e.order_id=p_order_id;
    if p_amount_syp > v_balance then raise exception 'المبلغ أكبر من النقد الذي حصله السائق لهذا الطلب' using errcode='22023'; end if;
    select coalesce(sum(e.balance_delta_syp),0) into v_balance
    from public.financial_account_entries e
    where e.restaurant_id=v_restaurant_id and e.account_code='restaurant_payable' and e.order_id=p_order_id;
    if p_amount_syp > v_balance then raise exception 'المبلغ أكبر من مستحق المطعم المتبقي لهذا الطلب' using errcode='22023'; end if;
    insert into public.financial_account_entries(
      event_id,entity_type,driver_id,account_code,entry_type,order_id,amount_syp,balance_delta_syp,reference,note,created_by
    ) values(v_event_id,'driver',v_driver_id,'driver_cash_due','driver_paid_restaurant',p_order_id,
      p_amount_syp,-p_amount_syp,v_reference,v_note,auth.uid());
    insert into public.financial_account_entries(
      event_id,entity_type,restaurant_id,account_code,entry_type,order_id,amount_syp,balance_delta_syp,reference,note,created_by
    ) values(v_event_id,'restaurant',v_restaurant_id,'restaurant_payable','driver_paid_restaurant',p_order_id,
      p_amount_syp,-p_amount_syp,v_reference,v_note,auth.uid());

  elsif p_movement_type='driver_payment' then
    select coalesce(sum(e.balance_delta_syp),0) into v_balance
    from public.financial_account_entries e
    where e.driver_id=v_driver_id and e.account_code='driver_earnings_due'
      and (p_order_id is null or e.order_id=p_order_id);
    if p_amount_syp > v_balance then raise exception 'مبلغ الدفع أكبر من مستحق السائق الحالي' using errcode='22023'; end if;
    insert into public.financial_account_entries(
      event_id,entity_type,driver_id,account_code,entry_type,order_id,amount_syp,balance_delta_syp,reference,note,created_by
    ) values(v_event_id,'driver',v_driver_id,'driver_earnings_due','driver_payment',p_order_id,
      p_amount_syp,-p_amount_syp,v_reference,v_note,auth.uid());

  elsif p_movement_type='restaurant_payment' then
    select coalesce(sum(e.balance_delta_syp),0) into v_balance
    from public.financial_account_entries e
    where e.restaurant_id=v_restaurant_id and e.account_code='restaurant_payable'
      and (p_order_id is null or e.order_id=p_order_id);
    if p_amount_syp > v_balance then raise exception 'مبلغ الدفع أكبر من مستحق المطعم الحالي' using errcode='22023'; end if;
    insert into public.financial_account_entries(
      event_id,entity_type,restaurant_id,account_code,entry_type,order_id,amount_syp,balance_delta_syp,reference,note,created_by
    ) values(v_event_id,'restaurant',v_restaurant_id,'restaurant_payable','restaurant_payment',p_order_id,
      p_amount_syp,-p_amount_syp,v_reference,v_note,auth.uid());

  elsif p_movement_type='restaurant_remittance' then
    select coalesce(sum(e.balance_delta_syp),0) into v_balance
    from public.financial_account_entries e
    where e.restaurant_id=v_restaurant_id and e.account_code='restaurant_commission_due'
      and (p_order_id is null or e.order_id=p_order_id);
    if p_amount_syp > v_balance then raise exception 'المبلغ أكبر من العمولة المستحقة على المطعم للشركة' using errcode='22023'; end if;
    insert into public.financial_account_entries(
      event_id,entity_type,restaurant_id,account_code,entry_type,order_id,amount_syp,balance_delta_syp,reference,note,created_by
    ) values(v_event_id,'restaurant',v_restaurant_id,'restaurant_commission_due','restaurant_remittance',p_order_id,
      p_amount_syp,-p_amount_syp,v_reference,v_note,auth.uid());
  end if;

  return jsonb_build_object('ok',true,'event_id',v_event_id,'entity_type',p_entity_type,
    'entity_id',p_entity_id,'movement_type',p_movement_type,'amount_syp',p_amount_syp);
end;
$$;
revoke all on function public.admin_record_financial_movement(text,uuid,text,bigint,uuid,text,text) from public, anon;
grant execute on function public.admin_record_financial_movement(text,uuid,text,bigint,uuid,text,text) to authenticated;

-- Corrections are new signed entries with a mandatory reason. Original rows remain untouched.
create or replace function public.admin_add_financial_adjustment(
  p_entity_type text,
  p_entity_id uuid,
  p_account_code text,
  p_balance_delta_syp bigint,
  p_order_id uuid default null,
  p_reason text default null,
  p_reference text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid := gen_random_uuid();
  v_reason text := nullif(trim(coalesce(p_reason,'')),'');
  v_abs bigint;
begin
  if not (public.has_role('owner') or public.has_role('admin') or public.has_role('accountant')) then
    raise exception 'غير مصرح بإضافة قيد تصحيح' using errcode='42501';
  end if;
  if p_entity_id is null or p_balance_delta_syp is null or p_balance_delta_syp=0
    or p_balance_delta_syp not between -9007199254740991 and 9007199254740991
    or v_reason is null or length(v_reason)>1000
    or (p_reference is not null and length(trim(p_reference))>200) then
    raise exception 'قيد التصحيح يتطلب مبلغاً غير صفري وسبباً واضحاً' using errcode='22023';
  end if;
  v_abs := abs(p_balance_delta_syp);
  if p_entity_type='driver' and p_account_code in ('driver_cash_due','driver_earnings_due')
    and exists(select 1 from public.drivers where id=p_entity_id) then
    perform 1 from public.drivers where id=p_entity_id for update;
    if p_order_id is not null and not exists(
      select 1 from public.financial_order_postings fp where fp.order_id=p_order_id and fp.driver_id=p_entity_id
    ) then raise exception 'الطلب المحدد لا يرتبط بحساب السائق' using errcode='22023'; end if;
    insert into public.financial_account_entries(
      event_id,entity_type,driver_id,account_code,entry_type,order_id,amount_syp,balance_delta_syp,reference,note,created_by
    ) values(v_event_id,'driver',p_entity_id,p_account_code,'adjustment',p_order_id,v_abs,
      p_balance_delta_syp,nullif(trim(coalesce(p_reference,'')),''),v_reason,auth.uid());
  elsif p_entity_type='restaurant' and p_account_code in ('restaurant_payable','restaurant_commission_due')
    and exists(select 1 from public.restaurants where id=p_entity_id) then
    perform 1 from public.restaurants where id=p_entity_id for update;
    if p_order_id is not null and not exists(
      select 1 from public.financial_order_postings fp where fp.order_id=p_order_id and fp.restaurant_id=p_entity_id
    ) then raise exception 'الطلب المحدد لا يرتبط بحساب المطعم' using errcode='22023'; end if;
    insert into public.financial_account_entries(
      event_id,entity_type,restaurant_id,account_code,entry_type,order_id,amount_syp,balance_delta_syp,reference,note,created_by
    ) values(v_event_id,'restaurant',p_entity_id,p_account_code,'adjustment',p_order_id,v_abs,
      p_balance_delta_syp,nullif(trim(coalesce(p_reference,'')),''),v_reason,auth.uid());
  else
    raise exception 'نوع الحساب غير صالح لقيد التصحيح' using errcode='22023';
  end if;
  return jsonb_build_object('ok',true,'event_id',v_event_id,'balance_delta_syp',p_balance_delta_syp);
end;
$$;
revoke all on function public.admin_add_financial_adjustment(text,uuid,text,bigint,uuid,text,text) from public, anon;
grant execute on function public.admin_add_financial_adjustment(text,uuid,text,bigint,uuid,text,text) to authenticated;

create or replace function public.admin_get_financial_accounts()
returns table(
  entity_type text,
  entity_id uuid,
  entity_name text,
  phone text,
  entity_status text,
  cash_due_to_company_syp bigint,
  earnings_due_to_driver_syp bigint,
  payable_to_restaurant_syp bigint,
  commission_due_from_restaurant_syp bigint,
  net_balance_syp bigint,
  last_entry_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (public.has_role('owner') or public.has_role('admin') or public.has_role('accountant')) then
    raise exception 'غير مصرح بعرض الحسابات المالية' using errcode='42501';
  end if;
  return query
  select 'driver'::text,d.id,p.full_name,p.phone,d.employment_status,
    coalesce(sum(e.balance_delta_syp) filter(where e.account_code='driver_cash_due'),0)::bigint,
    coalesce(sum(e.balance_delta_syp) filter(where e.account_code='driver_earnings_due'),0)::bigint,
    0::bigint,
    0::bigint,
    (coalesce(sum(e.balance_delta_syp) filter(where e.account_code='driver_cash_due'),0)
      - coalesce(sum(e.balance_delta_syp) filter(where e.account_code='driver_earnings_due'),0))::bigint,
    max(e.created_at)
  from public.drivers d
  join public.profiles p on p.id=d.user_id
  left join public.financial_account_entries e on e.driver_id=d.id
  group by d.id,p.full_name,p.phone,d.employment_status
  union all
  select 'restaurant'::text,r.id,r.name,r.phone,r.status,0::bigint,0::bigint,
    coalesce(sum(e.balance_delta_syp) filter(where e.account_code='restaurant_payable'),0)::bigint,
    coalesce(sum(e.balance_delta_syp) filter(where e.account_code='restaurant_commission_due'),0)::bigint,
    (coalesce(sum(e.balance_delta_syp) filter(where e.account_code='restaurant_payable'),0)
      - coalesce(sum(e.balance_delta_syp) filter(where e.account_code='restaurant_commission_due'),0))::bigint,max(e.created_at)
  from public.restaurants r
  left join public.financial_account_entries e on e.restaurant_id=r.id
  group by r.id,r.name,r.phone,r.status
  order by 1,3;
end;
$$;
revoke all on function public.admin_get_financial_accounts() from public, anon;
grant execute on function public.admin_get_financial_accounts() to authenticated;

create or replace function public.admin_get_financial_statement(
  p_entity_type text,
  p_entity_id uuid,
  p_from timestamptz default null,
  p_to timestamptz default null
)
returns table(
  entry_id bigint,
  event_id uuid,
  account_code text,
  entry_type text,
  order_number bigint,
  order_id uuid,
  amount_syp bigint,
  balance_delta_syp bigint,
  running_balance_syp bigint,
  reference text,
  note text,
  actor_name text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (public.has_role('owner') or public.has_role('admin') or public.has_role('accountant')) then
    if not ((p_entity_type='driver' and exists(
      select 1 from public.drivers d where d.id=p_entity_id and d.user_id=auth.uid()
    )) or (p_entity_type='restaurant' and public.can_manage_restaurant(p_entity_id))) then
      raise exception 'غير مصرح بعرض كشف الحساب' using errcode='42501';
    end if;
  end if;
  if p_entity_type is null or p_entity_type not in ('driver','restaurant') or p_entity_id is null then
    raise exception 'الحساب المطلوب غير صالح' using errcode='22023';
  end if;
  if (p_entity_type='driver' and not exists(select 1 from public.drivers where id=p_entity_id))
    or (p_entity_type='restaurant' and not exists(select 1 from public.restaurants where id=p_entity_id)) then
    raise exception 'الحساب غير موجود' using errcode='P0002';
  end if;
  return query
  with selected_entries as (
    select e.* from public.financial_account_entries e
    where ((p_entity_type='driver' and e.driver_id=p_entity_id)
      or (p_entity_type='restaurant' and e.restaurant_id=p_entity_id))
      and (p_from is null or e.created_at>=p_from)
      and (p_to is null or e.created_at<p_to)
  ), balances as (
    select s.id,s.event_id,s.account_code,s.entry_type,s.order_id,s.amount_syp,s.balance_delta_syp,
      sum(s.balance_delta_syp) over(partition by s.account_code order by s.created_at,s.id rows between unbounded preceding and current row) as running_balance,
      s.reference,s.note,s.created_by,s.created_at
    from selected_entries s
  )
  select b.id,b.event_id,b.account_code,b.entry_type,o.order_number,b.order_id,b.amount_syp,b.balance_delta_syp,
    b.running_balance::bigint,b.reference,b.note,p.full_name,b.created_at
  from balances b
  left join public.orders o on o.id=b.order_id
  left join public.profiles p on p.id=b.created_by
  order by b.created_at desc,b.id desc;
end;
$$;
revoke all on function public.admin_get_financial_statement(text,uuid,timestamptz,timestamptz) from public, anon;
grant execute on function public.admin_get_financial_statement(text,uuid,timestamptz,timestamptz) to authenticated;

create or replace function public.admin_get_financial_summary()
returns table(
  posted_orders bigint,
  platform_commission_syp bigint,
  restaurant_payable_syp bigint,
  restaurant_commission_due_syp bigint,
  driver_cash_due_syp bigint,
  driver_earnings_due_syp bigint
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (public.has_role('owner') or public.has_role('admin') or public.has_role('accountant')) then
    raise exception 'غير مصرح بعرض ملخص الحسابات المالية' using errcode='42501';
  end if;
  return query select
    (select count(*)::bigint from public.financial_order_postings),
    coalesce((select sum(e.balance_delta_syp) from public.financial_account_entries e where e.account_code='platform_commission_earned'),0)::bigint,
    coalesce((select sum(e.balance_delta_syp) from public.financial_account_entries e where e.account_code='restaurant_payable'),0)::bigint,
    coalesce((select sum(e.balance_delta_syp) from public.financial_account_entries e where e.account_code='restaurant_commission_due'),0)::bigint,
    coalesce((select sum(e.balance_delta_syp) from public.financial_account_entries e where e.account_code='driver_cash_due'),0)::bigint,
    coalesce((select sum(e.balance_delta_syp) from public.financial_account_entries e where e.account_code='driver_earnings_due'),0)::bigint;
end;
$$;
revoke all on function public.admin_get_financial_summary() from public, anon;
grant execute on function public.admin_get_financial_summary() to authenticated;

create or replace function public.admin_get_financial_entity_orders(
  p_entity_type text,
  p_entity_id uuid
)
returns table(
  order_id uuid,
  order_number bigint,
  restaurant_name text,
  total_syp bigint,
  payment_method text,
  cash_balance_syp bigint,
  driver_earning_balance_syp bigint,
  restaurant_payable_balance_syp bigint,
  restaurant_commission_due_balance_syp bigint,
  delivered_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (public.has_role('owner') or public.has_role('admin') or public.has_role('accountant')) then
    if not ((p_entity_type='driver' and exists(
      select 1 from public.drivers d where d.id=p_entity_id and d.user_id=auth.uid()
    )) or (p_entity_type='restaurant' and public.can_manage_restaurant(p_entity_id))) then
      raise exception 'غير مصرح بعرض طلبات الحساب' using errcode='42501';
    end if;
  end if;
  if p_entity_type is null or p_entity_type not in ('driver','restaurant') or p_entity_id is null then
    raise exception 'الحساب المطلوب غير صالح' using errcode='22023';
  end if;
  if (p_entity_type='driver' and not exists(select 1 from public.drivers where id=p_entity_id))
    or (p_entity_type='restaurant' and not exists(select 1 from public.restaurants where id=p_entity_id)) then
    raise exception 'الحساب غير موجود' using errcode='P0002';
  end if;
  return query
  select fp.order_id,o.order_number,r.name,fp.order_total_syp,fp.payment_method,
    coalesce(sum(e.balance_delta_syp) filter(where e.account_code='driver_cash_due'),0)::bigint,
    coalesce(sum(e.balance_delta_syp) filter(where e.account_code='driver_earnings_due'),0)::bigint,
    coalesce(sum(e.balance_delta_syp) filter(where e.account_code='restaurant_payable'),0)::bigint,
    coalesce(sum(e.balance_delta_syp) filter(where e.account_code='restaurant_commission_due'),0)::bigint,
    o.delivered_at
  from public.financial_order_postings fp
  join public.orders o on o.id=fp.order_id
  left join public.restaurants r on r.id=fp.restaurant_id
  left join public.financial_account_entries e on e.order_id=fp.order_id
    and ((p_entity_type='driver' and e.driver_id=p_entity_id)
      or (p_entity_type='restaurant' and e.restaurant_id=p_entity_id))
  where (p_entity_type='driver' and fp.driver_id=p_entity_id)
     or (p_entity_type='restaurant' and fp.restaurant_id=p_entity_id)
  group by fp.order_id,o.order_number,r.name,fp.order_total_syp,fp.payment_method,o.delivered_at
  order by o.delivered_at desc nulls last,o.order_number desc;
end;
$$;
revoke all on function public.admin_get_financial_entity_orders(text,uuid) from public, anon;
grant execute on function public.admin_get_financial_entity_orders(text,uuid) to authenticated;

comment on table public.financial_order_postings is
  'One-time immutable financial posting header for delivered orders. It snapshots the order total and payment method. Driver earnings and customer cash collected are confirmed inputs, not inferred values.';
comment on table public.financial_account_entries is
  'Append-only SYP account ledger. Positive driver cash balance means cash held by the driver is owed to the company; positive driver earnings and restaurant payable mean the company owes those parties; positive restaurant commission due means the restaurant owes the company. Corrections are new signed adjustment entries.';
comment on column public.financial_account_entries.balance_delta_syp is
  'Signed effect on the named account balance in whole Syrian pounds. Never update or delete; add a correction entry.';
