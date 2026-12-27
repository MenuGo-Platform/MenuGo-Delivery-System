-- Session 15: unified customer order tracking details and timeline.
-- The RPC exposes only the authenticated customer's own order and returns
-- snapshots/history without exposing unrelated customer, driver, or staff data.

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

  select * into v_order
  from public.orders
  where id = p_order_id
    and customer_id = auth.uid();

  if not found then
    raise exception 'الطلب غير موجود أو لا تملك صلاحية الاطلاع عليه' using errcode = '42501';
  end if;

  select * into v_restaurant
  from public.restaurants
  where id = v_order.restaurant_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', oi.id,
    'product_name', oi.product_name_snapshot,
    'quantity', oi.quantity,
    'unit_price_syp', oi.unit_price_minor,
    'line_total_syp', oi.line_total_minor,
    'selected_options', oi.selected_options
  ) order by oi.created_at, oi.id), '[]'::jsonb)
  into v_items
  from public.order_items oi
  where oi.order_id = v_order.id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', h.id,
    'old_status', h.old_status,
    'new_status', h.new_status,
    'note', h.note,
    'created_at', h.created_at
  ) order by h.created_at, h.id), '[]'::jsonb)
  into v_history
  from public.order_status_history h
  where h.order_id = v_order.id;

  select jsonb_build_object(
    'assignment_status', a.status,
    'assigned_at', a.assigned_at,
    'accepted_at', a.responded_at,
    'completed_at', a.completed_at
  )
  into v_assignment
  from public.delivery_assignments a
  where a.order_id = v_order.id
  order by a.created_at desc
  limit 1;

  v_result := jsonb_build_object(
    'id', v_order.id,
    'order_number', v_order.order_number,
    'status', v_order.status,
    'fulfillment_type', v_order.fulfillment_type,
    'payment_method', v_order.payment_method,
    'payment_status', v_order.payment_status,
    'currency_code', v_order.currency_code,
    'subtotal_syp', v_order.subtotal_minor,
    'discount_syp', v_order.discount_minor,
    'delivery_fee_syp', v_order.delivery_fee_minor,
    'service_fee_syp', v_order.service_fee_minor,
    'total_syp', v_order.total_minor,
    'customer_notes', v_order.customer_notes,
    'restaurant_notes', v_order.restaurant_notes,
    'driver_notes', v_order.driver_notes,
    'delivery_address', v_order.delivery_address_snapshot,
    'placed_at', v_order.placed_at,
    'confirmed_at', v_order.confirmed_at,
    'ready_at', v_order.ready_at,
    'delivered_at', v_order.delivered_at,
    'cancelled_at', v_order.cancelled_at,
    'updated_at', v_order.updated_at,
    'restaurant', jsonb_build_object(
      'id', v_restaurant.id,
      'name', v_restaurant.name,
      'phone', v_restaurant.phone,
      'address_line', v_restaurant.address_line,
      'city', v_restaurant.city
    ),
    'items', v_items,
    'status_history', v_history,
    'delivery_assignment', coalesce(v_assignment, 'null'::jsonb)
  );

  return v_result;
end;
$$;

revoke all on function public.get_customer_order_tracking(uuid) from public, anon;
grant execute on function public.get_customer_order_tracking(uuid) to authenticated;

comment on function public.get_customer_order_tracking(uuid) is
  'Returns one customer''s complete order tracking view: restaurant, item snapshots, Syrian-pound totals, delivery address snapshot, workflow timestamps and status history.';

-- Realtime updates refresh the tracking page when the order or its timeline changes.
do $$ begin
  alter publication supabase_realtime add table public.orders;
exception when duplicate_object then null;
end $$;
do $$ begin
  alter publication supabase_realtime add table public.order_items;
exception when duplicate_object then null;
end $$;
do $$ begin
  alter publication supabase_realtime add table public.order_status_history;
exception when duplicate_object then null;
end $$;
