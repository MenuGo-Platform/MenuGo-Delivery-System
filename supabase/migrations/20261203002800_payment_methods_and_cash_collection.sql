-- Session 27: cash collection tracking and future-ready electronic payment records.
-- The currently enabled checkout method remains cash only. All values are whole SYP.

create table if not exists public.payment_provider_registry (
  provider_code text primary key check (provider_code ~ '^[a-z0-9][a-z0-9_-]{1,49}$'),
  display_name text not null check (length(trim(display_name)) between 2 and 120),
  operating_country text not null check (length(trim(operating_country)) between 2 and 120),
  settlement_currency char(3) not null default 'SYP' check (settlement_currency = 'SYP'),
  integration_status text not null default 'not_configured'
    check (integration_status in ('not_configured','sandbox','verified','disabled')),
  is_enabled boolean not null default false,
  public_metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payment_provider_must_be_verified_to_enable
    check (not is_enabled or integration_status = 'verified')
);

comment on table public.payment_provider_registry is
  'Metadata-only registry for future payment providers. Never store API keys, secrets, card numbers or security codes here.';

create table if not exists public.order_payment_transactions (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  source_financial_entry_id bigint unique references public.financial_account_entries(id) on delete restrict,
  payment_method text not null check (payment_method in ('cash','electronic')),
  transaction_type text not null check (transaction_type in (
    'cash_collection','electronic_authorization','electronic_capture','refund','void'
  )),
  status text not null check (status in ('pending','confirmed','failed','reversed')),
  amount_syp bigint not null check (amount_syp between 1 and 9007199254740991),
  currency_code char(3) not null default 'SYP' check (currency_code = 'SYP'),
  collected_by_type text not null check (collected_by_type in ('driver','restaurant','admin','customer','system','payment_provider')),
  collected_by_user_id uuid references public.profiles(id) on delete set null,
  driver_id uuid references public.drivers(id) on delete restrict,
  provider_code text references public.payment_provider_registry(provider_code) on delete restrict,
  provider_transaction_id text,
  idempotency_key text not null unique default (gen_random_uuid()::text),
  reference text,
  note text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint order_payment_transaction_collector_driver_check check (
    (collected_by_type = 'driver' and driver_id is not null)
    or (collected_by_type <> 'driver' and driver_id is null)
  ),
  constraint order_payment_transaction_method_check check (
    (payment_method = 'cash' and provider_code is null and provider_transaction_id is null
      and transaction_type in ('cash_collection','refund'))
    or (payment_method = 'electronic' and provider_code is not null
      and transaction_type in ('electronic_authorization','electronic_capture','refund','void'))
  ),
  constraint order_payment_transaction_reference_length check (
    (reference is null or length(reference) <= 200)
    and (provider_transaction_id is null or length(provider_transaction_id) <= 250)
    and (note is null or length(note) <= 1000)
  )
);

create index if not exists order_payment_transactions_order_idx
  on public.order_payment_transactions(order_id, created_at desc);
create unique index if not exists order_payment_transactions_provider_ref_uidx
  on public.order_payment_transactions(provider_code, provider_transaction_id)
  where provider_transaction_id is not null;
create index if not exists order_payment_transactions_driver_idx
  on public.order_payment_transactions(driver_id, created_at desc)
  where driver_id is not null;

alter table public.payment_provider_registry enable row level security;
alter table public.order_payment_transactions enable row level security;
revoke all on public.payment_provider_registry from anon, authenticated;
revoke all on public.order_payment_transactions from anon, authenticated;
grant select on public.payment_provider_registry to authenticated;
grant select on public.order_payment_transactions to authenticated;

create policy payment_provider_registry_staff_read on public.payment_provider_registry
  for select to authenticated
  using (public.has_role('owner') or public.has_role('admin'));
create policy order_payment_transactions_staff_read on public.order_payment_transactions
  for select to authenticated
  using (public.has_role('owner') or public.has_role('admin') or public.has_role('accountant'));

create or replace function public.prevent_order_payment_transaction_mutation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception 'سجل معاملات الدفع تاريخي ولا يُعدّل أو يُحذف؛ سجّل معاملة عكسية موثقة عند الحاجة' using errcode = '55000';
end;
$$;

drop trigger if exists order_payment_transactions_immutable on public.order_payment_transactions;
create trigger order_payment_transactions_immutable
before update or delete on public.order_payment_transactions
for each row execute function public.prevent_order_payment_transaction_mutation();

create or replace function public.validate_order_payment_transaction()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_provider public.payment_provider_registry%rowtype;
  v_paid bigint;
  v_refunded bigint;
  v_order_total bigint;
