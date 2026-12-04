-- Session 06: customer address book, delivery quote and trusted order creation.
-- All monetary amounts are whole Syrian pounds (SYP).

create index if not exists pricing_rules_active_zone_idx
  on public.pricing_rules(zone_id, is_active, valid_from, valid_until);

-- Keep one default address per customer.
with ranked_defaults as (
  select id, row_number() over (partition by customer_id order by updated_at desc, created_at desc, id) as rn
  from public.customer_addresses where is_default
)
update public.customer_addresses a set is_default=false from ranked_defaults r where a.id=r.id and r.rn > 1;
create unique index if not exists customer_addresses_one_default_idx
  on public.customer_addresses(customer_id) where is_default;

create or replace function public.set_customer_default_address(p_address_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare v_customer_id uuid := auth.uid();
begin
  if v_customer_id is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if not exists (select 1 from public.customer_addresses a where a.id = p_address_id and a.customer_id = v_customer_id) then
    raise exception 'Address not found' using errcode = 'P0002';
  end if;
  update public.customer_addresses set is_default = (id = p_address_id), updated_at = now()
    where customer_id = v_customer_id;
  update public.customers set default_address_id = p_address_id where id = v_customer_id;
end;
$$;

-- Creates an order atomically using current catalogue prices and server-side fees.
-- p_items: [{"product_id":"uuid","quantity":2,"option_value_ids":["uuid", ...]}]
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
  v_distance_km := extensions.st_distance(v_restaurant.location, v_address.location) / 1000.0;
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
    restaurant_commission_minor,customer_notes,status)
  values(v_user_id,p_restaurant_id,p_address_id,
    jsonb_build_object('label',v_address.label,'recipient_name',v_address.recipient_name,'recipient_phone',v_address.recipient_phone,
      'address_line',v_address.address_line,'building',v_address.building,'floor',v_address.floor,'apartment',v_address.apartment,
      'delivery_notes',v_address.delivery_notes),v_address.location,p_payment_method,'SYP',v_subtotal,v_delivery,v_service,v_total,
      v_commission,nullif(trim(coalesce(p_customer_notes,'')),''),'placed')
  returning id, orders.order_number into v_order_id,v_order_number;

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
revoke all on function public.set_customer_default_address(uuid) from public;
grant execute on function public.set_customer_default_address(uuid) to authenticated;

comment on function public.create_customer_order(uuid,uuid,jsonb,text,text) is
'Creates customer orders atomically. Reprices products/options and delivery from database configuration. All returned amounts are whole SYP.';

create or replace function public.save_customer_address(
  p_label text, p_recipient_name text, p_recipient_phone text, p_address_line text,
  p_building text, p_floor text, p_apartment text, p_delivery_notes text,
  p_latitude double precision, p_longitude double precision, p_is_default boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_id uuid; v_user_id uuid := auth.uid();
begin
  if v_user_id is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if nullif(trim(coalesce(p_address_line,'')),'') is null then raise exception 'عنوان التسليم مطلوب' using errcode = '22023'; end if;
  if p_latitude is null or p_longitude is null or p_latitude not between -90 and 90 or p_longitude not between -180 and 180 then
    raise exception 'إحداثيات الموقع غير صحيحة؛ حدد موقع التسليم' using errcode = '22023';
  end if;
  if p_is_default then update public.customer_addresses set is_default=false where customer_id=v_user_id; end if;
  insert into public.customer_addresses(customer_id,label,recipient_name,recipient_phone,address_line,building,floor,apartment,delivery_notes,location,is_default)
  values(v_user_id,coalesce(nullif(trim(p_label),''),'المنزل'),nullif(trim(coalesce(p_recipient_name,'')),''),
    nullif(trim(coalesce(p_recipient_phone,'')),''),trim(p_address_line),nullif(trim(coalesce(p_building,'')),''),
    nullif(trim(coalesce(p_floor,'')),''),nullif(trim(coalesce(p_apartment,'')),''),nullif(trim(coalesce(p_delivery_notes,'')),''),
    extensions.st_setsrid(extensions.st_makepoint(p_longitude,p_latitude),4326)::extensions.geography,p_is_default)
  returning id into v_id;
  if p_is_default then update public.customers set default_address_id=v_id where id=v_user_id; end if;
  return v_id;
end;
$$;
revoke all on function public.save_customer_address(text,text,text,text,text,text,text,text,double precision,double precision,boolean) from public;
grant execute on function public.save_customer_address(text,text,text,text,text,text,text,text,double precision,double precision,boolean) to authenticated;
