-- Session 17: electronic restaurant orders with delivery or customer self-pickup.
-- Existing orders remain delivery orders by default for backward compatibility.

alter table public.orders
  add column if not exists fulfillment_type text not null default 'delivery'
  check (fulfillment_type in ('delivery','pickup'));

comment on column public.orders.fulfillment_type is
  'delivery creates a driver dispatch when ready; pickup is collected by the customer and never creates a driver assignment.';

create or replace function public.create_customer_order_with_fulfillment(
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
  total_syp bigint
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_address public.customer_addresses%rowtype;
  v_restaurant public.restaurants%rowtype;
  v_order_id uuid;
  v_order_number bigint;
  v_item jsonb;
  v_product public.products%rowtype;
  v_quantity integer;
  v_option_ids uuid[];
  v_selected jsonb;
  v_options_total bigint;
  v_unit_total bigint;
  v_line_total bigint;
  v_subtotal bigint := 0;
  v_delivery bigint := 0;
  v_service bigint := 0;
  v_total bigint := 0;
  v_commission bigint := 0;
  v_count integer;
  v_group record;
begin
  if v_user_id is null then
    raise exception 'يجب تسجيل الدخول قبل تأكيد الطلب' using errcode = '28000';
  end if;
  if p_fulfillment_type is null or p_fulfillment_type not in ('delivery','pickup') then
    raise exception 'طريقة الاستلام غير صالحة' using errcode = '22023';
  end if;
  if p_payment_method is null or p_payment_method <> 'cash' then
    raise exception 'طريقة الدفع المتاحة حالياً هي الدفع النقدي فقط' using errcode = '22023';
  end if;
  if length(coalesce(p_restaurant_notes,'')) > 1500 or length(coalesce(p_driver_notes,'')) > 1500 then
    raise exception 'ملاحظات الطلب يجب ألا تتجاوز 1500 حرف' using errcode = '22023';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 50 then
    raise exception 'السلة فارغة أو تحتوي على عدد عناصر غير صالح' using errcode = '22023';
  end if;

  select * into v_restaurant
  from public.restaurants r
  where r.id = p_restaurant_id and r.status = 'active'
  for share;
  if not found then
    raise exception 'المطعم غير متاح حالياً' using errcode = 'P0002';
  end if;

  if p_fulfillment_type = 'delivery' then
    select * into v_address
    from public.customer_addresses a
    where a.id = p_address_id and a.customer_id = v_user_id
    for share;
    if not found then
      raise exception 'عنوان التسليم غير موجود ضمن عناوين حسابك' using errcode = 'P0002';
    end if;
    if v_address.location is null or v_restaurant.location is null then
      raise exception 'موقع المطعم أو عنوان التسليم غير محدد' using errcode = '22023';
    end if;
    -- The trusted legacy checkout performs authoritative zone, road quote,
    -- pricing, product-option validation and order snapshot creation.
    return query
      select x.order_id, x.order_number, x.subtotal_syp, x.delivery_fee_syp,
             x.service_fee_syp, x.total_syp
      from public.create_customer_order_with_notes(
        p_restaurant_id, p_address_id, p_items,
        p_restaurant_notes, p_driver_notes, p_payment_method
      ) x;
    return;
  end if;

  -- Pickup: no customer delivery address, delivery location, delivery fee,
  -- service fee or driver dispatch is required or created.
  for v_item in select value from jsonb_array_elements(p_items) loop
    if not (v_item ? 'product_id') or not (v_item ? 'quantity') then
      raise exception 'عنصر سلة غير صالح' using errcode = '22023';
    end if;
    v_quantity := (v_item->>'quantity')::integer;
    if v_quantity < 1 or v_quantity > 100 then
      raise exception 'كمية المنتج غير صالحة' using errcode = '22023';
    end if;
    select * into v_product
    from public.products p
    where p.id = (v_item->>'product_id')::uuid
      and p.restaurant_id = p_restaurant_id and p.is_available
    for share;
    if not found then
      raise exception 'أحد المنتجات لم يعد متاحاً' using errcode = '22023';
    end if;
    v_option_ids := array(
      select jsonb_array_elements_text(coalesce(v_item->'option_value_ids','[]'::jsonb))::uuid
    );
    if cardinality(v_option_ids) <> (
      select count(distinct x) from unnest(v_option_ids) x
    ) then
      raise exception 'تم تكرار أحد الخيارات' using errcode = '22023';
    end if;
    if exists (
      select 1 from unnest(v_option_ids) x
      where not exists (
        select 1 from public.product_option_values ov
        join public.product_options po on po.id = ov.option_id
        where ov.id = x and ov.is_available and po.product_id = v_product.id
      )
    ) then
      raise exception 'أحد الخيارات المحددة غير صالح لهذا المنتج' using errcode = '22023';
    end if;
    for v_group in
      select po.id, po.name, po.is_required, po.min_selections, po.max_selections
      from public.product_options po where po.product_id = v_product.id
    loop
      select count(*) into v_count
      from public.product_option_values ov
      where ov.option_id = v_group.id and ov.id = any(v_option_ids) and ov.is_available;
      if v_count < v_group.min_selections
         or (v_group.is_required and v_count = 0)
         or v_count > v_group.max_selections then
        raise exception 'خيارات المنتج غير مكتملة: %', v_group.name using errcode = '22023';
      end if;
    end loop;
    select coalesce(sum(ov.price_delta_minor),0)
      into v_options_total
    from public.product_option_values ov where ov.id = any(v_option_ids);
    v_subtotal := v_subtotal + (v_product.price_minor + v_options_total) * v_quantity;
  end loop;

  if v_subtotal < v_restaurant.minimum_order_minor then
    raise exception 'الحد الأدنى للطلب هو % ل.س', v_restaurant.minimum_order_minor using errcode = '22023';
  end if;
  v_total := v_subtotal;
  v_commission := round(v_subtotal * v_restaurant.commission_basis_points / 10000.0)::bigint;

  insert into public.orders(
    customer_id, restaurant_id, address_id, delivery_address_snapshot, delivery_location,
    fulfillment_type, payment_method, currency_code, subtotal_minor, delivery_fee_minor,
    service_fee_minor, total_minor, restaurant_commission_minor, customer_notes,
    restaurant_notes, driver_notes, status
  ) values (
    v_user_id, p_restaurant_id, null,
    jsonb_build_object('fulfillment_type','pickup','label','استلام ذاتي'),
    null, 'pickup', p_payment_method, 'SYP', v_subtotal, 0, 0, v_total,
    v_commission, nullif(trim(coalesce(p_restaurant_notes,'')), ''),
    nullif(trim(coalesce(p_restaurant_notes,'')), ''),
    nullif(trim(coalesce(p_driver_notes,'')), ''), 'placed'
  )
  returning id, orders.order_number into v_order_id, v_order_number;

  for v_item in select value from jsonb_array_elements(p_items) loop
    select * into v_product from public.products
      where id = (v_item->>'product_id')::uuid and restaurant_id = p_restaurant_id;
    v_quantity := (v_item->>'quantity')::integer;
    v_option_ids := array(
      select jsonb_array_elements_text(coalesce(v_item->'option_value_ids','[]'::jsonb))::uuid
    );
    select coalesce(sum(ov.price_delta_minor),0),
      coalesce(jsonb_agg(jsonb_build_object(
        'id',ov.id,'name',ov.name,'price_syp',ov.price_delta_minor
      ) order by ov.name), '[]'::jsonb)
      into v_options_total, v_selected
    from public.product_option_values ov where ov.id = any(v_option_ids);
    v_unit_total := v_product.price_minor + v_options_total;
    v_line_total := v_unit_total * v_quantity;
    insert into public.order_items(
      order_id, product_id, product_name_snapshot, unit_price_minor,
      quantity, line_total_minor, selected_options
    ) values (
      v_order_id, v_product.id, v_product.name, v_unit_total,
      v_quantity, v_line_total, v_selected
    );
  end loop;

  return query select v_order_id, v_order_number, v_subtotal, v_delivery, v_service, v_total;
end;
$$;

revoke all on function public.create_customer_order_with_fulfillment(uuid,text,uuid,jsonb,text,text,text)
  from public, anon;
grant execute on function public.create_customer_order_with_fulfillment(uuid,text,uuid,jsonb,text,text,text)
  to authenticated;

-- Ready pickup orders must never enter the driver dispatch queue.
create or replace function public.enqueue_ready_order_for_dispatch()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.fulfillment_type = 'pickup' then
    update public.delivery_dispatches
      set status = 'cancelled', last_error = 'self_pickup_order'
      where order_id = new.id and status <> 'assigned';
    return new;
  end if;

  if new.fulfillment_type = 'delivery'
     and new.status = 'ready'
     and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    insert into public.delivery_dispatches(order_id, status, next_attempt_at)
    values (new.id, 'pending', now())
    on conflict (order_id) do update
      set status = case when public.delivery_dispatches.status in ('cancelled','exhausted') then 'pending'
                        else public.delivery_dispatches.status end,
          next_attempt_at = case when public.delivery_dispatches.status in ('cancelled','exhausted') then now()
                                 else public.delivery_dispatches.next_attempt_at end,
          last_error = case when public.delivery_dispatches.status in ('cancelled','exhausted') then null
                            else public.delivery_dispatches.last_error end;
  elsif new.status in ('cancelled','failed') then
    update public.delivery_assignments set status = 'cancelled'
      where order_id = new.id and status = 'offered';
    update public.delivery_dispatches set status = 'cancelled', last_error = 'order_' || new.status
      where order_id = new.id and status <> 'assigned';
  end if;
  return new;
end;
$$;

-- Defense in depth: due-order scans and offer creation both exclude pickup orders.
create or replace function public.dispatch_get_due_orders(p_limit integer default 25)
returns table(order_id uuid, order_number bigint, restaurant_id uuid, restaurant_name text,
              pickup_latitude double precision, pickup_longitude double precision,
              delivery_latitude double precision, delivery_longitude double precision,
              dispatch_cycle integer, attempt_count integer)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_limit < 1 or p_limit > 100 then raise exception 'Invalid batch size' using errcode = '22023'; end if;
  return query
  select o.id, o.order_number, r.id, r.name,
         extensions.st_y(r.location::extensions.geometry),
         extensions.st_x(r.location::extensions.geometry),
         extensions.st_y(o.delivery_location::extensions.geometry),
         extensions.st_x(o.delivery_location::extensions.geometry),
         d.dispatch_cycle, d.attempt_count
  from public.delivery_dispatches d
  join public.orders o on o.id = d.order_id
  join public.restaurants r on r.id = o.restaurant_id
  where d.status = 'pending' and d.next_attempt_at <= now()
    and o.status = 'ready' and o.fulfillment_type = 'delivery'
    and not exists (select 1 from public.delivery_assignments a
                    where a.order_id = o.id and a.status in ('offered','accepted'))
  order by d.next_attempt_at, d.created_at
  limit p_limit;
end;
$$;

-- An additional server-side guard prevents a service-role dispatch worker from
-- accidentally creating a driver offer for a self-pickup order.
create or replace function public.dispatch_offer_driver(
  p_order_id uuid,
  p_driver_id uuid,
  p_eta_seconds integer,
  p_route_distance_meters integer,
  p_response_window_seconds integer default 45,
  p_location_max_age_seconds integer default 180
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_driver public.drivers%rowtype;
  v_dispatch public.delivery_dispatches%rowtype;
  v_zone_id uuid;
  v_assignment_id uuid;
  v_latest_location timestamptz;
begin
  if p_eta_seconds < 0 or p_eta_seconds > 86400 or p_route_distance_meters < 0
     or p_response_window_seconds < 15 or p_response_window_seconds > 180
     or p_location_max_age_seconds < 30 or p_location_max_age_seconds > 900 then
    raise exception 'Invalid dispatch parameters' using errcode = '22023';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.status <> 'ready' or v_order.fulfillment_type <> 'delivery' then
    return jsonb_build_object('ok', false, 'reason', 'order_not_dispatchable');
  end if;

  select * into v_dispatch from public.delivery_dispatches where order_id = p_order_id for update;
  if not found or v_dispatch.status <> 'pending' or v_dispatch.next_attempt_at > now() then
    return jsonb_build_object('ok', false, 'reason', 'dispatch_not_due');
  end if;
  if exists (select 1 from public.delivery_assignments where order_id = p_order_id and status in ('offered','accepted')) then
    return jsonb_build_object('ok', false, 'reason', 'order_already_has_active_assignment');
  end if;

  select z.id into v_zone_id
  from public.delivery_zones z
  join public.restaurants r on r.id = v_order.restaurant_id
  where z.is_active and z.boundary is not null and r.location is not null
    and extensions.st_covers(z.boundary::extensions.geometry, v_order.delivery_location::extensions.geometry)
    and extensions.st_covers(z.boundary::extensions.geometry, r.location::extensions.geometry)
  order by z.name limit 1;
  if v_zone_id is null then
    update public.delivery_dispatches set last_error = 'no_active_delivery_zone', next_attempt_at = now() + interval '2 minutes'
      where order_id = p_order_id;
    return jsonb_build_object('ok', false, 'reason', 'no_active_delivery_zone');
  end if;

  select * into v_driver from public.drivers where id = p_driver_id for update;
  if not found or v_driver.approval_status <> 'approved' or v_driver.availability_status <> 'available'
     or v_driver.service_zone_id is distinct from v_zone_id
     or not exists (select 1 from public.profiles p where p.id = v_driver.user_id and p.is_active) then
    return jsonb_build_object('ok', false, 'reason', 'driver_not_eligible');
  end if;

  select dl.received_at into v_latest_location
  from public.driver_locations dl where dl.driver_id = p_driver_id
  order by dl.received_at desc, dl.id desc limit 1;
  if v_latest_location is null or v_latest_location < now() - make_interval(secs => p_location_max_age_seconds)
     or v_latest_location > now() + interval '30 seconds' then
    return jsonb_build_object('ok', false, 'reason', 'driver_location_stale');
  end if;

  if exists (select 1 from public.delivery_assignments a where a.driver_id = p_driver_id and a.status in ('offered','accepted')) then
    return jsonb_build_object('ok', false, 'reason', 'driver_has_active_assignment');
  end if;
  if exists (
    select 1 from public.delivery_assignments a
    where a.order_id = p_order_id and a.driver_id = p_driver_id
      and coalesce((a.dispatch_metadata->>'cycle')::integer, 1) = v_dispatch.dispatch_cycle
  ) then
    return jsonb_build_object('ok', false, 'reason', 'driver_already_tried_in_cycle');
  end if;

  insert into public.delivery_assignments(
    order_id, driver_id, status, response_deadline, dispatch_rank, dispatch_metadata
  ) values (
    p_order_id, p_driver_id, 'offered', now() + make_interval(secs => p_response_window_seconds),
    v_dispatch.attempt_count + 1,
    jsonb_build_object('source','automatic_dispatch','cycle',v_dispatch.dispatch_cycle,
      'route_eta_seconds',p_eta_seconds,'route_distance_meters',p_route_distance_meters,
      'driver_location_received_at',v_latest_location)
  ) returning id into v_assignment_id;

  update public.delivery_dispatches
  set status = 'offered', attempt_count = attempt_count + 1,
      attempted_driver_ids = array_append(attempted_driver_ids, p_driver_id),
      last_attempt_at = now(), last_error = null
  where order_id = p_order_id;

  return jsonb_build_object('ok', true, 'assignment_id', v_assignment_id,
    'driver_id', p_driver_id, 'response_deadline', now() + make_interval(secs => p_response_window_seconds));
exception when unique_violation then
  return jsonb_build_object('ok', false, 'reason', 'concurrent_assignment_conflict');
end;
$$;

revoke all on function public.create_customer_order_with_fulfillment(uuid,text,uuid,jsonb,text,text,text)
  from public, anon;
grant execute on function public.create_customer_order_with_fulfillment(uuid,text,uuid,jsonb,text,text,text)
  to authenticated;
revoke all on function public.dispatch_get_due_orders(integer) from public, anon, authenticated;
revoke all on function public.dispatch_offer_driver(uuid,uuid,integer,integer,integer,integer) from public, anon, authenticated;
grant execute on function public.dispatch_get_due_orders(integer) to service_role;
grant execute on function public.dispatch_offer_driver(uuid,uuid,integer,integer,integer,integer) to service_role;

comment on function public.create_customer_order_with_fulfillment(uuid,text,uuid,jsonb,text,text,text) is
  'Creates an electronic restaurant order for delivery or customer pickup. Pickup has no address, delivery fees, or driver dispatch.';


-- Keep the customer tracking RPC compatible with databases where Session 15
-- was already applied before this fulfillment column existed.
create or replace function public.get_customer_order_tracking(p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_restaurant public.restaurants%rowtype;
  v_result jsonb;
  v_items jsonb;
  v_history jsonb;
  v_assignment jsonb;
begin
  if auth.uid() is null then
    raise exception 'يجب تسجيل الدخول أولاً' using errcode = '28000';
  end if;
  select * into v_order from public.orders
  where id = p_order_id and customer_id = auth.uid();
  if not found then
    raise exception 'الطلب غير موجود أو لا تملك صلاحية الاطلاع عليه' using errcode = '42501';
  end if;
  select * into v_restaurant from public.restaurants where id = v_order.restaurant_id;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', oi.id, 'product_name', oi.product_name_snapshot, 'quantity', oi.quantity,
    'unit_price_syp', oi.unit_price_minor, 'line_total_syp', oi.line_total_minor,
    'selected_options', oi.selected_options
  ) order by oi.created_at, oi.id), '[]'::jsonb)
  into v_items from public.order_items oi where oi.order_id = v_order.id;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', h.id, 'old_status', h.old_status, 'new_status', h.new_status,
    'note', h.note, 'created_at', h.created_at
  ) order by h.created_at, h.id), '[]'::jsonb)
  into v_history from public.order_status_history h where h.order_id = v_order.id;
  select jsonb_build_object(
    'assignment_status', a.status, 'assigned_at', a.assigned_at,
    'accepted_at', a.responded_at, 'completed_at', a.completed_at
  ) into v_assignment
  from public.delivery_assignments a
  where a.order_id = v_order.id order by a.created_at desc limit 1;

  v_result := jsonb_build_object(
    'id', v_order.id, 'order_number', v_order.order_number, 'status', v_order.status,
    'fulfillment_type', v_order.fulfillment_type,
    'payment_method', v_order.payment_method, 'payment_status', v_order.payment_status,
    'currency_code', v_order.currency_code, 'subtotal_syp', v_order.subtotal_minor,
    'discount_syp', v_order.discount_minor, 'delivery_fee_syp', v_order.delivery_fee_minor,
    'service_fee_syp', v_order.service_fee_minor, 'total_syp', v_order.total_minor,
    'customer_notes', v_order.customer_notes, 'restaurant_notes', v_order.restaurant_notes,
    'driver_notes', v_order.driver_notes, 'delivery_address', v_order.delivery_address_snapshot,
    'placed_at', v_order.placed_at, 'confirmed_at', v_order.confirmed_at,
    'ready_at', v_order.ready_at, 'delivered_at', v_order.delivered_at,
    'cancelled_at', v_order.cancelled_at, 'updated_at', v_order.updated_at,
    'restaurant', jsonb_build_object(
      'id', v_restaurant.id, 'name', v_restaurant.name, 'phone', v_restaurant.phone,
      'address_line', v_restaurant.address_line, 'city', v_restaurant.city
    ),
    'items', v_items, 'status_history', v_history,
    'delivery_assignment', coalesce(v_assignment, 'null'::jsonb)
  );
  return v_result;
