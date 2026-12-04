-- Session 08: driver availability, delivery offers, acceptance and delivery progress.
-- All customer-facing money remains whole Syrian pounds (SYP).

-- Offers created after this migration receive a bounded response window by default.
alter table public.delivery_assignments
  alter column response_deadline set default (now() + interval '45 seconds');

create index if not exists delivery_assignments_driver_active_idx
  on public.delivery_assignments(driver_id, status, response_deadline)
  where status in ('offered','accepted');

-- Drivers may read their own driver row, but all state changes go through trusted RPCs.
-- No client-side UPDATE policy is added for drivers or delivery_assignments.

create or replace function public.driver_set_availability(p_available boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_driver public.drivers%rowtype;
  v_active_assignment uuid;
begin
  if auth.uid() is null then
    raise exception 'يجب تسجيل الدخول أولاً' using errcode = '28000';
  end if;

  select * into v_driver
  from public.drivers
  where user_id = auth.uid()
  for update;

  if not found then
    raise exception 'لا يوجد حساب سائق مرتبط بهذا المستخدم' using errcode = 'P0002';
  end if;

  if v_driver.approval_status <> 'approved' then
    raise exception 'حساب السائق غير معتمد من الإدارة' using errcode = '42501';
  end if;

  select da.id into v_active_assignment
  from public.delivery_assignments da
  where da.driver_id = v_driver.id and da.status = 'accepted'
  order by da.assigned_at desc nulls last, da.created_at desc
  limit 1;

  if v_active_assignment is not null then
    update public.drivers
      set availability_status = 'busy', updated_at = now()
      where id = v_driver.id;
    return jsonb_build_object(
      'ok', true,
      'availability_status', 'busy',
      'active_assignment_id', v_active_assignment
    );
  end if;

  update public.drivers
    set availability_status = case when p_available then 'available' else 'paused' end,
        updated_at = now()
    where id = v_driver.id
    returning * into v_driver;

  return jsonb_build_object(
    'ok', true,
    'availability_status', v_driver.availability_status
  );
end;
$$;

revoke all on function public.driver_set_availability(boolean) from public;
grant execute on function public.driver_set_availability(boolean) to authenticated;

create or replace function public.driver_respond_to_assignment(
  p_assignment_id uuid,
  p_accept boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_driver public.drivers%rowtype;
  v_assignment public.delivery_assignments%rowtype;
  v_order public.orders%rowtype;
  v_other_active uuid;
begin
  if auth.uid() is null then
    raise exception 'يجب تسجيل الدخول أولاً' using errcode = '28000';
  end if;

  -- Lock the driver first so two simultaneous offers cannot both be accepted.
  select * into v_driver
  from public.drivers
  where user_id = auth.uid()
  for update;

  if not found or v_driver.approval_status <> 'approved' then
    raise exception 'حساب السائق غير موجود أو غير معتمد' using errcode = '42501';
  end if;

  select * into v_assignment
  from public.delivery_assignments
  where id = p_assignment_id and driver_id = v_driver.id
  for update;

  if not found then
    raise exception 'عرض التوصيل غير موجود أو لا يخص حسابك' using errcode = 'P0002';
  end if;

  if v_assignment.status <> 'offered' then
    raise exception 'تمت معالجة هذا العرض مسبقاً' using errcode = '22023';
  end if;

  if v_assignment.response_deadline is not null and v_assignment.response_deadline <= now() then
    update public.delivery_assignments
      set status = 'expired', responded_at = now()
      where id = v_assignment.id;
    return jsonb_build_object('ok', false, 'status', 'expired', 'message', 'انتهت مهلة قبول الطلب');
  end if;

  if not p_accept then
    update public.delivery_assignments
      set status = 'rejected', responded_at = now()
      where id = v_assignment.id;
    return jsonb_build_object('ok', true, 'status', 'rejected');
  end if;

  if v_driver.availability_status <> 'available' then
    raise exception 'يجب أن تكون متاحاً لاستقبال الطلبات' using errcode = '55000';
  end if;

  select da.id into v_other_active
  from public.delivery_assignments da
  where da.driver_id = v_driver.id
    and da.status = 'accepted'
    and da.id <> v_assignment.id
  limit 1;

  if v_other_active is not null then
    raise exception 'لديك مهمة توصيل نشطة بالفعل' using errcode = '23505';
  end if;

  select * into v_order
  from public.orders
  where id = v_assignment.order_id
  for update;

  if not found then
    raise exception 'الطلب المرتبط بالعرض غير موجود' using errcode = 'P0002';
  end if;

  if v_order.status <> 'ready' then
    raise exception 'لا يمكن قبول الطلب قبل أن يصبح جاهزاً للاستلام' using errcode = '22023';
  end if;

  update public.delivery_assignments
    set status = 'accepted',
        responded_at = now(),
        assigned_at = now()
    where id = v_assignment.id;

  update public.orders
    set status = 'assigned', updated_at = now()
    where id = v_order.id;

  update public.drivers
    set availability_status = 'busy', updated_at = now()
    where id = v_driver.id;

  return jsonb_build_object(
    'ok', true,
    'status', 'accepted',
    'assignment_id', v_assignment.id,
    'order_id', v_order.id
  );
end;
$$;

revoke all on function public.driver_respond_to_assignment(uuid,boolean) from public;
grant execute on function public.driver_respond_to_assignment(uuid,boolean) to authenticated;

create or replace function public.driver_update_delivery_status(
  p_assignment_id uuid,
  p_new_status text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_driver public.drivers%rowtype;
  v_assignment public.delivery_assignments%rowtype;
  v_order public.orders%rowtype;
  v_valid boolean := false;
begin
  if auth.uid() is null then
    raise exception 'يجب تسجيل الدخول أولاً' using errcode = '28000';
  end if;

  select * into v_driver
  from public.drivers
  where user_id = auth.uid()
  for update;

  if not found or v_driver.approval_status <> 'approved' then
    raise exception 'حساب السائق غير موجود أو غير معتمد' using errcode = '42501';
  end if;

  select * into v_assignment
  from public.delivery_assignments
  where id = p_assignment_id
    and driver_id = v_driver.id
    and status = 'accepted'
  for update;

  if not found then
    raise exception 'لا توجد مهمة نشطة مرتبطة بحسابك' using errcode = 'P0002';
  end if;

  select * into v_order
  from public.orders
  where id = v_assignment.order_id
  for update;

  if not found then
    raise exception 'الطلب غير موجود' using errcode = 'P0002';
  end if;

  v_valid := (
    (v_order.status = 'assigned' and p_new_status = 'picked_up')
    or (v_order.status = 'picked_up' and p_new_status = 'on_the_way')
    or (v_order.status = 'on_the_way' and p_new_status = 'delivered')
  );

  if not v_valid then
    raise exception 'تحديث حالة التوصيل غير متسلسل أو غير مسموح' using errcode = '22023';
  end if;

  update public.orders
    set status = p_new_status,
        delivered_at = case when p_new_status = 'delivered' then now() else delivered_at end,
        updated_at = now()
    where id = v_order.id;

  if p_new_status = 'delivered' then
    update public.delivery_assignments
      set status = 'completed', completed_at = now()
      where id = v_assignment.id;

    update public.drivers
      set availability_status = 'available', updated_at = now()
      where id = v_driver.id;
  end if;

  return jsonb_build_object(
    'ok', true,
    'status', p_new_status,
    'assignment_id', v_assignment.id,
    'order_id', v_order.id
  );
end;
$$;

revoke all on function public.driver_update_delivery_status(uuid,text) from public;
grant execute on function public.driver_update_delivery_status(uuid,text) to authenticated;

comment on function public.driver_set_availability(boolean) is
  'Approved drivers can pause or enable receiving offers. Active accepted assignments keep the driver busy.';
comment on function public.driver_respond_to_assignment(uuid,boolean) is
  'Allows only the assigned approved driver to accept or reject an unexpired offer; serializes acceptance per driver and moves the order to assigned.';
comment on function public.driver_update_delivery_status(uuid,text) is
  'Allows the currently assigned driver to move an accepted delivery through assigned, picked_up, on_the_way and delivered in order.';
