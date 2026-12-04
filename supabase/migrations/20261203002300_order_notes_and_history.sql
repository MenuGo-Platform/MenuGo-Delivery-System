-- Session 23: distinct general order notes and immutable note history.
-- Existing restaurant_notes and driver_notes remain independent and backward compatible.

alter table public.orders
  add column if not exists general_order_notes text;

comment on column public.orders.general_order_notes is
  'General customer note for the whole order, separate from restaurant preparation and driver delivery instructions.';

-- The direct-delivery customer note was already a general instruction (there is no restaurant).
-- Preserve it in the new dedicated field for historical direct-delivery orders.
update public.orders
set general_order_notes = customer_notes
where order_channel = 'direct'
  and general_order_notes is null
  and customer_notes is not null;

create table if not exists public.order_note_history (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders(id) on delete restrict,
  note_type text not null check (note_type in ('general','restaurant','driver')),
  note_text text not null check (length(trim(note_text)) between 1 and 1500),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists order_note_history_order_idx
  on public.order_note_history(order_id, created_at, id);

alter table public.order_note_history enable row level security;
drop policy if exists order_note_history_customer_read on public.order_note_history;
create policy order_note_history_customer_read
  on public.order_note_history for select to authenticated
  using (exists (
    select 1 from public.orders o
    where o.id = order_id and o.customer_id = auth.uid()
  ));
drop policy if exists order_note_history_restaurant_read on public.order_note_history;
create policy order_note_history_restaurant_read
  on public.order_note_history for select to authenticated
  using (exists (
    select 1 from public.orders o
    where o.id = order_id and o.restaurant_id is not null
      and public.can_manage_restaurant(o.restaurant_id)
  ));
drop policy if exists order_note_history_staff_read on public.order_note_history;
create policy order_note_history_staff_read
  on public.order_note_history for select to authenticated
  using (public.is_company_staff());
drop policy if exists order_note_history_driver_read on public.order_note_history;
create policy order_note_history_driver_read
  on public.order_note_history for select to authenticated
  using (exists (
    select 1
    from public.delivery_assignments a
    join public.drivers d on d.id = a.driver_id
    where a.order_id = order_note_history.order_id
      and d.user_id = auth.uid()
      and a.status in ('offered','accepted','completed')
  ));

revoke insert, update, delete on public.order_note_history from anon, authenticated;
grant select on public.order_note_history to authenticated;

-- Seed the history from existing order-note columns without rewriting old orders.
insert into public.order_note_history(order_id,note_type,note_text,created_by,created_at)
select o.id, n.note_type, n.note_text, o.customer_id, o.created_at
from public.orders o
cross join lateral (values
  ('general'::text, nullif(trim(coalesce(o.general_order_notes,'')),'')),
  ('restaurant'::text, nullif(trim(coalesce(o.restaurant_notes,'')),'')),
  ('driver'::text, nullif(trim(coalesce(o.driver_notes,'')),''))
) as n(note_type,note_text)
where n.note_text is not null
  and not exists (
    select 1 from public.order_note_history h
    where h.order_id=o.id and h.note_type=n.note_type and h.note_text=n.note_text
  );

-- Every new order path records its three note types inside the same database transaction.
create or replace function public.create_customer_order_with_fulfillment_session23(
  p_restaurant_id uuid,
  p_fulfillment_type text,
  p_address_id uuid,
  p_items jsonb,
  p_restaurant_notes text default null,
  p_driver_notes text default null,
  p_payment_method text default 'cash',
  p_general_order_notes text default null
)
returns table(order_id uuid, order_number bigint, subtotal_syp bigint, delivery_fee_syp bigint, service_fee_syp bigint, total_syp bigint)
language plpgsql security definer set search_path = ''
as $$
declare v_created record; v_general text := nullif(trim(coalesce(p_general_order_notes,'')),'');
begin
  if length(coalesce(p_general_order_notes,'')) > 1500 then
    raise exception 'الملاحظة العامة يجب ألا تتجاوز 1500 حرف' using errcode = '22023';
  end if;
  select * into v_created from public.create_customer_order_with_fulfillment(
    p_restaurant_id,p_fulfillment_type,p_address_id,p_items,p_restaurant_notes,p_driver_notes,p_payment_method
  );
  update public.orders set general_order_notes=v_general, updated_at=now()
    where id=v_created.order_id and customer_id=auth.uid();
  if not found then raise exception 'تعذر حفظ الملاحظة العامة للطلب' using errcode = '42501'; end if;
  if v_general is not null then
    insert into public.order_note_history(order_id,note_type,note_text,created_by)
    values(v_created.order_id,'general',v_general,auth.uid());
  end if;
  if nullif(trim(coalesce(p_restaurant_notes,'')),'') is not null then
    insert into public.order_note_history(order_id,note_type,note_text,created_by)
    values(v_created.order_id,'restaurant',trim(p_restaurant_notes),auth.uid());
  end if;
  if nullif(trim(coalesce(p_driver_notes,'')),'') is not null then
    insert into public.order_note_history(order_id,note_type,note_text,created_by)
    values(v_created.order_id,'driver',trim(p_driver_notes),auth.uid());
  end if;
  return query select v_created.order_id,v_created.order_number,v_created.subtotal_syp,v_created.delivery_fee_syp,v_created.service_fee_syp,v_created.total_syp;
end;
$$;
revoke all on function public.create_customer_order_with_fulfillment_session23(uuid,text,uuid,jsonb,text,text,text,text) from public,anon;
grant execute on function public.create_customer_order_with_fulfillment_session23(uuid,text,uuid,jsonb,text,text,text,text) to authenticated;

create or replace function public.create_customer_whatsapp_order_session23(
  p_restaurant_id uuid,
  p_fulfillment_type text,
  p_address_id uuid,
  p_items jsonb,
  p_restaurant_notes text default null,
  p_driver_notes text default null,
  p_payment_method text default 'cash',
  p_general_order_notes text default null
)
returns table(order_id uuid, order_number bigint, subtotal_syp bigint, delivery_fee_syp bigint, service_fee_syp bigint, total_syp bigint, restaurant_phone text)
language plpgsql security definer set search_path = ''
as $$
declare v_created record; v_general text := nullif(trim(coalesce(p_general_order_notes,'')),'');
begin
  if length(coalesce(p_general_order_notes,'')) > 1500 then
    raise exception 'الملاحظة العامة يجب ألا تتجاوز 1500 حرف' using errcode = '22023';
  end if;
  select * into v_created from public.create_customer_whatsapp_order(
    p_restaurant_id,p_fulfillment_type,p_address_id,p_items,p_restaurant_notes,p_driver_notes,p_payment_method
  );
  update public.orders set general_order_notes=v_general, updated_at=now()
    where id=v_created.order_id and customer_id=auth.uid();
  if not found then raise exception 'تعذر حفظ الملاحظة العامة للطلب' using errcode = '42501'; end if;
  if v_general is not null then
    insert into public.order_note_history(order_id,note_type,note_text,created_by)
    values(v_created.order_id,'general',v_general,auth.uid());
  end if;
  if nullif(trim(coalesce(p_restaurant_notes,'')),'') is not null then
    insert into public.order_note_history(order_id,note_type,note_text,created_by)
    values(v_created.order_id,'restaurant',trim(p_restaurant_notes),auth.uid());
  end if;
  if nullif(trim(coalesce(p_driver_notes,'')),'') is not null then
    insert into public.order_note_history(order_id,note_type,note_text,created_by)
    values(v_created.order_id,'driver',trim(p_driver_notes),auth.uid());
  end if;
  return query select v_created.order_id,v_created.order_number,v_created.subtotal_syp,v_created.delivery_fee_syp,v_created.service_fee_syp,v_created.total_syp,v_created.restaurant_phone;
end;
$$;
revoke all on function public.create_customer_whatsapp_order_session23(uuid,text,uuid,jsonb,text,text,text,text) from public,anon;
grant execute on function public.create_customer_whatsapp_order_session23(uuid,text,uuid,jsonb,text,text,text,text) to authenticated;

create or replace function public.create_customer_phone_order_session23(
  p_restaurant_id uuid,
  p_address_id uuid,
  p_route_quote_id uuid,
  p_contact_mode text,
  p_request_description text,
  p_expected_restaurant_amount_syp bigint default 0,
  p_customer_notes text default null,
  p_driver_notes text default null,
  p_general_order_notes text default null
)
returns table(order_id uuid, order_number bigint, delivery_fee_syp bigint, service_fee_syp bigint, total_syp bigint)
language plpgsql security definer set search_path = ''
as $$
declare v_created record; v_general text := nullif(trim(coalesce(p_general_order_notes,'')),'');
begin
  if length(coalesce(p_general_order_notes,'')) > 1500 then
    raise exception 'الملاحظة العامة يجب ألا تتجاوز 1500 حرف' using errcode = '22023';
  end if;
  select * into v_created from public.create_customer_phone_order(
    p_restaurant_id,p_address_id,p_route_quote_id,p_contact_mode,p_request_description,
    p_expected_restaurant_amount_syp,p_customer_notes,p_driver_notes
  );
  update public.orders set general_order_notes=v_general, updated_at=now()
    where id=v_created.order_id and customer_id=auth.uid();
  if not found then raise exception 'تعذر حفظ الملاحظة العامة للطلب' using errcode = '42501'; end if;
  if v_general is not null then
    insert into public.order_note_history(order_id,note_type,note_text,created_by)
    values(v_created.order_id,'general',v_general,auth.uid());
  end if;
  if nullif(trim(coalesce(p_customer_notes,'')),'') is not null then
    insert into public.order_note_history(order_id,note_type,note_text,created_by)
    values(v_created.order_id,'restaurant',trim(p_customer_notes),auth.uid());
  end if;
  if nullif(trim(coalesce(p_driver_notes,'')),'') is not null then
    insert into public.order_note_history(order_id,note_type,note_text,created_by)
    values(v_created.order_id,'driver',trim(p_driver_notes),auth.uid());
  end if;
  return query select v_created.order_id,v_created.order_number,v_created.delivery_fee_syp,v_created.service_fee_syp,v_created.total_syp;
end;
$$;
revoke all on function public.create_customer_phone_order_session23(uuid,uuid,uuid,text,text,bigint,text,text,text) from public,anon;
grant execute on function public.create_customer_phone_order_session23(uuid,uuid,uuid,text,text,bigint,text,text,text) to authenticated;

create or replace function public.create_customer_direct_delivery_order_session23(
  p_quote_id uuid,
  p_pickup_snapshot jsonb,
  p_dropoff_snapshot jsonb,
  p_item_description text,
  p_pickup_contact_name text,
  p_pickup_contact_phone text,
  p_dropoff_contact_name text,
  p_dropoff_contact_phone text,
  p_purchase_required boolean default false,
  p_customer_notes text default null,
  p_driver_notes text default null,
  p_general_order_notes text default null
)
returns table(order_id uuid, order_number bigint, delivery_fee_syp bigint, service_fee_syp bigint, total_syp bigint)
language plpgsql security definer set search_path = ''
as $$
declare v_created record; v_general text := coalesce(nullif(trim(coalesce(p_general_order_notes,'')),''), nullif(trim(coalesce(p_customer_notes,'')),''));
begin
  if length(coalesce(p_general_order_notes,'')) > 1500 or length(coalesce(p_customer_notes,'')) > 1500 then
    raise exception 'الملاحظة العامة يجب ألا تتجاوز 1500 حرف' using errcode = '22023';
  end if;
  select * into v_created from public.create_customer_direct_delivery_order(
    p_quote_id,p_pickup_snapshot,p_dropoff_snapshot,p_item_description,p_pickup_contact_name,
    p_pickup_contact_phone,p_dropoff_contact_name,p_dropoff_contact_phone,p_purchase_required,
    p_customer_notes,p_driver_notes
  );
  update public.orders set general_order_notes=v_general, updated_at=now()
    where id=v_created.order_id and customer_id=auth.uid();
  if not found then raise exception 'تعذر حفظ الملاحظة العامة للطلب' using errcode = '42501'; end if;
  if v_general is not null then
    insert into public.order_note_history(order_id,note_type,note_text,created_by)
    values(v_created.order_id,'general',v_general,auth.uid());
  end if;
  if nullif(trim(coalesce(p_driver_notes,'')),'') is not null then
    insert into public.order_note_history(order_id,note_type,note_text,created_by)
    values(v_created.order_id,'driver',trim(p_driver_notes),auth.uid());
  end if;
  return query select v_created.order_id,v_created.order_number,v_created.delivery_fee_syp,v_created.service_fee_syp,v_created.total_syp;
end;
$$;
revoke all on function public.create_customer_direct_delivery_order_session23(uuid,jsonb,jsonb,text,text,text,text,text,boolean,text,text,text) from public,anon;
grant execute on function public.create_customer_direct_delivery_order_session23(uuid,jsonb,jsonb,text,text,text,text,text,boolean,text,text,text) to authenticated;

comment on table public.order_note_history is
  'Append-only history of general, restaurant-preparation and driver-delivery notes captured when the order is created.';

do $$
begin
  alter publication supabase_realtime add table public.order_note_history;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;