end;
$$;
revoke all on function public.get_customer_order_tracking(uuid) from public, anon;
grant execute on function public.get_customer_order_tracking(uuid) to authenticated;

-- Defense in depth: no delivery assignment may ever be attached to a pickup order.
create or replace function public.reject_pickup_delivery_assignment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.orders o
    where o.id = new.order_id and o.fulfillment_type = 'pickup'
  ) then
    raise exception 'الطلب مخصص للاستلام الذاتي ولا يقبل مهمة سائق' using errcode = '22023';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_reject_pickup_delivery_assignment on public.delivery_assignments;
create trigger trg_reject_pickup_delivery_assignment
before insert or update of order_id on public.delivery_assignments
for each row execute function public.reject_pickup_delivery_assignment();


-- Fulfillment mode is immutable after order creation; changing it mid-flow
-- could otherwise turn a pickup order into an unintended driver job.
create or replace function public.prevent_order_fulfillment_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.fulfillment_type is distinct from old.fulfillment_type then
    raise exception 'لا يمكن تغيير طريقة الاستلام بعد إنشاء الطلب' using errcode = '22023';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_prevent_order_fulfillment_change on public.orders;
create trigger trg_prevent_order_fulfillment_change
before update of fulfillment_type on public.orders
for each row execute function public.prevent_order_fulfillment_change();
