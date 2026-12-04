-- Session 14: private, audited phone exchange for an active accepted delivery.
-- Phone numbers are returned only through this SECURITY DEFINER RPC; no table
-- grants or broad SELECT policies are added.
create or replace function public.get_active_order_contact(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_assignment public.delivery_assignments%rowtype;
  v_driver_user_id uuid;
  v_vehicle_id uuid;
  v_customer public.profiles%rowtype;
  v_driver public.profiles%rowtype;
  v_vehicle public.vehicles%rowtype;
  v_is_customer boolean := false;
  v_is_driver boolean := false;
  v_is_staff boolean := false;
  v_result jsonb;
begin
  if auth.uid() is null then
    raise exception 'يجب تسجيل الدخول أولاً' using errcode = '28000';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for share;

  if not found then
    raise exception 'الطلب غير موجود' using errcode = 'P0002';
  end if;

  select * into v_assignment
  from public.delivery_assignments
  where order_id = p_order_id
    and status = 'accepted'
  order by assigned_at desc nulls last, created_at desc
  limit 1
  for share;

  -- Contact is available only while both assignment and delivery are active.
  if not found or v_order.status not in ('assigned','picked_up','on_the_way') then
    return jsonb_build_object('available', false, 'reason', 'delivery_not_active');
  end if;

  select d.user_id, d.vehicle_id
    into v_driver_user_id, v_vehicle_id
  from public.drivers d
  where d.id = v_assignment.driver_id
    and d.approval_status = 'approved'
    and d.employment_status = 'active';

  if v_driver_user_id is null then
    return jsonb_build_object('available', false, 'reason', 'driver_not_active');
  end if;

  v_is_customer := (auth.uid() = v_order.customer_id);
  v_is_driver := exists (
    select 1 from public.drivers d
    where d.id = v_assignment.driver_id and d.user_id = auth.uid()
  );
  v_is_staff := public.is_company_staff();

  if not (v_is_customer or v_is_driver or v_is_staff) then
    raise exception 'غير مصرح بالوصول إلى معلومات الاتصال لهذا الطلب' using errcode = '42501';
  end if;

  select * into v_customer from public.profiles where id = v_order.customer_id;
  select * into v_driver from public.profiles where id = v_driver_user_id;

  if v_vehicle_id is not null then
    select * into v_vehicle from public.vehicles where id = v_vehicle_id;
  end if;

  v_result := jsonb_build_object(
    'available', true,
    'assignment_id', v_assignment.id,
    'order_id', v_order.id,
    'order_status', v_order.status,
    'active_until_delivery', true
  );

  if v_is_customer or v_is_staff then
    v_result := v_result || jsonb_build_object(
      'driver', jsonb_build_object(
        'name', v_driver.full_name,
        'phone', v_driver.phone,
        'avatar_url', v_driver.avatar_url,
        'vehicle_type', v_vehicle.vehicle_type,
        'vehicle_make', v_vehicle.make,
        'vehicle_model', v_vehicle.model,
        'vehicle_color', v_vehicle.color
      )
    );
  end if;

  if v_is_driver or v_is_staff then
    v_result := v_result || jsonb_build_object(
      'customer', jsonb_build_object(
        'name', v_customer.full_name,
        'phone', v_customer.phone
      )
    );
  end if;

  insert into public.audit_logs(actor_user_id, action, entity_table, entity_id, after_data)
  values (
    auth.uid(),
    case
      when v_is_staff then 'active_order_contact_viewed_by_staff'
      when v_is_customer then 'driver_contact_viewed_by_customer'
      else 'customer_contact_viewed_by_driver'
    end,
    'orders',
    v_order.id::text,
    jsonb_build_object(
      'assignment_id', v_assignment.id,
      'viewer_role', case when v_is_staff then 'staff' when v_is_customer then 'customer' else 'driver' end,
      'contact_fields_returned', case
        when v_is_staff then jsonb_build_array('customer.phone','driver.phone')
        when v_is_customer then jsonb_build_array('driver.phone')
        else jsonb_build_array('customer.phone')
      end
    )
  );

  return v_result;
end;
$$;

revoke all on function public.get_active_order_contact(uuid) from public, anon;
grant execute on function public.get_active_order_contact(uuid) to authenticated;

comment on function public.get_active_order_contact(uuid) is
  'Returns the opposite party phone only to the customer, assigned driver, or authorized company staff while an accepted delivery is active; every successful access is audited.';
