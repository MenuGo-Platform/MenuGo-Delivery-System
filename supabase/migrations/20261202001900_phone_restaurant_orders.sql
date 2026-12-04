-- Session 19: phone-assisted restaurant orders (customer-called and driver-calls).
-- All monetary values are whole Syrian pounds (SYP).

alter table public.orders drop constraint if exists orders_order_channel_check;
alter table public.orders add constraint orders_order_channel_check
  check (order_channel in ('platform','whatsapp','phone'));

create table if not exists public.phone_order_details (
  order_id uuid primary key references public.orders(id) on delete restrict,
  contact_mode text not null check (contact_mode in ('customer_called','driver_calls')),
  request_description text not null check (length(trim(request_description)) between 3 and 3000),
  expected_restaurant_amount_syp bigint not null default 0 check (expected_restaurant_amount_syp >= 0),
  quoted_restaurant_amount_syp bigint check (quoted_restaurant_amount_syp is null or quoted_restaurant_amount_syp >= 0),
  customer_approved_amount_syp bigint check (customer_approved_amount_syp is null or customer_approved_amount_syp >= 0),
  approval_status text not null default 'not_required'
    check (approval_status in ('not_required','awaiting_customer','approved','rejected')),
  workflow_status text not null default 'created'
    check (workflow_status in ('created','awaiting_driver_call','awaiting_customer_approval','approved_to_purchase','purchased','cancelled')),
  restaurant_availability text not null default 'unknown'
    check (restaurant_availability in ('unknown','available','unavailable')),
  restaurant_phone_snapshot text,
  customer_notes text,
  driver_notes text,
  quoted_by_driver_id uuid references public.drivers(id) on delete set null,
  quoted_at timestamptz,
  customer_responded_at timestamptz,
  purchased_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists phone_order_details_status_idx
  on public.phone_order_details(workflow_status, created_at desc);

alter table public.phone_order_details enable row level security;
drop policy if exists phone_order_details_customer_read on public.phone_order_details;
create policy phone_order_details_customer_read on public.phone_order_details
  for select to authenticated using (exists (
    select 1 from public.orders o where o.id=order_id and o.customer_id=auth.uid()
  ));
drop policy if exists phone_order_details_driver_read on public.phone_order_details;
create policy phone_order_details_driver_read on public.phone_order_details
  for select to authenticated using (exists (
    select 1 from public.delivery_assignments a
    join public.drivers d on d.id=a.driver_id
    where a.order_id=phone_order_details.order_id and d.user_id=auth.uid()
      and a.status in ('offered','accepted')
  ));
drop policy if exists phone_order_details_restaurant_read on public.phone_order_details;
create policy phone_order_details_restaurant_read on public.phone_order_details
  for select to authenticated using (exists (
    select 1 from public.orders o where o.id=order_id and public.can_manage_restaurant(o.restaurant_id)
  ));
drop policy if exists phone_order_details_staff_read on public.phone_order_details;
create policy phone_order_details_staff_read on public.phone_order_details
  for select to authenticated using (public.is_company_staff());
revoke insert, update, delete on public.phone_order_details from anon, authenticated;
grant select on public.phone_order_details to authenticated;

create table if not exists public.phone_order_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders(id) on delete restrict,
  event_type text not null check (event_type in (
    'created','driver_quote_submitted','customer_approved','customer_rejected','purchased','restaurant_unavailable'
  )),
  actor_user_id uuid references public.profiles(id) on delete set null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.phone_order_events enable row level security;
create index if not exists phone_order_events_order_idx on public.phone_order_events(order_id,created_at);
drop policy if exists phone_order_events_customer_read on public.phone_order_events;
create policy phone_order_events_customer_read on public.phone_order_events for select to authenticated
using (exists(select 1 from public.orders o where o.id=order_id and o.customer_id=auth.uid()));
drop policy if exists phone_order_events_staff_read on public.phone_order_events;
create policy phone_order_events_staff_read on public.phone_order_events for select to authenticated using(public.is_company_staff());
drop policy if exists phone_order_events_restaurant_read on public.phone_order_events;
create policy phone_order_events_restaurant_read on public.phone_order_events for select to authenticated
using(exists(select 1 from public.orders o where o.id=order_id and public.can_manage_restaurant(o.restaurant_id)));
drop policy if exists phone_order_events_driver_read on public.phone_order_events;
create policy phone_order_events_driver_read on public.phone_order_events for select to authenticated
using(exists(select 1 from public.delivery_assignments a join public.drivers d on d.id=a.driver_id
 where a.order_id=phone_order_events.order_id and d.user_id=auth.uid() and a.status in ('offered','accepted')));
revoke insert, update, delete on public.phone_order_events from anon, authenticated;
grant select on public.phone_order_events to authenticated;

-- Customer-called: customer has already negotiated the food and price.
-- Driver-calls: customer submits a free-text request; a driver calls the restaurant,
-- reports the confirmed price, and waits for customer approval if it differs.
create or replace function public.create_customer_phone_order(
  p_restaurant_id uuid,
  p_address_id uuid,
  p_route_quote_id uuid,
  p_contact_mode text,
  p_request_description text,
  p_expected_restaurant_amount_syp bigint default 0,
  p_customer_notes text default null,
  p_driver_notes text default null
)
returns table(order_id uuid, order_number bigint, delivery_fee_syp bigint, service_fee_syp bigint, total_syp bigint)
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_rest public.restaurants%rowtype;
  v_address public.customer_addresses%rowtype;
  v_quote public.delivery_route_quotes%rowtype;
  v_order_id uuid;
  v_order_number bigint;
  v_initial_amount bigint := coalesce(p_expected_restaurant_amount_syp,0);
  v_phone text;
begin
  if v_uid is null then raise exception 'يجب تسجيل الدخول قبل تسجيل الطلب الهاتفي' using errcode='28000'; end if;
  if p_contact_mode is null or p_contact_mode not in ('customer_called','driver_calls') then raise exception 'طريقة الطلب الهاتفي غير صالحة' using errcode='22023'; end if;
  if nullif(trim(coalesce(p_request_description,'')),'') is null or length(p_request_description)>3000 then
    raise exception 'اكتب تفاصيل الطعام أو الطلب بحد أقصى 3000 حرف' using errcode='22023';
  end if;
  if v_initial_amount < 0 or (p_contact_mode='customer_called' and v_initial_amount=0) then
    raise exception 'أدخل السعر الذي اتفقت عليه مع المطعم' using errcode='22023';
  end if;
  if length(coalesce(p_customer_notes,''))>1500 or length(coalesce(p_driver_notes,''))>1500 then
    raise exception 'الملاحظات يجب ألا تتجاوز 1500 حرف' using errcode='22023';
  end if;

  select * into v_rest from public.restaurants r where r.id=p_restaurant_id and r.status='active' for share;
  if not found or v_rest.location is null then raise exception 'المطعم غير متاح أو موقعه غير محدد' using errcode='22023'; end if;
  select * into v_address from public.customer_addresses a where a.id=p_address_id and a.customer_id=v_uid for share;
  if not found or v_address.location is null then raise exception 'عنوان التسليم غير موجود أو موقعه غير محدد' using errcode='22023'; end if;

  select * into v_quote from public.delivery_route_quotes q
   where q.id=p_route_quote_id and q.customer_id=v_uid and q.restaurant_id=p_restaurant_id
     and q.address_id=p_address_id and q.consumed_at is null and q.expires_at>now()
   for update;
  if not found then raise exception 'عرض أجرة التوصيل غير صالح أو منتهي؛ أعد حساب أجرة الطريق' using errcode='22023'; end if;

  v_phone := v_rest.phone;
  if p_contact_mode='driver_calls' and (
    nullif(trim(coalesce(v_phone,'')),'') is null
    or length(regexp_replace(v_phone,'[^0-9]','','g')) < 8
  ) then
    raise exception 'رقم هاتف المطعم غير متوفر أو غير صالح؛ لا يمكن إرسال المهمة للسائق للاتصال' using errcode='22023';
  end if;
  insert into public.orders(
    customer_id,restaurant_id,address_id,delivery_address_snapshot,delivery_location,
    status,payment_method,currency_code,subtotal_minor,delivery_fee_minor,service_fee_minor,total_minor,
    restaurant_commission_minor,customer_notes,restaurant_notes,driver_notes,order_channel,
    fulfillment_type,delivery_distance_meters,delivery_duration_seconds,delivery_route_provider,
    delivery_pricing_rule_id,delivery_pricing_snapshot,delivery_route_quote_id
  ) values (
    v_uid,p_restaurant_id,p_address_id,
    jsonb_build_object('label',v_address.label,'recipient_name',v_address.recipient_name,'recipient_phone',v_address.recipient_phone,
      'address_line',v_address.address_line,'building',v_address.building,'floor',v_address.floor,'apartment',v_address.apartment,
      'delivery_notes',v_address.delivery_notes),
    v_address.location,'ready','cash','SYP',v_initial_amount,v_quote.delivery_fee_syp,v_quote.service_fee_syp,
    v_initial_amount+v_quote.delivery_fee_syp+v_quote.service_fee_syp,
    round(v_initial_amount*v_rest.commission_basis_points/10000.0)::bigint,
    nullif(trim(coalesce(p_customer_notes,'')),''),
    nullif(trim(coalesce(p_customer_notes,'')),''),
    nullif(trim(coalesce(p_driver_notes,'')),''),
    'phone','delivery',v_quote.distance_meters,v_quote.duration_seconds,v_quote.provider,
    v_quote.pricing_rule_id,v_quote.pricing_snapshot,v_quote.id
  ) returning id,orders.order_number into v_order_id,v_order_number;

  insert into public.order_items(order_id,product_name_snapshot,unit_price_minor,quantity,line_total_minor,selected_options)
  values(v_order_id,trim(p_request_description),v_initial_amount,1,v_initial_amount,
    jsonb_build_array(jsonb_build_object('type','phone_request','contact_mode',p_contact_mode)));

  insert into public.phone_order_details(
    order_id,contact_mode,request_description,expected_restaurant_amount_syp,
    approval_status,workflow_status,restaurant_phone_snapshot,customer_notes,driver_notes
  ) values (
    v_order_id,p_contact_mode,trim(p_request_description),v_initial_amount,
    'not_required',
    case when p_contact_mode='customer_called' then 'created' else 'awaiting_driver_call' end,
    v_phone,nullif(trim(coalesce(p_customer_notes,'')),''),nullif(trim(coalesce(p_driver_notes,'')),'')
  );

  update public.delivery_route_quotes set consumed_at=now() where id=v_quote.id;
  insert into public.phone_order_events(order_id,event_type,actor_user_id,details)
  values(v_order_id,'created',v_uid,jsonb_build_object('contact_mode',p_contact_mode,'expected_amount_syp',v_initial_amount));
  return query select v_order_id,v_order_number,v_quote.delivery_fee_syp,v_quote.service_fee_syp,
    v_initial_amount+v_quote.delivery_fee_syp+v_quote.service_fee_syp;
end;
$$;
revoke all on function public.create_customer_phone_order(uuid,uuid,uuid,text,text,bigint,text,text) from public,anon;
grant execute on function public.create_customer_phone_order(uuid,uuid,uuid,text,text,bigint,text,text) to authenticated;

create or replace function public.driver_mark_phone_restaurant_unavailable(p_order_id uuid)
returns public.phone_order_details
language plpgsql security definer set search_path = ''
as $$
declare v_detail public.phone_order_details%rowtype; v_driver_id uuid; v_customer_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode='28000'; end if;
  select d.id into v_driver_id from public.drivers d where d.user_id=auth.uid() and d.approval_status='approved';
  if not found then raise exception 'حساب السائق غير معتمد' using errcode='42501'; end if;
  select o.customer_id into v_customer_id from public.orders o
    join public.delivery_assignments a on a.order_id=o.id
    where o.id=p_order_id and a.driver_id=v_driver_id and a.status='accepted' and o.status='assigned'
    for update of o;
  if not found then raise exception 'لا توجد مهمة مقبولة لهذا الطلب' using errcode='42501'; end if;
  select * into v_detail from public.phone_order_details where order_id=p_order_id for update;
  if not found or v_detail.contact_mode<>'driver_calls' or v_detail.workflow_status<>'awaiting_driver_call' then
    raise exception 'لا يمكن تسجيل عدم توفر المطعم في هذه المرحلة' using errcode='22023';
  end if;
  update public.phone_order_details set restaurant_availability='unavailable',
    workflow_status='cancelled',approval_status='not_required',updated_at=now()
    where order_id=p_order_id returning * into v_detail;
  update public.orders set status='cancelled',cancelled_at=now(),updated_at=now() where id=p_order_id;
  update public.delivery_assignments set status='cancelled' where order_id=p_order_id and status in ('offered','accepted');
  update public.delivery_dispatches set status='cancelled',last_error='restaurant_unavailable_for_phone_order'
    where order_id=p_order_id and status<>'assigned';
  insert into public.phone_order_events(order_id,event_type,actor_user_id)
    values(p_order_id,'restaurant_unavailable',auth.uid());
  insert into public.notifications(user_id,channel,title,body,data)
    values(v_customer_id,'in_app','المطعم غير متاح',
      'أبلغ السائق أن المطعم غير متاح أو لا يستطيع تنفيذ طلبك. تم إلغاء الطلب.',
      jsonb_build_object('order_id',p_order_id,'type','phone_order_restaurant_unavailable'));
  return v_detail;
end;
$$;
revoke all on function public.driver_mark_phone_restaurant_unavailable(uuid) from public,anon;
grant execute on function public.driver_mark_phone_restaurant_unavailable(uuid) to authenticated;

create or replace function public.driver_submit_phone_order_quote(p_order_id uuid,p_quoted_amount_syp bigint)
returns public.phone_order_details
language plpgsql security definer set search_path = ''
as $$
declare v_detail public.phone_order_details%rowtype; v_order public.orders%rowtype; v_driver_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if p_quoted_amount_syp is null or p_quoted_amount_syp<0 or p_quoted_amount_syp>1000000000 then
    raise exception 'السعر الذي أكده المطعم غير صالح' using errcode='22023';
  end if;
  select d.id into v_driver_id from public.drivers d where d.user_id=auth.uid() and d.approval_status='approved';
  if not found then raise exception 'حساب السائق غير معتمد' using errcode='42501'; end if;
  select o.* into v_order from public.orders o
    join public.delivery_assignments a on a.order_id=o.id
    where o.id=p_order_id and a.driver_id=v_driver_id and a.status='accepted'
    for update of o;
  if not found or v_order.status<>'assigned' then raise exception 'لا توجد مهمة توصيل مقبولة لهذا الطلب' using errcode='42501'; end if;
  select * into v_detail from public.phone_order_details where order_id=p_order_id for update;
  if not found or v_detail.contact_mode<>'driver_calls' or v_detail.workflow_status not in ('awaiting_driver_call','awaiting_customer_approval') then
    raise exception 'هذا الطلب لا ينتظر عرض سعر من السائق' using errcode='22023';
  end if;
  update public.phone_order_details set quoted_restaurant_amount_syp=p_quoted_amount_syp,
    restaurant_availability='available',quoted_by_driver_id=v_driver_id,quoted_at=now(),
    approval_status=case when p_quoted_amount_syp=expected_restaurant_amount_syp then 'approved' else 'awaiting_customer' end,
    workflow_status=case when p_quoted_amount_syp=expected_restaurant_amount_syp then 'approved_to_purchase' else 'awaiting_customer_approval' end,
    updated_at=now()
    where order_id=p_order_id returning * into v_detail;
  update public.orders set subtotal_minor=p_quoted_amount_syp,
    total_minor=p_quoted_amount_syp+delivery_fee_minor+service_fee_minor,
    restaurant_commission_minor=round(p_quoted_amount_syp*(select r.commission_basis_points from public.restaurants r where r.id=v_order.restaurant_id)/10000.0)::bigint,
    updated_at=now() where id=p_order_id;
  update public.order_items set product_name_snapshot=v_detail.request_description,unit_price_minor=p_quoted_amount_syp,line_total_minor=p_quoted_amount_syp
    where order_id=p_order_id;
  insert into public.phone_order_events(order_id,event_type,actor_user_id,details)
    values(p_order_id,'driver_quote_submitted',auth.uid(),jsonb_build_object('quoted_amount_syp',p_quoted_amount_syp,'approval_required',v_detail.approval_status='awaiting_customer'));
  insert into public.notifications(user_id,channel,title,body,data)
    select v_order.customer_id,'in_app','تأكيد سعر الطلب الهاتفي',
      case when v_detail.approval_status='awaiting_customer'
        then 'أكد المطعم سعراً مختلفاً. يرجى مراجعة السعر والموافقة قبل الشراء.'
        else 'أكد المطعم السعر المتوقع، وأصبح بإمكان السائق شراء الطلب.' end,
      jsonb_build_object('order_id',p_order_id,'order_number',v_order.order_number,'type','phone_order_quote')
    ;
  return v_detail;
end;
$$;
revoke all on function public.driver_submit_phone_order_quote(uuid,bigint) from public,anon;
grant execute on function public.driver_submit_phone_order_quote(uuid,bigint) to authenticated;

create or replace function public.customer_respond_phone_order_quote(p_order_id uuid,p_approve boolean)
returns public.phone_order_details
language plpgsql security definer set search_path = ''
as $$
declare v_detail public.phone_order_details%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if p_approve is null then raise exception 'استجابة الموافقة غير صالحة' using errcode='22023'; end if;
  select pod.* into v_detail from public.phone_order_details pod
    join public.orders o on o.id=pod.order_id
    where pod.order_id=p_order_id and o.customer_id=auth.uid()
    for update of pod;
  if not found or v_detail.workflow_status<>'awaiting_customer_approval' then
    raise exception 'لا يوجد عرض سعر ينتظر موافقتك' using errcode='22023';
  end if;
  update public.phone_order_details set
    approval_status=case when p_approve then 'approved' else 'rejected' end,
    workflow_status=case when p_approve then 'approved_to_purchase' else 'cancelled' end,
    customer_approved_amount_syp=case when p_approve then quoted_restaurant_amount_syp else null end,
    customer_responded_at=now(),updated_at=now()
    where order_id=p_order_id returning * into v_detail;
  if not p_approve then
    update public.orders set status='cancelled',cancelled_at=now(),updated_at=now() where id=p_order_id;
    update public.delivery_assignments set status='cancelled' where order_id=p_order_id and status in ('offered','accepted');
    update public.delivery_dispatches set status='cancelled',last_error='customer_rejected_phone_quote' where order_id=p_order_id and status<>'assigned';
    insert into public.phone_order_events(order_id,event_type,actor_user_id) values(p_order_id,'customer_rejected',auth.uid());
  else
    insert into public.phone_order_events(order_id,event_type,actor_user_id,details)
      values(p_order_id,'customer_approved',auth.uid(),jsonb_build_object('approved_amount_syp',v_detail.customer_approved_amount_syp));
    insert into public.notifications(user_id,channel,title,body,data)
      select d.user_id,'in_app','وافق العميل على سعر الطلب الهاتفي',
        'وافق العميل على السعر الذي أكده المطعم. يمكنك شراء الطعام الآن.',
        jsonb_build_object('order_id',p_order_id,'type','phone_order_approved')
      from public.delivery_assignments a join public.drivers d on d.id=a.driver_id
      where a.order_id=p_order_id and a.status='accepted';
  end if;
  return v_detail;
end;
$$;
revoke all on function public.customer_respond_phone_order_quote(uuid,boolean) from public,anon;
grant execute on function public.customer_respond_phone_order_quote(uuid,boolean) to authenticated;

create or replace function public.driver_mark_phone_order_purchased(p_order_id uuid)
returns public.phone_order_details
language plpgsql security definer set search_path = ''
as $$
declare v_detail public.phone_order_details%rowtype; v_driver_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode='28000'; end if;
  select d.id into v_driver_id from public.drivers d where d.user_id=auth.uid() and d.approval_status='approved';
  if not found then raise exception 'حساب السائق غير معتمد' using errcode='42501'; end if;
  select pod.* into v_detail from public.phone_order_details pod
    join public.delivery_assignments a on a.order_id=pod.order_id
    where pod.order_id=p_order_id and a.driver_id=v_driver_id and a.status='accepted'
    for update of pod;
  if not found or v_detail.contact_mode<>'driver_calls' or v_detail.workflow_status<>'approved_to_purchase' then
    raise exception 'يجب الحصول على موافقة العميل على السعر قبل الشراء' using errcode='22023';
  end if;
  update public.phone_order_details set workflow_status='purchased',purchased_at=now(),updated_at=now()
    where order_id=p_order_id returning * into v_detail;
  insert into public.phone_order_events(order_id,event_type,actor_user_id,details)
    values(p_order_id,'purchased',auth.uid(),jsonb_build_object('amount_syp',v_detail.quoted_restaurant_amount_syp));
  return v_detail;
end;
$$;
revoke all on function public.driver_mark_phone_order_purchased(uuid) from public,anon;
grant execute on function public.driver_mark_phone_order_purchased(uuid) to authenticated;

create or replace function public.guard_phone_order_pickup()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.status='picked_up' and old.status is distinct from new.status and exists(
    select 1 from public.phone_order_details pod where pod.order_id=new.id
      and pod.contact_mode='driver_calls' and pod.workflow_status<>'purchased'
  ) then
    raise exception 'لا يمكن استلام الطلب قبل شراء الطعام بعد موافقة العميل' using errcode='22023';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_guard_phone_order_pickup on public.orders;
create trigger trg_guard_phone_order_pickup before update of status on public.orders
for each row execute function public.guard_phone_order_pickup();

create or replace function public.get_customer_phone_order_state(p_order_id uuid)
returns public.phone_order_details
language plpgsql security definer set search_path = ''
as $$
declare v_detail public.phone_order_details%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode='28000'; end if;
  select pod.* into v_detail from public.phone_order_details pod
    join public.orders o on o.id=pod.order_id where pod.order_id=p_order_id and o.customer_id=auth.uid();
  if not found then raise exception 'الطلب غير موجود' using errcode='P0002'; end if;
  return v_detail;
end;
$$;
revoke all on function public.get_customer_phone_order_state(uuid) from public,anon;
grant execute on function public.get_customer_phone_order_state(uuid) to authenticated;

comment on table public.phone_order_details is
  'Session 19 phone-assisted orders: customer-arranged restaurant calls or driver calls with customer approval before purchase.';