begin
  select * into v_order from public.orders o where o.id=new.order_id for update;
  if not found then
    raise exception 'الطلب المرتبط بمعاملة الدفع غير موجود' using errcode='P0002';
  end if;

  if new.payment_method='cash' then
    if v_order.payment_method <> 'cash' then
      raise exception 'طريقة الدفع المسجلة للطلب ليست نقدية' using errcode='22023';
    end if;
  else
    select * into v_provider from public.payment_provider_registry p
    where p.provider_code=new.provider_code;
    if not found or not v_provider.is_enabled or v_provider.integration_status <> 'verified'
      or v_provider.settlement_currency <> 'SYP' then
      raise exception 'مزود الدفع الإلكتروني غير موثق أو غير مفعّل أو لا يدعم التسوية بالليرة السورية' using errcode='22023';
    end if;
    if v_order.payment_method not in ('online','card','other') then
      raise exception 'طريقة الدفع الإلكترونية غير معتمدة لهذا الطلب' using errcode='22023';
    end if;
  end if;

  select coalesce(fp.order_total_syp,v_order.total_minor) into v_order_total
  from public.financial_order_postings fp
  where fp.order_id=new.order_id;
  if not found then v_order_total := v_order.total_minor; end if;

  if new.status='confirmed' and new.transaction_type in ('cash_collection','electronic_capture') then
    select
      coalesce(sum(t.amount_syp) filter (
        where t.status='confirmed' and t.transaction_type in ('cash_collection','electronic_capture')
      ),0)::bigint,
      coalesce(sum(t.amount_syp) filter (
        where t.status='confirmed' and t.transaction_type='refund'
      ),0)::bigint
    into v_paid, v_refunded
    from public.order_payment_transactions t where t.order_id=new.order_id;

    if new.amount_syp > greatest(v_order_total - greatest(v_paid-v_refunded,0),0) then
      raise exception 'معاملة الدفع تتجاوز المبلغ المتبقي على العميل' using errcode='22023';
    end if;
  elsif new.status='confirmed' and new.transaction_type='refund' then
    select
      coalesce(sum(t.amount_syp) filter (
        where t.status='confirmed' and t.transaction_type in ('cash_collection','electronic_capture')
      ),0)::bigint,
      coalesce(sum(t.amount_syp) filter (
        where t.status='confirmed' and t.transaction_type='refund'
      ),0)::bigint
    into v_paid, v_refunded
    from public.order_payment_transactions t where t.order_id=new.order_id;

    if new.amount_syp > greatest(v_paid-v_refunded,0) then
      raise exception 'مبلغ الاسترداد يتجاوز ما تم تحصيله من العميل' using errcode='22023';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists order_payment_transactions_validate on public.order_payment_transactions;
create trigger order_payment_transactions_validate
before insert on public.order_payment_transactions
for each row execute function public.validate_order_payment_transaction();

create or replace function public.sync_order_payment_status_from_transactions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_paid bigint;
  v_refunded bigint;
  v_total bigint;
begin
  select coalesce(fp.order_total_syp,o.total_minor) into v_total
  from public.orders o
  left join public.financial_order_postings fp on fp.order_id=o.id
  where o.id = new.order_id;
  if not found then return new; end if;

  select
    coalesce(sum(t.amount_syp) filter (
      where t.status = 'confirmed'
        and t.transaction_type in ('cash_collection','electronic_capture')
    ),0)::bigint,
    coalesce(sum(t.amount_syp) filter (
      where t.status = 'confirmed' and t.transaction_type = 'refund'
    ),0)::bigint
  into v_paid, v_refunded
  from public.order_payment_transactions t
  where t.order_id = new.order_id;

  update public.orders o
  set payment_status = case
    when v_paid > 0 and v_refunded >= v_paid then 'refunded'
    when greatest(v_paid - v_refunded,0) >= v_total then 'paid'
    else 'unpaid'
  end,
  updated_at = now()
  where o.id = new.order_id
    and o.payment_status not in ('failed');

  return new;
end;
$$;

drop trigger if exists order_payment_transactions_sync_order_status on public.order_payment_transactions;
create trigger order_payment_transactions_sync_order_status
after insert on public.order_payment_transactions
for each row execute function public.sync_order_payment_status_from_transactions();

-- Backfill the cash receipts already recorded by Session 26 so historical balances stay complete.
insert into public.order_payment_transactions(
  order_id, source_financial_entry_id, payment_method, transaction_type, status,
  amount_syp, currency_code, collected_by_type, driver_id, idempotency_key,
  reference, note, created_by, created_at
)
select
  e.order_id, e.id, 'cash', 'cash_collection', 'confirmed', e.amount_syp, 'SYP',
  'driver', e.driver_id, 'financial-entry:' || e.id::text,
  e.reference, e.note, e.created_by, e.created_at
from public.financial_account_entries e
join public.financial_order_postings fp on fp.order_id = e.order_id
where e.entry_type = 'order_cash_collected'
  and e.account_code = 'driver_cash_due'
  and e.driver_id is not null
  and fp.payment_method = 'cash'
