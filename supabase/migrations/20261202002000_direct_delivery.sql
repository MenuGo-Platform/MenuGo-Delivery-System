-- Session 20: direct delivery (pickup from any origin, drop-off to any destination).
-- All monetary amounts are whole Syrian pounds (SYP); road distance comes from the trusted routing worker.

alter table public.orders alter column restaurant_id drop not null;
alter table public.orders drop constraint if exists orders_order_channel_check;
alter table public.orders add constraint orders_order_channel_check
  check (order_channel in ('platform','whatsapp','phone','direct'));

alter table public.orders
  add column if not exists pickup_location extensions.geography(Point,4326),
  add column if not exists pickup_address_snapshot jsonb;

create table if not exists public.direct_delivery_route_quotes (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles(id) on delete restrict,
  pricing_rule_id uuid not null references public.pricing_rules(id) on delete restrict,
  zone_id uuid not null references public.delivery_zones(id) on delete restrict,
  distance_meters integer not null check (distance_meters between 0 and 500000),
  duration_seconds integer not null check (duration_seconds between 0 and 86400),
  pickup_latitude double precision not null check (pickup_latitude between -90 and 90),
  pickup_longitude double precision not null check (pickup_longitude between -180 and 180),
  dropoff_latitude double precision not null check (dropoff_latitude between -90 and 90),
  dropoff_longitude double precision not null check (dropoff_longitude between -180 and 180),
  provider text not null,
  delivery_fee_syp bigint not null check (delivery_fee_syp >= 0),
  service_fee_syp bigint not null check (service_fee_syp >= 0),
  pricing_snapshot jsonb not null,
  expires_at timestamptz not null default now() + interval '10 minutes',
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists direct_delivery_quotes_customer_idx
  on public.direct_delivery_route_quotes(customer_id, created_at desc) where consumed_at is null;
alter table public.direct_delivery_route_quotes enable row level security;
drop policy if exists direct_delivery_quotes_owner_read on public.direct_delivery_route_quotes;
create policy direct_delivery_quotes_owner_read on public.direct_delivery_route_quotes
  for select to authenticated using (customer_id = auth.uid() or public.is_company_staff());
revoke insert, update, delete on public.direct_delivery_route_quotes from anon, authenticated;
grant select on public.direct_delivery_route_quotes to authenticated;

create table if not exists public.direct_delivery_details (
  order_id uuid primary key references public.orders(id) on delete restrict,
  pickup_contact_name text,
  pickup_contact_phone text,
  dropoff_contact_name text,
  dropoff_contact_phone text,
  item_description text not null check (length(trim(item_description)) between 3 and 2000),
  purchase_required boolean not null default false,
  purchase_amount_syp bigint check (purchase_amount_syp is null or purchase_amount_syp >= 0),
  purchase_approval_status text not null default 'not_required'
    check (purchase_approval_status in ('not_required','awaiting_customer','approved','rejected')),
  purchase_status text not null default 'not_required'
    check (purchase_status in ('not_required','awaiting_quote','awaiting_approval','approved_to_buy','purchased')),
  customer_notes text,
  driver_notes text,
  quoted_by_driver_id uuid references public.drivers(id) on delete set null,
  quoted_at timestamptz,
  customer_responded_at timestamptz,
  purchased_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists direct_delivery_details_purchase_idx
  on public.direct_delivery_details(purchase_status, created_at desc);
alter table public.direct_delivery_details enable row level security;
drop policy if exists direct_delivery_details_customer_read on public.direct_delivery_details;
create policy direct_delivery_details_customer_read on public.direct_delivery_details
 for select to authenticated using (exists(select 1 from public.orders o where o.id=order_id and o.customer_id=auth.uid()));
drop policy if exists direct_delivery_details_driver_read on public.direct_delivery_details;
create policy direct_delivery_details_driver_read on public.direct_delivery_details
 for select to authenticated using (exists(select 1 from public.delivery_assignments a join public.drivers d on d.id=a.driver_id
   where a.order_id=direct_delivery_details.order_id and d.user_id=auth.uid() and a.status in ('offered','accepted')));
drop policy if exists direct_delivery_details_staff_read on public.direct_delivery_details;
create policy direct_delivery_details_staff_read on public.direct_delivery_details
 for select to authenticated using (public.is_company_staff());
revoke insert, update, delete on public.direct_delivery_details from anon, authenticated;
grant select on public.direct_delivery_details to authenticated;

create table if not exists public.direct_delivery_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders(id) on delete restrict,
  event_type text not null check (event_type in ('created','purchase_quote_submitted','purchase_approved','purchase_rejected','purchase_completed')),
  actor_user_id uuid references public.profiles(id) on delete set null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.direct_delivery_events enable row level security;
create index if not exists direct_delivery_events_order_idx on public.direct_delivery_events(order_id,created_at);
drop policy if exists direct_delivery_events_read on public.direct_delivery_events;
create policy direct_delivery_events_read on public.direct_delivery_events for select to authenticated
 using (exists(select 1 from public.orders o where o.id=order_id and (o.customer_id=auth.uid() or public.is_company_staff()))
   or exists(select 1 from public.delivery_assignments a join public.drivers d on d.id=a.driver_id
     where a.order_id=direct_delivery_events.order_id and d.user_id=auth.uid()));
revoke insert, update, delete on public.direct_delivery_events from anon, authenticated;
grant select on public.direct_delivery_events to authenticated;

-- Validate both endpoints against an active delivery zone and return the current pricing rule.
create or replace function public.get_customer_direct_delivery_quote_inputs(
 p_pickup_latitude double precision, p_pickup_longitude double precision,
 p_dropoff_latitude double precision, p_dropoff_longitude double precision
)
returns table(customer_id uuid, zone_id uuid, pricing_rule_id uuid, rule_name text,
 base_fee_syp bigint, per_km_fee_syp bigint, minimum_fee_syp bigint, service_fee_syp bigint)
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := auth.uid(); v_zone uuid; v_rule public.pricing_rules%rowtype;
 v_pick extensions.geography; v_drop extensions.geography;
begin
 if v_uid is null then raise exception 'Authentication required' using errcode='28000'; end if;
 if p_pickup_latitude is null or p_pickup_latitude not between -90 and 90
  or p_pickup_longitude is null or p_pickup_longitude not between -180 and 180
  or p_dropoff_latitude is null or p_dropoff_latitude not between -90 and 90
  or p_dropoff_longitude is null or p_dropoff_longitude not between -180 and 180 then
  raise exception 'إحداثيات الاستلام والتسليم غير صالحة' using errcode='22023';
 end if;
 v_pick := extensions.st_setsrid(extensions.st_makepoint(p_pickup_longitude,p_pickup_latitude),4326)::extensions.geography;
 v_drop := extensions.st_setsrid(extensions.st_makepoint(p_dropoff_longitude,p_dropoff_latitude),4326)::extensions.geography;
 select z.id into v_zone from public.delivery_zones z
 where z.is_active and z.boundary is not null
  and extensions.st_covers(z.boundary::extensions.geometry,v_pick::extensions.geometry)
  and extensions.st_covers(z.boundary::extensions.geometry,v_drop::extensions.geometry)
 order by z.name limit 1;
 if v_zone is null then raise exception 'نقطتا الاستلام والتسليم يجب أن تكونا ضمن منطقة توصيل واحدة مفعلة' using errcode='22023'; end if;
 select * into v_rule from public.pricing_rules pr where pr.zone_id=v_zone and pr.is_active
  and (pr.valid_from is null or pr.valid_from<=now()) and (pr.valid_until is null or pr.valid_until>now())
 order by pr.updated_at desc limit 1;
 if not found then raise exception 'لا توجد قاعدة تسعير مفعلة لمنطقة الرحلة' using errcode='22023'; end if;
 return query select v_uid,v_zone,v_rule.id,v_rule.name,v_rule.base_fee_minor,v_rule.per_km_fee_minor,
  v_rule.minimum_fee_minor,v_rule.service_fee_minor;
end $$;
revoke all on function public.get_customer_direct_delivery_quote_inputs(double precision,double precision,double precision,double precision) from public,anon;
grant execute on function public.get_customer_direct_delivery_quote_inputs(double precision,double precision,double precision,double precision) to authenticated;

-- Only the trusted routing worker can save a quote after obtaining a road route.
create or replace function public.save_direct_delivery_route_quote(
 p_customer_id uuid,p_zone_id uuid,p_pricing_rule_id uuid,p_distance_meters integer,p_duration_seconds integer,
 p_provider text,p_pickup_latitude double precision,p_pickup_longitude double precision,
 p_dropoff_latitude double precision,p_dropoff_longitude double precision
)
returns table(quote_id uuid,distance_meters integer,duration_seconds integer,delivery_fee_syp bigint,service_fee_syp bigint,provider text,expires_at timestamptz)
language plpgsql security definer set search_path = ''
as $$
declare v_rule public.pricing_rules%rowtype; v_id uuid; v_fee bigint; v_exp timestamptz;
begin
 if p_distance_meters is null or p_distance_meters not between 0 and 500000
  or p_duration_seconds is null or p_duration_seconds not between 0 and 86400
  or nullif(trim(coalesce(p_provider,'')),'') is null then raise exception 'بيانات الطريق غير صالحة' using errcode='22023'; end if;
 select * into v_rule from public.pricing_rules where id=p_pricing_rule_id and zone_id=p_zone_id and is_active
  and (valid_from is null or valid_from<=now()) and (valid_until is null or valid_until>now()) for share;
 if not found then raise exception 'قاعدة التسعير لم تعد فعالة' using errcode='22023'; end if;
 if not exists(select 1 from public.profiles where id=p_customer_id and is_active) then raise exception 'Customer is not active' using errcode='42501'; end if;
 v_fee:=greatest(v_rule.minimum_fee_minor,v_rule.base_fee_minor+
  ceil((p_distance_meters::numeric/1000.0)*v_rule.per_km_fee_minor)::bigint);
 v_exp:=now()+interval '10 minutes';
 insert into public.direct_delivery_route_quotes(customer_id,pricing_rule_id,zone_id,distance_meters,duration_seconds,
  pickup_latitude,pickup_longitude,dropoff_latitude,dropoff_longitude,provider,delivery_fee_syp,service_fee_syp,pricing_snapshot,expires_at)
 values(p_customer_id,p_pricing_rule_id,p_zone_id,p_distance_meters,p_duration_seconds,p_pickup_latitude,p_pickup_longitude,
  p_dropoff_latitude,p_dropoff_longitude,p_provider,v_fee,v_rule.service_fee_minor,
  jsonb_build_object('rule_name',v_rule.name,'base_fee_syp',v_rule.base_fee_minor,'per_km_fee_syp',v_rule.per_km_fee_minor,
   'minimum_fee_syp',v_rule.minimum_fee_minor,'service_fee_syp',v_rule.service_fee_minor,'zone_id',v_rule.zone_id),v_exp)
 returning id into v_id;
 return query select v_id,p_distance_meters,p_duration_seconds,v_fee,v_rule.service_fee_minor,p_provider,v_exp;
end $$;
revoke all on function public.save_direct_delivery_route_quote(uuid,uuid,uuid,integer,integer,text,double precision,double precision,double precision,double precision) from public,anon,authenticated;
grant execute on function public.save_direct_delivery_route_quote(uuid,uuid,uuid,integer,integer,text,double precision,double precision,double precision,double precision) to service_role;

create or replace function public.create_customer_direct_delivery_order(
 p_quote_id uuid,p_pickup_snapshot jsonb,p_dropoff_snapshot jsonb,p_item_description text,
 p_pickup_contact_name text default null,p_pickup_contact_phone text default null,
 p_dropoff_contact_name text default null,p_dropoff_contact_phone text default null,
 p_purchase_required boolean default false,p_customer_notes text default null,p_driver_notes text default null
)
returns table(order_id uuid,order_number bigint,delivery_fee_syp bigint,service_fee_syp bigint,total_syp bigint)
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid:=auth.uid(); v_quote public.direct_delivery_route_quotes%rowtype; v_order uuid; v_number bigint;
 v_pick extensions.geography; v_drop extensions.geography;
begin
 if v_uid is null then raise exception 'يجب تسجيل الدخول قبل طلب الدليفري المباشر' using errcode='28000'; end if;
 if nullif(trim(coalesce(p_item_description,'')),'') is null or length(p_item_description)>2000 then
  raise exception 'اكتب وصف الغرض أو الطلب بحد أقصى 2000 حرف' using errcode='22023'; end if;
 if jsonb_typeof(p_pickup_snapshot)<>'object' or jsonb_typeof(p_dropoff_snapshot)<>'object'
  or nullif(trim(coalesce(p_pickup_snapshot->>'address_line','')),'') is null
  or nullif(trim(coalesce(p_dropoff_snapshot->>'address_line','')),'') is null then
  raise exception 'أدخل عنوان الاستلام والتسليم بوضوح' using errcode='22023'; end if;
 if nullif(trim(coalesce(p_pickup_contact_name,'')),'') is null
  or length(regexp_replace(coalesce(p_pickup_contact_phone,''),'[^0-9]','','g'))<8
  or nullif(trim(coalesce(p_dropoff_contact_name,'')),'') is null
  or length(regexp_replace(coalesce(p_dropoff_contact_phone,''),'[^0-9]','','g'))<8 then
  raise exception 'أدخل اسم ورقم هاتف صالحين لجهة الاستلام والمستلم' using errcode='22023';
 end if;
 select * into v_quote from public.direct_delivery_route_quotes q
  where q.id=p_quote_id and q.customer_id=v_uid and q.consumed_at is null and q.expires_at>now() for update;
 if not found then raise exception 'عرض أجرة التوصيل منتهي أو غير صالح؛ أعد حساب الطريق' using errcode='22023'; end if;
 v_pick:=extensions.st_setsrid(extensions.st_makepoint(v_quote.pickup_longitude,v_quote.pickup_latitude),4326)::extensions.geography;
 v_drop:=extensions.st_setsrid(extensions.st_makepoint(v_quote.dropoff_longitude,v_quote.dropoff_latitude),4326)::extensions.geography;
 insert into public.orders(customer_id,restaurant_id,address_id,delivery_address_snapshot,delivery_location,pickup_location,pickup_address_snapshot,
  status,payment_method,currency_code,subtotal_minor,discount_minor,delivery_fee_minor,service_fee_minor,total_minor,
  customer_notes,driver_notes,order_channel,fulfillment_type,delivery_distance_meters,delivery_duration_seconds,
  delivery_route_provider,delivery_pricing_rule_id,delivery_pricing_snapshot)
 values(v_uid,null,null,p_dropoff_snapshot,v_drop,v_pick,p_pickup_snapshot,
  'ready','cash','SYP',0,0,v_quote.delivery_fee_syp,v_quote.service_fee_syp,
  v_quote.delivery_fee_syp+v_quote.service_fee_syp,nullif(trim(coalesce(p_customer_notes,'')),''),
  nullif(trim(coalesce(p_driver_notes,'')),''),'direct','delivery',v_quote.distance_meters,v_quote.duration_seconds,
  v_quote.provider,v_quote.pricing_rule_id,v_quote.pricing_snapshot)
 returning id,orders.order_number into v_order,v_number;
 insert into public.direct_delivery_details(order_id,pickup_contact_name,pickup_contact_phone,dropoff_contact_name,dropoff_contact_phone,
  item_description,purchase_required,purchase_status,customer_notes,driver_notes)
 values(v_order,nullif(trim(coalesce(p_pickup_contact_name,'')),''),nullif(trim(coalesce(p_pickup_contact_phone,'')),''),
  nullif(trim(coalesce(p_dropoff_contact_name,'')),''),nullif(trim(coalesce(p_dropoff_contact_phone,'')),''),
  trim(p_item_description),coalesce(p_purchase_required,false),
  case when coalesce(p_purchase_required,false) then 'awaiting_quote' else 'not_required' end,
  nullif(trim(coalesce(p_customer_notes,'')),''),nullif(trim(coalesce(p_driver_notes,'')),''));
 update public.direct_delivery_route_quotes set consumed_at=now() where id=v_quote.id;
 insert into public.direct_delivery_events(order_id,event_type,actor_user_id,details)
 values(v_order,'created',v_uid,jsonb_build_object('purchase_required',coalesce(p_purchase_required,false),
  'distance_meters',v_quote.distance_meters,'provider',v_quote.provider));
 return query select v_order,v_number,v_quote.delivery_fee_syp,v_quote.service_fee_syp,
  v_quote.delivery_fee_syp+v_quote.service_fee_syp;
end $$;
revoke all on function public.create_customer_direct_delivery_order(uuid,jsonb,jsonb,text,text,text,text,text,boolean,text,text) from public,anon;
grant execute on function public.create_customer_direct_delivery_order(uuid,jsonb,jsonb,text,text,text,text,text,boolean,text,text) to authenticated;

-- Direct jobs are queued separately so the legacy restaurant dispatcher remains unchanged.
create or replace function public.dispatch_get_due_direct_orders(p_limit integer default 25)
returns table(order_id uuid,order_number bigint,pickup_latitude double precision,pickup_longitude double precision,
 dropoff_latitude double precision,dropoff_longitude double precision,zone_id uuid,dispatch_cycle integer,attempt_count integer)
language plpgsql security definer set search_path = ''
as $$
begin
 if p_limit<1 or p_limit>100 then raise exception 'Invalid batch size' using errcode='22023'; end if;
 return query select o.id,o.order_number,
  extensions.st_y(o.pickup_location::extensions.geometry),extensions.st_x(o.pickup_location::extensions.geometry),
  extensions.st_y(o.delivery_location::extensions.geometry),extensions.st_x(o.delivery_location::extensions.geometry),
  q.zone_id,d.dispatch_cycle,d.attempt_count
 from public.delivery_dispatches d join public.orders o on o.id=d.order_id
 join lateral (select q0.zone_id from public.direct_delivery_route_quotes q0
  where q0.customer_id=o.customer_id
   and q0.pickup_latitude=extensions.st_y(o.pickup_location::extensions.geometry)
   and q0.pickup_longitude=extensions.st_x(o.pickup_location::extensions.geometry)
   and q0.dropoff_latitude=extensions.st_y(o.delivery_location::extensions.geometry)
   and q0.dropoff_longitude=extensions.st_x(o.delivery_location::extensions.geometry)
  order by q0.created_at desc limit 1) q on true
 where o.order_channel='direct' and d.status='pending' and d.next_attempt_at<=now()
  and o.status='ready' and not exists(select 1 from public.delivery_assignments a where a.order_id=o.id and a.status in ('offered','accepted'))
 order by d.next_attempt_at,d.created_at limit p_limit;
end $$;
revoke all on function public.dispatch_get_due_direct_orders(integer) from public,anon,authenticated;
grant execute on function public.dispatch_get_due_direct_orders(integer) to service_role;

create or replace function public.dispatch_offer_direct_driver(
 p_order_id uuid,p_driver_id uuid,p_eta_seconds integer,p_route_distance_meters integer,
 p_response_window_seconds integer default 45,p_location_max_age_seconds integer default 180
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_order public.orders%rowtype; v_detail public.direct_delivery_details%rowtype;
 v_dispatch public.delivery_dispatches%rowtype; v_driver public.drivers%rowtype; v_zone uuid; v_assignment uuid; v_latest timestamptz;
begin
 if p_eta_seconds<0 or p_eta_seconds>86400 or p_route_distance_meters<0
  or p_response_window_seconds not between 15 and 180 or p_location_max_age_seconds not between 30 and 900
 then raise exception 'Invalid dispatch parameters' using errcode='22023'; end if;
 select * into v_order from public.orders where id=p_order_id and order_channel='direct' for update;
 if not found or v_order.status<>'ready' then return jsonb_build_object('ok',false,'reason','order_not_dispatchable'); end if;
 select * into v_dispatch from public.delivery_dispatches where order_id=p_order_id for update;
 if not found or v_dispatch.status<>'pending' or v_dispatch.next_attempt_at>now()
  or exists(select 1 from public.delivery_assignments where order_id=p_order_id and status in ('offered','accepted'))
 then return jsonb_build_object('ok',false,'reason','dispatch_not_due'); end if;
 select q.zone_id into v_zone from public.direct_delivery_route_quotes q
 where q.customer_id=v_order.customer_id and q.pickup_latitude=extensions.st_y(v_order.pickup_location::extensions.geometry)
  and q.pickup_longitude=extensions.st_x(v_order.pickup_location::extensions.geometry)
  and q.dropoff_latitude=extensions.st_y(v_order.delivery_location::extensions.geometry)
  and q.dropoff_longitude=extensions.st_x(v_order.delivery_location::extensions.geometry)
 order by q.created_at desc limit 1;
 if v_zone is null then return jsonb_build_object('ok',false,'reason','direct_delivery_zone_missing'); end if;
 select * into v_driver from public.drivers where id=p_driver_id for update;
 if not found or v_driver.approval_status<>'approved' or v_driver.availability_status<>'available'
  or v_driver.service_zone_id is distinct from v_zone
  or not exists(select 1 from public.profiles p where p.id=v_driver.user_id and p.is_active)
 then return jsonb_build_object('ok',false,'reason','driver_not_eligible'); end if;
 select received_at into v_latest from public.driver_locations where driver_id=p_driver_id order by received_at desc,id desc limit 1;
 if v_latest is null or v_latest<now()-make_interval(secs=>p_location_max_age_seconds) or v_latest>now()+interval '30 seconds'
 then return jsonb_build_object('ok',false,'reason','driver_location_stale'); end if;
 if exists(select 1 from public.delivery_assignments where driver_id=p_driver_id and status in ('offered','accepted'))
 then return jsonb_build_object('ok',false,'reason','driver_has_active_assignment'); end if;
 if exists(select 1 from public.delivery_assignments a where a.order_id=p_order_id and a.driver_id=p_driver_id
  and coalesce((a.dispatch_metadata->>'cycle')::integer,1)=v_dispatch.dispatch_cycle)
 then return jsonb_build_object('ok',false,'reason','driver_already_tried_in_cycle'); end if;
 insert into public.delivery_assignments(order_id,driver_id,status,response_deadline,dispatch_rank,dispatch_metadata)
 values(p_order_id,p_driver_id,'offered',now()+make_interval(secs=>p_response_window_seconds),v_dispatch.attempt_count+1,
  jsonb_build_object('source','direct_delivery_dispatch','cycle',v_dispatch.dispatch_cycle,
   'route_eta_seconds',p_eta_seconds,'route_distance_meters',p_route_distance_meters,'driver_location_received_at',v_latest))
 returning id into v_assignment;
 update public.delivery_dispatches set status='offered',attempt_count=attempt_count+1,
  attempted_driver_ids=array_append(attempted_driver_ids,p_driver_id),last_attempt_at=now(),last_error=null
 where order_id=p_order_id;
 return jsonb_build_object('ok',true,'assignment_id',v_assignment,'driver_id',p_driver_id,
  'response_deadline',now()+make_interval(secs=>p_response_window_seconds));
exception when unique_violation then return jsonb_build_object('ok',false,'reason','concurrent_assignment_conflict');
end $$;
revoke all on function public.dispatch_offer_direct_driver(uuid,uuid,integer,integer,integer,integer) from public,anon,authenticated;
grant execute on function public.dispatch_offer_direct_driver(uuid,uuid,integer,integer,integer,integer) to service_role;

create or replace function public.driver_submit_direct_purchase_quote(p_order_id uuid,p_amount_syp bigint,p_notes text default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_driver uuid; v_detail public.direct_delivery_details%rowtype;
begin
 if auth.uid() is null or p_amount_syp is null or p_amount_syp<0 then raise exception 'Invalid request' using errcode='22023'; end if;
 select id into v_driver from public.drivers where user_id=auth.uid() and approval_status='approved';
 if not found then raise exception 'Driver account not approved' using errcode='42501'; end if;
 select dd.* into v_detail from public.direct_delivery_details dd join public.delivery_assignments a on a.order_id=dd.order_id
 where dd.order_id=p_order_id and a.driver_id=v_driver and a.status='accepted' for update;
 if not found or not v_detail.purchase_required or v_detail.purchase_status not in ('awaiting_quote','awaiting_approval')
 then raise exception 'Direct purchase quote is not allowed' using errcode='42501'; end if;
 update public.direct_delivery_details set purchase_amount_syp=p_amount_syp,purchase_status='awaiting_approval',
  purchase_approval_status='awaiting_customer',quoted_by_driver_id=v_driver,quoted_at=now(),
  driver_notes=coalesce(nullif(trim(p_notes),''),driver_notes),updated_at=now() where order_id=p_order_id;
 insert into public.direct_delivery_events(order_id,event_type,actor_user_id,details)
 values(p_order_id,'purchase_quote_submitted',auth.uid(),jsonb_build_object('amount_syp',p_amount_syp));
end $$;
revoke all on function public.driver_submit_direct_purchase_quote(uuid,bigint,text) from public,anon;
grant execute on function public.driver_submit_direct_purchase_quote(uuid,bigint,text) to authenticated;

create or replace function public.customer_respond_direct_purchase_quote(p_order_id uuid,p_approve boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_detail public.direct_delivery_details%rowtype; v_order public.orders%rowtype;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='28000'; end if;
 if p_approve is null then raise exception 'Approval choice is required' using errcode='22023'; end if;
 select o.* into v_order from public.orders o where o.id=p_order_id and o.customer_id=auth.uid() and o.order_channel='direct' for update;
 if not found then raise exception 'Order not found' using errcode='42501'; end if;
 select * into v_detail from public.direct_delivery_details where order_id=p_order_id for update;
 if not found or v_detail.purchase_status<>'awaiting_approval' or v_detail.purchase_amount_syp is null then
  raise exception 'No purchase quote awaiting approval' using errcode='22023'; end if;
 if p_approve then
  update public.orders set subtotal_minor=v_detail.purchase_amount_syp,
   total_minor=v_detail.purchase_amount_syp+delivery_fee_minor+service_fee_minor,
   updated_at=now() where id=p_order_id;
  update public.direct_delivery_details set purchase_status='approved_to_buy',purchase_approval_status='approved',
   customer_responded_at=now(),updated_at=now() where order_id=p_order_id;
  insert into public.direct_delivery_events(order_id,event_type,actor_user_id,details)
   values(p_order_id,'purchase_approved',auth.uid(),jsonb_build_object('amount_syp',v_detail.purchase_amount_syp));
 else
  update public.direct_delivery_details set purchase_status='awaiting_quote',purchase_approval_status='rejected',
   customer_responded_at=now(),updated_at=now() where order_id=p_order_id;
  insert into public.direct_delivery_events(order_id,event_type,actor_user_id,details)
   values(p_order_id,'purchase_rejected',auth.uid(),jsonb_build_object('amount_syp',v_detail.purchase_amount_syp));
 end if;
end $$;
revoke all on function public.customer_respond_direct_purchase_quote(uuid,boolean) from public,anon;
grant execute on function public.customer_respond_direct_purchase_quote(uuid,boolean) to authenticated;

create or replace function public.driver_confirm_direct_purchase(p_order_id uuid,p_notes text default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_driver uuid; v_detail public.direct_delivery_details%rowtype;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='28000'; end if;
 select id into v_driver from public.drivers where user_id=auth.uid() and approval_status='approved';
 if not found then raise exception 'Driver account not approved' using errcode='42501'; end if;
 select dd.* into v_detail from public.direct_delivery_details dd join public.delivery_assignments a on a.order_id=dd.order_id
 where dd.order_id=p_order_id and a.driver_id=v_driver and a.status='accepted' for update;
 if not found or not v_detail.purchase_required or v_detail.purchase_status<>'approved_to_buy'
 then raise exception 'Customer approval is required before purchase' using errcode='42501'; end if;
 update public.direct_delivery_details set purchase_status='purchased',purchased_at=now(),
  driver_notes=coalesce(nullif(trim(p_notes),''),driver_notes),updated_at=now() where order_id=p_order_id;
 insert into public.direct_delivery_events(order_id,event_type,actor_user_id,details)
 values(p_order_id,'purchase_completed',auth.uid(),jsonb_build_object('amount_syp',v_detail.purchase_amount_syp));
end $$;
revoke all on function public.driver_confirm_direct_purchase(uuid,text) from public,anon;
grant execute on function public.driver_confirm_direct_purchase(uuid,text) to authenticated;

-- Guard against driver pickup before the required purchase is approved and recorded.
create or replace function public.guard_direct_delivery_pickup()
returns trigger language plpgsql set search_path = ''
as $$
begin
 if new.status='picked_up' and old.status is distinct from new.status and exists(
  select 1 from public.direct_delivery_details dd where dd.order_id=new.id and dd.purchase_required
   and dd.purchase_status<>'purchased'
 ) then raise exception 'يجب إتمام الشراء بعد موافقة العميل قبل تأكيد الاستلام' using errcode='23514'; end if;
 return new;
end $$;
drop trigger if exists orders_direct_delivery_purchase_guard on public.orders;
create trigger orders_direct_delivery_purchase_guard before update of status on public.orders
 for each row execute function public.guard_direct_delivery_pickup();

-- Realtime lets customer and operations observe purchase approval events.
do $$ begin alter publication supabase_realtime add table public.direct_delivery_details;
exception when duplicate_object then null; when undefined_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.direct_delivery_events;
exception when duplicate_object then null; when undefined_object then null; end $$;


-- Extend the customer tracking payload for direct-delivery orders without changing restaurant-order fields.
create or replace function public.get_customer_order_tracking(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare v_order public.orders%rowtype; v_restaurant public.restaurants%rowtype;
 v_result jsonb; v_items jsonb; v_history jsonb; v_assignment jsonb; v_direct jsonb;
begin
 if auth.uid() is null then raise exception 'يجب تسجيل الدخول أولاً' using errcode='28000'; end if;
 select * into v_order from public.orders where id=p_order_id and customer_id=auth.uid();
 if not found then raise exception 'الطلب غير موجود أو لا تملك صلاحية الاطلاع عليه' using errcode='42501'; end if;
 if v_order.restaurant_id is not null then
  select * into v_restaurant from public.restaurants where id=v_order.restaurant_id;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',oi.id,'product_name',oi.product_name_snapshot,
  'quantity',oi.quantity,'unit_price_syp',oi.unit_price_minor,'line_total_syp',oi.line_total_minor,
  'selected_options',oi.selected_options) order by oi.created_at,oi.id),'[]'::jsonb)
 into v_items from public.order_items oi where oi.order_id=v_order.id;
 select coalesce(jsonb_agg(jsonb_build_object('id',h.id,'old_status',h.old_status,'new_status',h.new_status,
  'note',h.note,'created_at',h.created_at) order by h.created_at,h.id),'[]'::jsonb)
 into v_history from public.order_status_history h where h.order_id=v_order.id;
 select jsonb_build_object('assignment_status',a.status,'assigned_at',a.assigned_at,
  'accepted_at',a.responded_at,'completed_at',a.completed_at)
 into v_assignment from public.delivery_assignments a where a.order_id=v_order.id order by a.created_at desc limit 1;
 select jsonb_build_object('pickup_address',o.pickup_address_snapshot,'details',to_jsonb(dd))
 into v_direct from public.orders o join public.direct_delivery_details dd on dd.order_id=o.id
 where o.id=v_order.id;
 v_result:=jsonb_build_object('id',v_order.id,'order_number',v_order.order_number,'status',v_order.status,
  'fulfillment_type',v_order.fulfillment_type,'order_channel',v_order.order_channel,
  'payment_method',v_order.payment_method,'payment_status',v_order.payment_status,'currency_code',v_order.currency_code,
  'subtotal_syp',v_order.subtotal_minor,'discount_syp',v_order.discount_minor,'delivery_fee_syp',v_order.delivery_fee_minor,
  'service_fee_syp',v_order.service_fee_minor,'total_syp',v_order.total_minor,'customer_notes',v_order.customer_notes,
  'restaurant_notes',v_order.restaurant_notes,'driver_notes',v_order.driver_notes,'delivery_address',v_order.delivery_address_snapshot,
  'placed_at',v_order.placed_at,'confirmed_at',v_order.confirmed_at,'ready_at',v_order.ready_at,
  'delivered_at',v_order.delivered_at,'cancelled_at',v_order.cancelled_at,'updated_at',v_order.updated_at,
  'restaurant',case when v_order.restaurant_id is null then null else jsonb_build_object('id',v_restaurant.id,
   'name',v_restaurant.name,'phone',v_restaurant.phone,'address_line',v_restaurant.address_line,'city',v_restaurant.city) end,
  'direct_delivery',coalesce(v_direct,'null'::jsonb),'items',v_items,'status_history',v_history,
  'delivery_assignment',coalesce(v_assignment,'null'::jsonb));
 return v_result;
end $$;
revoke all on function public.get_customer_order_tracking(uuid) from public,anon;
grant execute on function public.get_customer_order_tracking(uuid) to authenticated;


create or replace function public.dispatch_get_direct_driver_candidates(p_order_id uuid,p_limit integer default 20)
returns table(driver_id uuid,latitude double precision,longitude double precision,location_received_at timestamptz)
language plpgsql security definer set search_path = ''
as $$
declare v_zone uuid;
begin
 if p_limit<1 or p_limit>100 then raise exception 'Invalid candidate limit' using errcode='22023'; end if;
 select q.zone_id into v_zone from public.orders o
 join public.direct_delivery_route_quotes q on q.customer_id=o.customer_id
  and q.pickup_latitude=extensions.st_y(o.pickup_location::extensions.geometry)
  and q.pickup_longitude=extensions.st_x(o.pickup_location::extensions.geometry)
  and q.dropoff_latitude=extensions.st_y(o.delivery_location::extensions.geometry)
  and q.dropoff_longitude=extensions.st_x(o.delivery_location::extensions.geometry)
 where o.id=p_order_id and o.order_channel='direct' order by q.created_at desc limit 1;
 if v_zone is null then return; end if;
 return query
 select d.id,extensions.st_y(loc.location::extensions.geometry),extensions.st_x(loc.location::extensions.geometry),loc.received_at
 from public.drivers d
 join lateral (select dl.location,dl.received_at from public.driver_locations dl where dl.driver_id=d.id
   order by dl.received_at desc,dl.id desc limit 1) loc on true
 where d.approval_status='approved' and d.availability_status='available' and d.service_zone_id=v_zone
  and loc.received_at>=now()-interval '3 minutes' and loc.received_at<=now()+interval '30 seconds'
  and not exists(select 1 from public.delivery_assignments a where a.driver_id=d.id and a.status in ('offered','accepted'))
 order by extensions.st_distance(loc.location,(select o.pickup_location from public.orders o where o.id=p_order_id))
 limit p_limit;
end $$;
revoke all on function public.dispatch_get_direct_driver_candidates(uuid,integer) from public,anon,authenticated;
grant execute on function public.dispatch_get_direct_driver_candidates(uuid,integer) to service_role;

create or replace function public.dispatch_defer_direct_order(p_order_id uuid,p_reason text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
 update public.delivery_dispatches d set status='pending',next_attempt_at=now()+interval '2 minutes',
  last_error=left(coalesce(nullif(trim(p_reason),''),'no_eligible_driver'),200)
 from public.orders o where d.order_id=p_order_id and o.id=d.order_id and o.order_channel='direct'
  and d.status in ('pending','offered')
  and not exists(select 1 from public.delivery_assignments a where a.order_id=o.id and a.status in ('offered','accepted'));
end $$;
revoke all on function public.dispatch_defer_direct_order(uuid,text) from public,anon,authenticated;
grant execute on function public.dispatch_defer_direct_order(uuid,text) to service_role;


-- The lifecycle notification trigger previously required a restaurant join.
-- Keep it working for restaurant orders and give direct-delivery orders a clear label.
create or replace function public.notify_order_lifecycle()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_event text; v_title text; v_body text; v_order_no bigint;
 v_restaurant_name text; v_user_id uuid; v_staff record;
begin
 select o.order_number,coalesce(r.name,'الدليفري المباشر') into v_order_no,v_restaurant_name
 from public.orders o left join public.restaurants r on r.id=o.restaurant_id where o.id=new.id;
 if tg_op='INSERT' then
  v_event:='order_placed'; v_title:='تم تسجيل طلبك';
  v_body:='استلمنا طلبك رقم '||v_order_no::text||' — '||v_restaurant_name||'.';
 elsif new.status is distinct from old.status then
  v_event:='order_status:'||new.status;
  v_title:=case new.status
   when 'confirmed' then 'تم تأكيد الطلب'
   when 'preparing' then 'بدأ التحضير'
   when 'ready' then 'الطلب جاهز للاستلام'
   when 'assigned' then 'تم تعيين سائق لطلبك'
   when 'picked_up' then 'السائق استلم الطلب'
   when 'on_the_way' then 'السائق في الطريق إليك'
   when 'delivered' then 'تم تسليم الطلب'
   when 'cancelled' then 'تم إلغاء الطلب'
   when 'failed' then 'تعذر إكمال الطلب'
   else 'تحديث على الطلب' end;
  v_body:='طلبك رقم '||v_order_no::text||': '||v_title||'.';
 else return new;
 end if;
 perform public.enqueue_in_app_notification(new.customer_id,v_event,v_title,v_body,
  jsonb_build_object('type','order_update','order_id',new.id,'order_number',v_order_no,'status',new.status));
 if new.restaurant_id is not null then
  for v_user_id in select ru.user_id from public.restaurant_users ru where ru.restaurant_id=new.restaurant_id loop
   perform public.enqueue_in_app_notification(v_user_id,v_event||':restaurant',v_title,
    'طلب رقم '||v_order_no::text||' — '||v_title||'.',
    jsonb_build_object('type','restaurant_order_update','order_id',new.id,'order_number',v_order_no,'status',new.status));
  end loop;
 end if;
 if new.status in ('cancelled','failed') and (tg_op='INSERT' or new.status is distinct from old.status) then
  for v_staff in select distinct ur.user_id from public.user_roles ur join public.roles ro on ro.id=ur.role_id
   where ro.code in ('owner','admin','operations') loop
   perform public.enqueue_in_app_notification(v_staff.user_id,v_event||':ops','تنبيه تشغيلي لطلب',
    'الطلب رقم '||v_order_no::text||' يحتاج إلى متابعة: '||new.status||'.',
    jsonb_build_object('type','order_attention','order_id',new.id,'order_number',v_order_no,'status',new.status));
  end loop;
 end if;
 return new;
end $$;
