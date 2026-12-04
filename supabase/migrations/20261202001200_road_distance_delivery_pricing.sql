-- Session 12: road-distance delivery pricing, trusted short-lived quotes and immutable order snapshots.
-- Monetary values remain whole Syrian pounds (SYP).

alter table public.orders
  add column if not exists delivery_distance_meters integer check (delivery_distance_meters is null or delivery_distance_meters >= 0),
  add column if not exists delivery_duration_seconds integer check (delivery_duration_seconds is null or delivery_duration_seconds >= 0),
  add column if not exists delivery_route_provider text,
  add column if not exists delivery_pricing_rule_id uuid references public.pricing_rules(id) on delete set null,
  add column if not exists delivery_pricing_snapshot jsonb not null default '{}'::jsonb,
  add column if not exists delivery_route_quote_id uuid;

create table public.delivery_route_quotes (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles(id) on delete restrict,
  restaurant_id uuid not null references public.restaurants(id) on delete restrict,
  address_id uuid not null references public.customer_addresses(id) on delete restrict,
  pricing_rule_id uuid not null references public.pricing_rules(id) on delete restrict,
  distance_meters integer not null check (distance_meters >= 0),
  duration_seconds integer not null check (duration_seconds >= 0),
  pickup_latitude double precision not null check (pickup_latitude between -90 and 90),
  pickup_longitude double precision not null check (pickup_longitude between -180 and 180),
  delivery_latitude double precision not null check (delivery_latitude between -90 and 90),
  delivery_longitude double precision not null check (delivery_longitude between -180 and 180),
  provider text not null,
  delivery_fee_syp bigint not null check (delivery_fee_syp >= 0),
  service_fee_syp bigint not null check (service_fee_syp >= 0),
  pricing_snapshot jsonb not null,
  expires_at timestamptz not null default (now() + interval '10 minutes'),
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index delivery_route_quotes_lookup_idx
  on public.delivery_route_quotes(customer_id, restaurant_id, address_id, created_at desc)
  where consumed_at is null;
alter table public.delivery_route_quotes enable row level security;
create policy delivery_route_quotes_customer_read on public.delivery_route_quotes
  for select using (customer_id = auth.uid() or public.is_company_staff());
revoke insert, update, delete on public.delivery_route_quotes from anon, authenticated;
grant select on public.delivery_route_quotes to authenticated;
alter table public.orders add constraint orders_delivery_route_quote_fk
  foreign key (delivery_route_quote_id) references public.delivery_route_quotes(id) on delete set null;

-- The authenticated customer may retrieve only their own route endpoints and current rule.
create or replace function public.get_customer_delivery_quote_inputs(p_restaurant_id uuid, p_address_id uuid)
returns table(
  customer_id uuid, restaurant_id uuid, address_id uuid,
  pickup_latitude double precision, pickup_longitude double precision,
  delivery_latitude double precision, delivery_longitude double precision,
  pricing_rule_id uuid, rule_name text, base_fee_syp bigint, per_km_fee_syp bigint,
  minimum_fee_syp bigint, service_fee_syp bigint, zone_id uuid
)
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := auth.uid(); v_rest public.restaurants%rowtype; v_addr public.customer_addresses%rowtype;
  v_zone uuid; v_rule public.pricing_rules%rowtype;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode='28000'; end if;
  select * into v_rest from public.restaurants r where r.id=p_restaurant_id and r.status='active';
  if not found or v_rest.location is null then raise exception 'المطعم غير متاح أو موقعه غير محدد' using errcode='22023'; end if;
  select * into v_addr from public.customer_addresses a where a.id=p_address_id and a.customer_id=v_uid;
  if not found or v_addr.location is null then raise exception 'عنوان التسليم غير موجود أو موقعه غير محدد' using errcode='22023'; end if;
  select z.id into v_zone from public.delivery_zones z
   where z.is_active and z.city=v_rest.city and z.boundary is not null
     and extensions.st_covers(z.boundary::extensions.geometry,v_addr.location::extensions.geometry)
     and extensions.st_covers(z.boundary::extensions.geometry,v_rest.location::extensions.geometry)
   order by z.name limit 1;
  if v_zone is null then raise exception 'عنوانك خارج مناطق التوصيل المتاحة حالياً' using errcode='22023'; end if;
  select * into v_rule from public.pricing_rules pr where pr.is_active and pr.zone_id=v_zone
    and (pr.valid_from is null or pr.valid_from<=now()) and (pr.valid_until is null or pr.valid_until>now())
    order by pr.updated_at desc limit 1;
  if not found then raise exception 'لم يتم إعداد أجرة توصيل لهذه المنطقة بعد' using errcode='22023'; end if;
  return query select v_uid,p_rest.id,p_addr.id,
    extensions.st_y(v_rest.location::extensions.geometry),extensions.st_x(v_rest.location::extensions.geometry),
    extensions.st_y(v_addr.location::extensions.geometry),extensions.st_x(v_addr.location::extensions.geometry),
    v_rule.id,v_rule.name,v_rule.base_fee_minor,v_rule.per_km_fee_minor,v_rule.minimum_fee_minor,v_rule.service_fee_minor,v_zone;
end;
$$;
revoke all on function public.get_customer_delivery_quote_inputs(uuid,uuid) from public;
grant execute on function public.get_customer_delivery_quote_inputs(uuid,uuid) to authenticated;

-- Called only by the trusted Cloudflare Worker after it has obtained the road route.
create or replace function public.save_delivery_route_quote(
  p_customer_id uuid,p_restaurant_id uuid,p_address_id uuid,p_pricing_rule_id uuid,
  p_distance_meters integer,p_duration_seconds integer,p_provider text,
  p_pickup_latitude double precision,p_pickup_longitude double precision,
  p_delivery_latitude double precision,p_delivery_longitude double precision
)
returns table(quote_id uuid,delivery_fee_syp bigint,service_fee_syp bigint,expires_at timestamptz)
language plpgsql security definer set search_path = ''
as $$
declare v_rule public.pricing_rules%rowtype; v_id uuid; v_fee bigint; v_expiry timestamptz;
begin
  if p_distance_meters is null or p_distance_meters < 0 or p_distance_meters > 500000
    or p_duration_seconds is null or p_duration_seconds < 0 or p_duration_seconds > 86400
    or p_pickup_latitude is null or p_pickup_latitude not between -90 and 90
    or p_pickup_longitude is null or p_pickup_longitude not between -180 and 180
    or p_delivery_latitude is null or p_delivery_latitude not between -90 and 90
    or p_delivery_longitude is null or p_delivery_longitude not between -180 and 180
    or nullif(trim(p_provider),'') is null then raise exception 'بيانات مسار الطريق غير صالحة' using errcode='22023'; end if;
  select * into v_rule from public.pricing_rules where id=p_pricing_rule_id and is_active
    and (valid_from is null or valid_from<=now()) and (valid_until is null or valid_until>now()) for share;
  if not found then raise exception 'قاعدة التسعير لم تعد فعالة؛ أعد طلب عرض السعر' using errcode='22023'; end if;
  v_fee := greatest(v_rule.minimum_fee_minor,v_rule.base_fee_minor+
    ceil((p_distance_meters::numeric/1000.0)*v_rule.per_km_fee_minor)::bigint);
  v_expiry := now()+interval '10 minutes';
  insert into public.delivery_route_quotes(customer_id,restaurant_id,address_id,pricing_rule_id,
    distance_meters,duration_seconds,pickup_latitude,pickup_longitude,delivery_latitude,delivery_longitude,
    provider,delivery_fee_syp,service_fee_syp,pricing_snapshot,expires_at)
  values(p_customer_id,p_restaurant_id,p_address_id,p_pricing_rule_id,p_distance_meters,p_duration_seconds,
    p_pickup_latitude,p_pickup_longitude,p_delivery_latitude,p_delivery_longitude,p_provider,v_fee,v_rule.service_fee_minor,jsonb_build_object('rule_name',v_rule.name,
      'base_fee_syp',v_rule.base_fee_minor,'per_km_fee_syp',v_rule.per_km_fee_minor,
      'minimum_fee_syp',v_rule.minimum_fee_minor,'service_fee_syp',v_rule.service_fee_minor,
      'zone_id',v_rule.zone_id),v_expiry)
  returning id into v_id;
  return query select v_id,v_fee,v_rule.service_fee_minor,v_expiry;
end;
$$;
revoke all on function public.save_delivery_route_quote(uuid,uuid,uuid,uuid,integer,integer,text,double precision,double precision,double precision,double precision) from public,anon,authenticated;
grant execute on function public.save_delivery_route_quote(uuid,uuid,uuid,uuid,integer,integer,text,double precision,double precision,double precision,double precision) to service_role;

-- Replace only the pricing/route portion of the original atomic checkout; all catalogue validation remains intact.
create or replace function public.create_customer_order(
  p_restaurant_id uuid,
  p_address_id uuid,
  p_items jsonb,
  p_customer_notes text default null,
  p_payment_method text default 'cash'
)
returns table(order_id uuid, order_number bigint, subtotal_syp bigint, delivery_fee_syp bigint, service_fee_syp bigint, total_syp bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_address public.customer_addresses%rowtype;
  v_restaurant public.restaurants%rowtype;
  v_zone_id uuid;
  v_rule public.pricing_rules%rowtype;
  v_route_quote public.delivery_route_quotes%rowtype;
  v_distance_km numeric;
  v_subtotal bigint := 0;
  v_delivery bigint := 0;
  v_service bigint := 0;
  v_total bigint := 0;
  v_commission bigint := 0;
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
  v_option record;
  v_count integer;
  v_group record;
begin
  if v_user_id is null then raise exception 'يجب تسجيل الدخول قبل تأكيد الطلب' using errcode = '28000'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'السلة فارغة' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 50 then raise exception 'عدد عناصر السلة يتجاوز الحد المسموح' using errcode = '22023'; end if;
  if p_payment_method not in ('cash') then raise exception 'طريقة الدفع غير مفعلة حالياً؛ الدفع النقدي فقط' using errcode = '22023'; end if;

  select * into v_address from public.customer_addresses a
    where a.id = p_address_id and a.customer_id = v_user_id for share;
  if not found then raise exception 'عنوان التسليم غير موجود ضمن عناوين حسابك' using errcode = 'P0002'; end if;
  if v_address.location is null then raise exception 'حدد موقع التسليم على الخريطة قبل الطلب' using errcode = '22023'; end if;
  select * into v_restaurant from public.restaurants r where r.id = p_restaurant_id and r.status = 'active' for share;
  if not found then raise exception 'المطعم غير متاح حالياً' using errcode = 'P0002'; end if;
  if v_restaurant.location is null then raise exception 'موقع المطعم غير محدد؛ لا يمكن حساب التوصيل' using errcode = '22023'; end if;

  select z.id into v_zone_id from public.delivery_zones z
   where z.is_active and z.city = v_restaurant.city and z.boundary is not null
     and extensions.st_covers(z.boundary::extensions.geometry, v_address.location::extensions.geometry)
     and extensions.st_covers(z.boundary::extensions.geometry, v_restaurant.location::extensions.geometry)
   order by z.name limit 1;
  if v_zone_id is null then raise exception 'عنوانك خارج مناطق التوصيل المتاحة حالياً' using errcode = '22023'; end if;
  select * into v_rule from public.pricing_rules pr
   where pr.is_active and pr.zone_id = v_zone_id
     and (pr.valid_from is null or pr.valid_from <= now())
     and (pr.valid_until is null or pr.valid_until > now())
   order by pr.updated_at desc limit 1;
  if not found then raise exception 'لم يتم إعداد أجرة توصيل لهذه المنطقة بعد' using errcode = '22023'; end if;
  select * into v_route_quote
    from public.delivery_route_quotes q
   where q.customer_id = v_user_id
     and q.restaurant_id = p_restaurant_id
     and q.address_id = p_address_id
     and q.pricing_rule_id = v_rule.id
     and q.expires_at > now()
     and q.consumed_at is null
   order by q.created_at desc
   limit 1
   for update;
  if not found then
    raise exception 'أعد حساب أجرة التوصيل؛ عرض السعر غير موجود أو انتهت صلاحيته' using errcode = '22023';
  end if;
  if v_route_quote.pickup_latitude is distinct from extensions.st_y(v_restaurant.location::extensions.geometry)
    or v_route_quote.pickup_longitude is distinct from extensions.st_x(v_restaurant.location::extensions.geometry)
    or v_route_quote.delivery_latitude is distinct from extensions.st_y(v_address.location::extensions.geometry)
    or v_route_quote.delivery_longitude is distinct from extensions.st_x(v_address.location::extensions.geometry)
    or v_route_quote.pricing_snapshot <> jsonb_build_object('rule_name',v_rule.name,
      'base_fee_syp',v_rule.base_fee_minor,'per_km_fee_syp',v_rule.per_km_fee_minor,
      'minimum_fee_syp',v_rule.minimum_fee_minor,'service_fee_syp',v_rule.service_fee_minor,'zone_id',v_rule.zone_id) then
    raise exception 'تغير موقع العنوان أو قاعدة التسعير؛ أعد حساب أجرة التوصيل' using errcode = '22023';
  end if;
  v_distance_km := v_route_quote.distance_meters / 1000.0;
  v_delivery := greatest(v_rule.minimum_fee_minor, v_rule.base_fee_minor + ceil(v_distance_km * v_rule.per_km_fee_minor)::bigint);
  v_service := v_rule.service_fee_minor;

  for v_item in select value from jsonb_array_elements(p_items) loop
    if not (v_item ? 'product_id') or not (v_item ? 'quantity') then raise exception 'عنصر سلة غير صالح' using errcode = '22023'; end if;
    v_quantity := (v_item->>'quantity')::integer;
    if v_quantity < 1 or v_quantity > 100 then raise exception 'كمية المنتج غير صالحة' using errcode = '22023'; end if;
    select * into v_product from public.products p
      where p.id = (v_item->>'product_id')::uuid and p.restaurant_id = p_restaurant_id and p.is_available
      for share;
    if not found then raise exception 'أحد المنتجات لم يعد متاحاً' using errcode = '22023'; end if;
    v_option_ids := array(select jsonb_array_elements_text(coalesce(v_item->'option_value_ids','[]'::jsonb))::uuid);
    if cardinality(v_option_ids) <> (select count(distinct x) from unnest(v_option_ids) x) then raise exception 'تم تكرار أحد الخيارات' using errcode = '22023'; end if;
    if exists (
      select 1 from unnest(v_option_ids) x
      where not exists (select 1 from public.product_option_values ov join public.product_options po on po.id=ov.option_id
                        where ov.id=x and ov.is_available and po.product_id=v_product.id)
    ) then raise exception 'أحد الخيارات المحددة غير صالح لهذا المنتج' using errcode = '22023'; end if;
    for v_group in select po.id, po.name, po.is_required, po.min_selections, po.max_selections
      from public.product_options po where po.product_id=v_product.id loop
      select count(*) into v_count from public.product_option_values ov
       where ov.option_id=v_group.id and ov.id=any(v_option_ids) and ov.is_available;
      if v_count < v_group.min_selections or (v_group.is_required and v_count=0) or v_count > v_group.max_selections then
        raise exception 'خيارات المنتج غير مكتملة: %', v_group.name using errcode = '22023';
      end if;
    end loop;
    select coalesce(sum(ov.price_delta_minor),0),
           coalesce(jsonb_agg(jsonb_build_object('id',ov.id,'name',ov.name,'price_syp',ov.price_delta_minor)), '[]'::jsonb)
      into v_options_total, v_selected
      from public.product_option_values ov where ov.id=any(v_option_ids);
    v_unit_total := v_product.price_minor + v_options_total;
    v_line_total := v_unit_total * v_quantity;
    v_subtotal := v_subtotal + v_line_total;
  end loop;

  if v_subtotal < v_restaurant.minimum_order_minor then
    raise exception 'الحد الأدنى للطلب هو % ل.س', v_restaurant.minimum_order_minor using errcode = '22023';
  end if;
  v_total := v_subtotal + v_delivery + v_service;
  v_commission := round(v_subtotal * v_restaurant.commission_basis_points / 10000.0)::bigint;

  insert into public.orders(customer_id,restaurant_id,address_id,delivery_address_snapshot,delivery_location,
    payment_method,currency_code,subtotal_minor,delivery_fee_minor,service_fee_minor,total_minor,
    restaurant_commission_minor,customer_notes,status,delivery_distance_meters,delivery_duration_seconds,
    delivery_route_provider,delivery_pricing_rule_id,delivery_pricing_snapshot,delivery_route_quote_id)
  values(v_user_id,p_restaurant_id,p_address_id,
    jsonb_build_object('label',v_address.label,'recipient_name',v_address.recipient_name,'recipient_phone',v_address.recipient_phone,
      'address_line',v_address.address_line,'building',v_address.building,'floor',v_address.floor,'apartment',v_address.apartment,
      'delivery_notes',v_address.delivery_notes),v_address.location,p_payment_method,'SYP',v_subtotal,v_delivery,v_service,v_total,
      v_commission,nullif(trim(coalesce(p_customer_notes,'')),''),'placed',
      v_route_quote.distance_meters,v_route_quote.duration_seconds,v_route_quote.provider,
      v_rule.id,jsonb_build_object('rule_name',v_rule.name,'base_fee_syp',v_rule.base_fee_minor,
        'per_km_fee_syp',v_rule.per_km_fee_minor,'minimum_fee_syp',v_rule.minimum_fee_minor,
        'service_fee_syp',v_rule.service_fee_minor,'zone_id',v_rule.zone_id,
        'distance_meters',v_route_quote.distance_meters,'duration_seconds',v_route_quote.duration_seconds,
        'provider',v_route_quote.provider),v_route_quote.id)
  returning id, orders.order_number into v_order_id,v_order_number;
  update public.delivery_route_quotes set consumed_at=now() where id=v_route_quote.id;

  for v_item in select value from jsonb_array_elements(p_items) loop
    select * into v_product from public.products where id=(v_item->>'product_id')::uuid;
    v_quantity := (v_item->>'quantity')::integer;
    v_option_ids := array(select jsonb_array_elements_text(coalesce(v_item->'option_value_ids','[]'::jsonb))::uuid);
    select coalesce(sum(ov.price_delta_minor),0),
      coalesce(jsonb_agg(jsonb_build_object('id',ov.id,'name',ov.name,'price_syp',ov.price_delta_minor)), '[]'::jsonb)
      into v_options_total,v_selected from public.product_option_values ov where ov.id=any(v_option_ids);
    v_unit_total := v_product.price_minor + v_options_total;
    v_line_total := v_unit_total * v_quantity;
    insert into public.order_items(order_id,product_id,product_name_snapshot,unit_price_minor,quantity,line_total_minor,selected_options)
    values(v_order_id,v_product.id,v_product.name,v_unit_total,v_quantity,v_line_total,v_selected);
  end loop;
  insert into public.order_status_history(order_id,old_status,new_status,changed_by,note)
    values(v_order_id,null,'placed',v_user_id,'تم إنشاء الطلب من موقع العميل');
  return query select v_order_id,v_order_number,v_subtotal,v_delivery,v_service,v_total;
end;
$$;


revoke all on function public.create_customer_order(uuid,uuid,jsonb,text,text) from public;
grant execute on function public.create_customer_order(uuid,uuid,jsonb,text,text) to authenticated;
comment on column public.orders.delivery_pricing_snapshot is
  'Immutable copy of the delivery pricing rule and road route used when this order was placed.';
comment on function public.create_customer_order(uuid,uuid,jsonb,text,text) is
  'Creates an order using a recent trusted road-route quote; all monetary amounts are whole SYP.';