on conflict (source_financial_entry_id) do nothing;

-- Every future Session 26 cash-receipt ledger entry is mirrored into the payment transaction history.
create or replace function public.capture_financial_cash_collection_as_payment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment_method text;
begin
  if new.entry_type <> 'order_cash_collected' or new.account_code <> 'driver_cash_due' then
    return new;
  end if;

  select fp.payment_method into v_payment_method
  from public.financial_order_postings fp
  where fp.order_id = new.order_id and fp.driver_id = new.driver_id;
  if not found or v_payment_method <> 'cash' then
    raise exception 'لا يمكن تسجيل تحصيل نقدي دون طلب مرحّل نقدياً مرتبط بالسائق' using errcode = '22023';
  end if;

  insert into public.order_payment_transactions(
    order_id, source_financial_entry_id, payment_method, transaction_type, status,
    amount_syp, currency_code, collected_by_type, driver_id, idempotency_key,
    reference, note, created_by, created_at
  ) values (
    new.order_id, new.id, 'cash', 'cash_collection', 'confirmed', new.amount_syp, 'SYP',
    'driver', new.driver_id, 'financial-entry:' || new.id::text,
    new.reference, new.note, new.created_by, new.created_at
  )
  on conflict (source_financial_entry_id) do nothing;

  return new;
end;
$$;

drop trigger if exists financial_entries_capture_cash_payment on public.financial_account_entries;
create trigger financial_entries_capture_cash_payment
after insert on public.financial_account_entries
for each row execute function public.capture_financial_cash_collection_as_payment();

