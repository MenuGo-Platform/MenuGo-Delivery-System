-- Session 18: WhatsApp-assisted restaurant orders.
-- Opening WhatsApp is tracked separately from message delivery and restaurant acceptance.

alter table public.orders
  add column if not exists order_channel text not null default 'platform'
    check (order_channel in ('platform','whatsapp')),
  add column if not exists whatsapp_status text
    check (whatsapp_status in ('created','awaiting_confirmation','confirmed','rejected','unavailable')),
  add column if not exists whatsapp_opened_at timestamptz,
  add column if not exists whatsapp_response_at timestamptz;

create index if not exists orders_whatsapp_ops_idx
  on public.orders(whatsapp_status, created_at desc)
  where order_channel = 'whatsapp';

create table if not exists public.whatsapp_order_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders(id) on delete restrict,
  event_type text not null check (event_type in (
    'created','opened','awaiting_confirmation','confirmed','rejected','unavailable'
  )),
  actor_user_id uuid references public.profiles(id) on delete set null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists whatsapp_order_events_order_idx
  on public.whatsapp_order_events(order_id, created_at);

alter table public.whatsapp_order_events enable row level security;
drop policy if exists whatsapp_order_events_customer_read on public.whatsapp_order_events;
create policy whatsapp_order_events_customer_read
  on public.whatsapp_order_events for select to authenticated
  using (exists (
    select 1 from public.orders o
    where o.id = order_id and o.customer_id = auth.uid()
  ));
drop policy if exists whatsapp_order_events_staff_read on public.whatsapp_order_events;
create policy whatsapp_order_events_staff_read
  on public.whatsapp_order_events for select to authenticated
  using (public.is_company_staff());
drop policy if exists whatsapp_order_events_restaurant_read on public.whatsapp_order_events;
create policy whatsapp_order_events_restaurant_read
  on public.whatsapp_order_events for select to authenticated
  using (exists (
    select 1 from public.orders o
    where o.id = order_id and public.can_manage_restaurant(o.restaurant_id)
  ));

create or replace function public.create_customer_whatsapp_order(
  p_restaurant_id uuid,
  p_fulfillment_type text,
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
  total_syp bigint,
  restaurant_phone text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_created record;
  v_phone text;
begin
  if auth.uid() is null then
    raise exception 'يجب تسجيل الدخول قبل إرسال الطلب عبر واتساب' using errcode = '28000';
  end if;

  select r.phone into v_phone
  from public.restaurants r
  where r.id = p_restaurant_id and r.status = 'active'
  for share;
  if not found or nullif(trim(coalesce(v_phone,'')), '') is null then
    raise exception 'رقم واتساب المطعم غير متوفر. يرجى التواصل مع المطعم بطريقة أخرى.' using errcode = '22023';
  end if;

  if length(regexp_replace(v_phone, '[^0-9]', '', 'g')) < 8 then
    raise exception 'رقم هاتف المطعم غير صالح لفتح واتساب' using errcode = '22023';
  end if;

  select * into v_created
  from public.create_customer_order_with_fulfillment(
    p_restaurant_id, p_fulfillment_type, p_address_id, p_items,
    p_restaurant_notes, p_driver_notes, p_payment_method
  );

  update public.orders
  set order_channel = 'whatsapp',
      whatsapp_status = 'created',
      updated_at = now()
  where id = v_created.order_id;

  insert into public.whatsapp_order_events(order_id, event_type, actor_user_id)
  values (v_created.order_id, 'created', auth.uid());

  return query select v_created.order_id, v_created.order_number,
    v_created.subtotal_syp, v_created.delivery_fee_syp,
    v_created.service_fee_syp, v_created.total_syp, v_phone;
end;
$$;
revoke all on function public.create_customer_whatsapp_order(uuid,text,uuid,jsonb,text,text,text) from public, anon;
grant execute on function public.create_customer_whatsapp_order(uuid,text,uuid,jsonb,text,text,text) to authenticated;

create or replace function public.mark_customer_whatsapp_order_opened(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  update public.orders
  set whatsapp_status = 'awaiting_confirmation',
      whatsapp_opened_at = coalesce(whatsapp_opened_at, now()),
      updated_at = now()
  where id = p_order_id
    and customer_id = auth.uid()
    and order_channel = 'whatsapp'
    and whatsapp_status = 'created';

  if not found then
    raise exception 'الطلب غير موجود أو تم فتح واتساب له مسبقاً' using errcode = '42501';
  end if;

  insert into public.whatsapp_order_events(order_id, event_type, actor_user_id)
  values (p_order_id, 'opened', auth.uid()), (p_order_id, 'awaiting_confirmation', auth.uid());
end;
$$;
revoke all on function public.mark_customer_whatsapp_order_opened(uuid) from public, anon;
grant execute on function public.mark_customer_whatsapp_order_opened(uuid) to authenticated;

create or replace function public.restaurant_respond_whatsapp_order(
  p_order_id uuid,
  p_response text
)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_response is null or p_response not in ('rejected','unavailable') then
    raise exception 'استجابة المطعم غير صالحة' using errcode = '22023';
  end if;

  select * into v_order from public.orders
  where id = p_order_id and order_channel = 'whatsapp'
  for update;
  if not found then
    raise exception 'طلب واتساب غير موجود' using errcode = 'P0002';
  end if;
  if not public.can_manage_restaurant(v_order.restaurant_id) then
    raise exception 'ليس لديك صلاحية إدارة هذا المطعم' using errcode = '42501';
  end if;
  if v_order.status <> 'placed' or v_order.whatsapp_status not in ('created','awaiting_confirmation') then
    raise exception 'لم يعد الطلب بانتظار رد المطعم' using errcode = '22023';
  end if;

  update public.orders
  set whatsapp_status = p_response,
      whatsapp_response_at = now(),
      status = 'cancelled',
      cancelled_at = now(),
      updated_at = now()
  where id = p_order_id
  returning * into v_order;

  insert into public.whatsapp_order_events(order_id, event_type, actor_user_id)
  values (p_order_id, p_response, auth.uid());
  return v_order;
end;
$$;
revoke all on function public.restaurant_respond_whatsapp_order(uuid,text) from public, anon;
grant execute on function public.restaurant_respond_whatsapp_order(uuid,text) to authenticated;

-- The existing restaurant acceptance workflow also confirms the WhatsApp channel.
create or replace function public.sync_whatsapp_order_confirmation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.order_channel = 'whatsapp'
     and new.status = 'confirmed'
     and old.status is distinct from new.status
     and new.whatsapp_status is distinct from 'confirmed' then
    update public.orders
    set whatsapp_status = 'confirmed',
        whatsapp_response_at = now(),
        updated_at = now()
    where id = new.id;

    insert into public.whatsapp_order_events(order_id, event_type, actor_user_id)
    values (new.id, 'confirmed', auth.uid());
  end if;
  return new;
end;
$$;
drop trigger if exists trg_sync_whatsapp_order_confirmation on public.orders;
create trigger trg_sync_whatsapp_order_confirmation
after update of status on public.orders
for each row execute function public.sync_whatsapp_order_confirmation();

comment on column public.orders.order_channel is
  'platform for normal in-platform checkout; whatsapp for orders recorded while opening a prepared WhatsApp message.';
comment on column public.orders.whatsapp_status is
  'WhatsApp workflow state; opening the WhatsApp app is not proof that the message was sent or the restaurant accepted.';
