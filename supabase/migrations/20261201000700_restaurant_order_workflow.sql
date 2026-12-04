-- Session 07: restaurant order inbox, controlled preparation workflow and delivery notes.
-- All amounts remain whole Syrian pounds (SYP).

alter table public.orders
  add column if not exists restaurant_notes text,
  add column if not exists driver_notes text;

-- Preserve the existing customer note as the restaurant instruction for legacy orders.
update public.orders
set restaurant_notes = customer_notes
where restaurant_notes is null and customer_notes is not null;

create index if not exists orders_restaurant_inbox_idx
  on public.orders(restaurant_id, status, created_at desc);

comment on column public.orders.restaurant_notes is
  'Customer instruction intended for restaurant food preparation.';
comment on column public.orders.driver_notes is
  'Customer instruction intended for the assigned delivery driver.';
comment on column public.orders.customer_notes is
  'Legacy customer note retained for compatibility; new orders also copy it to restaurant_notes.';

-- Backward-compatible trusted order creator that saves both customer note fields
-- in the same database transaction as the original order creation.
create or replace function public.create_customer_order_with_notes(
  p_restaurant_id uuid,
  p_address_id uuid,
  p_items jsonb,
  p_restaurant_notes text default null,
  p_driver_notes text default null,
  p_payment_method text default 'cash'
)
returns table(
  order_id uuid,
  order_number bigint,
  subtotal_syp bigint,
  delivery_fee_syp bigint,
  service_fee_syp bigint,
  total_syp bigint
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_created record;
  v_restaurant_note text := nullif(trim(coalesce(p_restaurant_notes,'')), '');
  v_driver_note text := nullif(trim(coalesce(p_driver_notes,'')), '');
begin
  if length(coalesce(p_restaurant_notes,'')) > 1500 or length(coalesce(p_driver_notes,'')) > 1500 then
    raise exception 'ملاحظات الطلب يجب ألا تتجاوز 1500 حرف' using errcode = '22023';
  end if;

  select * into v_created
  from public.create_customer_order(
    p_restaurant_id,
    p_address_id,
    p_items,
    v_restaurant_note,
    p_payment_method
  );

  update public.orders
  set restaurant_notes = v_restaurant_note,
      driver_notes = v_driver_note,
      updated_at = now()
  where id = v_created.order_id;

  return query select
    v_created.order_id,
    v_created.order_number,
    v_created.subtotal_syp,
    v_created.delivery_fee_syp,
    v_created.service_fee_syp,
    v_created.total_syp;
end;
$$;

revoke all on function public.create_customer_order_with_notes(uuid,uuid,jsonb,text,text,text) from public;
grant execute on function public.create_customer_order_with_notes(uuid,uuid,jsonb,text,text,text) to authenticated;

-- Restaurant-only sequential workflow:
-- placed -> confirmed -> preparing -> ready.
-- A restaurant cannot assign drivers, mark pickup, or complete delivery here.
create or replace function public.restaurant_update_order_status(
  p_order_id uuid,
  p_new_status text
)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_allowed boolean := false;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if p_new_status not in ('confirmed','preparing','ready') then
    raise exception 'حالة الطلب المطلوبة غير مسموحة للمطعم' using errcode = '22023';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'الطلب غير موجود' using errcode = 'P0002';
  end if;

  if not public.can_manage_restaurant(v_order.restaurant_id) then
    raise exception 'ليس لديك صلاحية إدارة طلبات هذا المطعم' using errcode = '42501';
  end if;

  v_allowed := (
    (v_order.status = 'placed' and p_new_status = 'confirmed')
    or (v_order.status = 'confirmed' and p_new_status = 'preparing')
    or (v_order.status = 'preparing' and p_new_status = 'ready')
  );

  if not v_allowed then
    raise exception 'لا يمكن نقل الطلب من الحالة % إلى الحالة %', v_order.status, p_new_status
      using errcode = '22023';
  end if;

  update public.orders
  set status = p_new_status,
      confirmed_at = case when p_new_status = 'confirmed' then now() else confirmed_at end,
      ready_at = case when p_new_status = 'ready' then now() else ready_at end,
      updated_at = now()
  where id = p_order_id
  returning * into v_order;


  return v_order;
end;
$$;

revoke all on function public.restaurant_update_order_status(uuid,text) from public;
grant execute on function public.restaurant_update_order_status(uuid,text) to authenticated;

comment on function public.restaurant_update_order_status(uuid,text) is
  'Allows linked restaurant members to move an order sequentially from placed to confirmed to preparing to ready. Status history is recorded by the existing orders status trigger. Driver assignment and delivery states are reserved for later dispatch workflows.';