create or replace function public.admin_get_order_payment_collection()
returns table(
  order_id uuid,
  order_number bigint,
  order_total_syp bigint,
  amount_paid_syp bigint,
  remaining_due_syp bigint,
  collection_status text,
  payment_method text,
  payment_status text,
  fulfillment_type text,
  customer_name text,
  customer_phone text,
  restaurant_name text,
  driver_id uuid,
  driver_name text,
  driver_phone text,
  delivered_at timestamptz,
  last_payment_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (public.has_role('owner') or public.has_role('admin') or public.has_role('accountant')) then
    raise exception 'غير مصرح بعرض سجل التحصيل' using errcode = '42501';
  end if;

  return query
  with payment_totals as (
    select t.order_id,
      greatest(
        coalesce(sum(t.amount_syp) filter (
          where t.status='confirmed' and t.transaction_type in ('cash_collection','electronic_capture')
        ),0)
        - coalesce(sum(t.amount_syp) filter (
          where t.status='confirmed' and t.transaction_type='refund'
        ),0),0
      )::bigint as paid_syp,
      max(t.created_at) filter (where t.status='confirmed' and t.transaction_type in ('cash_collection','electronic_capture')) as last_payment_at
    from public.order_payment_transactions t
    group by t.order_id
  )
  select
    o.id, o.order_number, fp.order_total_syp,
    coalesce(pt.paid_syp,0)::bigint,
    greatest(fp.order_total_syp - coalesce(pt.paid_syp,0),0)::bigint,
    case
      when coalesce(pt.paid_syp,0) <= 0 then 'unpaid'
      when pt.paid_syp >= fp.order_total_syp then 'paid'
      else 'partial'
    end,
    fp.payment_method, o.payment_status, fp.fulfillment_type,
    cp.full_name, cp.phone, coalesce(r.name,'دليفري مباشر'),
    fp.driver_id, dp.full_name, dp.phone, o.delivered_at, pt.last_payment_at
  from public.financial_order_postings fp
  join public.orders o on o.id=fp.order_id
  left join public.profiles cp on cp.id=o.customer_id
  left join public.restaurants r on r.id=fp.restaurant_id
  left join public.drivers d on d.id=fp.driver_id
  left join public.profiles dp on dp.id=d.user_id
  left join payment_totals pt on pt.order_id=fp.order_id
  where fp.payment_method='cash'
  order by o.delivered_at desc nulls last, o.order_number desc;
end;
$$;
revoke all on function public.admin_get_order_payment_collection() from public, anon;
grant execute on function public.admin_get_order_payment_collection() to authenticated;

create or replace function public.admin_record_order_cash_collection(
  p_order_id uuid,
  p_amount_syp bigint,
  p_reference text default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_posting public.financial_order_postings%rowtype;
  v_paid bigint;
  v_remaining bigint;
  v_event_id uuid := gen_random_uuid();
  v_note text := nullif(trim(coalesce(p_note,'')),'');
  v_reference text := nullif(trim(coalesce(p_reference,'')), '');
begin
  if not (public.has_role('owner') or public.has_role('admin') or public.has_role('accountant')) then
    raise exception 'غير مصرح بتسجيل تحصيل الطلب' using errcode = '42501';
  end if;
  if p_order_id is null or p_amount_syp is null or p_amount_syp <= 0
    or p_amount_syp > 9007199254740991
    or v_note is null or length(v_note)>1000
    or (v_reference is not null and length(v_reference)>200) then
    raise exception 'بيانات التحصيل غير صالحة؛ أدخل مبلغاً صحيحاً موجباً' using errcode = '22023';
  end if;

  select * into v_order from public.orders o where o.id=p_order_id;
  if not found then raise exception 'الطلب غير موجود' using errcode='P0002'; end if;

  select * into v_posting from public.financial_order_postings fp where fp.order_id=p_order_id;
  if not found then
    raise exception 'رحّل الحساب المالي للطلب أولاً حتى يرتبط التحصيل بالسائق والمحاسبة' using errcode='P0002';
  end if;
  if v_posting.fulfillment_type <> 'pickup' then
    if v_posting.driver_id is null then
      raise exception 'لا يوجد سائق مرتبط بالطلب؛ لا يمكن تسجيل تحصيل نقدي بعهدة سائق' using errcode='22023';
    end if;
    -- Match Session 26's lock order (driver first, then order) to avoid deadlocks with its cash ledger RPC.
    perform 1 from public.drivers d where d.id=v_posting.driver_id for update;
  end if;

  select * into v_order from public.orders o where o.id=p_order_id for update;
  if not found then raise exception 'الطلب غير موجود' using errcode='P0002'; end if;
  if v_order.status <> 'delivered' then
    raise exception 'لا يمكن تسجيل تحصيل نهائي قبل تسليم الطلب' using errcode='22023';
  end if;
  if v_order.payment_method <> 'cash' then
    raise exception 'هذا المسار مخصص للتحصيل النقدي فقط' using errcode='22023';
  end if;

  select coalesce(sum(t.amount_syp) filter (
    where t.status='confirmed' and t.transaction_type in ('cash_collection','electronic_capture')
  ),0)::bigint
  - coalesce(sum(t.amount_syp) filter (
    where t.status='confirmed' and t.transaction_type='refund'
  ),0)::bigint
  into v_paid
  from public.order_payment_transactions t where t.order_id=p_order_id;

  v_remaining := greatest(v_posting.order_total_syp - greatest(v_paid,0),0);
  if p_amount_syp > v_remaining then
    raise exception 'مبلغ التحصيل يتجاوز المتبقي على العميل: % ل.س', v_remaining using errcode='22023';
  end if;

  if v_posting.fulfillment_type='pickup' then
    if v_posting.restaurant_id is null then
      raise exception 'طلب الاستلام الذاتي لا يرتبط بمطعم صالح للتحصيل' using errcode='22023';
    end if;
    insert into public.order_payment_transactions(
      order_id,payment_method,transaction_type,status,amount_syp,currency_code,
      collected_by_type,reference,note,created_by
    ) values (
      p_order_id,'cash','cash_collection','confirmed',p_amount_syp,'SYP',
      'restaurant',v_reference,coalesce(v_note,'تأكيد استلام المطعم للمبلغ النقدي من العميل'),auth.uid()
    );
  else
    insert into public.financial_account_entries(
      event_id,entity_type,driver_id,account_code,entry_type,order_id,amount_syp,
      balance_delta_syp,reference,note,created_by
    ) values (
      v_event_id,'driver',v_posting.driver_id,'driver_cash_due','order_cash_collected',p_order_id,
      p_amount_syp,p_amount_syp,v_reference,coalesce(v_note,'تحصيل نقدي مؤكد من العميل بواسطة السائق'),auth.uid()
    );
  end if;

  return jsonb_build_object(
    'ok',true,'order_id',p_order_id,'collected_syp',p_amount_syp,
    'total_collected_syp',greatest(v_paid,0)+p_amount_syp,
    'remaining_due_syp',greatest(v_remaining-p_amount_syp,0),
    'collector_type',case when v_posting.fulfillment_type='pickup' then 'restaurant' else 'driver' end
  );
end;
$$;
revoke all on function public.admin_record_order_cash_collection(uuid,bigint,text,text) from public, anon;
grant execute on function public.admin_record_order_cash_collection(uuid,bigint,text,text) to authenticated;

comment on table public.order_payment_transactions is
  'Append-only payment transaction history. Session 27 currently records confirmed cash collections; provider-backed electronic transactions are schema-ready but unavailable until a provider is verified and enabled.';
comment on function public.admin_record_order_cash_collection(uuid,bigint,text,text) is
  'Records a confirmed whole-SYP cash collection. Delivery collections are mirrored into the Session 26 driver cash ledger; pickup collections are recorded against the restaurant without creating driver cash custody.';
