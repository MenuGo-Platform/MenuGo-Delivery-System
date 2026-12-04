-- Session 25 completion: explicit per-zone surcharge, historical order snapshot and reporting.
-- All values are whole Syrian pounds (SYP).
alter table public.pricing_rules
  add column if not exists area_fee_minor bigint not null default 0
    check (area_fee_minor between 0 and 9007199254740991);
alter table public.orders
  add column if not exists area_fee_minor bigint not null default 0
    check (area_fee_minor between 0 and 9007199254740991);
comment on column public.pricing_rules.area_fee_minor is 'Additional fixed area surcharge in whole SYP, applied once per delivery.';
comment on column public.orders.area_fee_minor is 'Historical area surcharge charged on this order, in whole SYP.';

-- Keep the area surcharge as a separately auditable order amount while adding it to
-- the customer delivery charge and total exactly once at order creation.
create or replace function public.apply_order_area_surcharge()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_area bigint := 0;
begin
  if new.delivery_pricing_rule_id is not null then
    select pr.area_fee_minor into v_area
    from public.pricing_rules pr
    where pr.id = new.delivery_pricing_rule_id;
    v_area := coalesce(v_area, 0);
  end if;
  if new.area_fee_minor is null or new.area_fee_minor = 0 then
    new.area_fee_minor := v_area;
    if v_area > 0 then
      new.delivery_fee_minor := coalesce(new.delivery_fee_minor,0) + v_area;
      new.total_minor := coalesce(new.total_minor,0) + v_area;
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists orders_apply_area_surcharge on public.orders;
create trigger orders_apply_area_surcharge
before insert on public.orders
for each row execute function public.apply_order_area_surcharge();

-- Include the zone surcharge in the secure customer quote context.
drop function if exists public.get_customer_delivery_quote_inputs(uuid,uuid);
create function public.get_customer_delivery_quote_inputs(p_restaurant_id uuid,p_address_id uuid)
returns table(
  customer_id uuid,restaurant_id uuid,address_id uuid,
  pickup_latitude double precision,pickup_longitude double precision,
  delivery_latitude double precision,delivery_longitude double precision,
  pricing_rule_id uuid,rule_name text,base_fee_syp bigint,per_km_fee_syp bigint,
  minimum_fee_syp bigint,service_fee_syp bigint,zone_id uuid,area_fee_syp bigint
)
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_rest public.restaurants%rowtype;
  v_addr public.customer_addresses%rowtype; v_zone uuid; v_rule public.pricing_rules%rowtype;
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
  return query select v_uid,v_rest.id,v_addr.id,
    extensions.st_y(v_rest.location::extensions.geometry),extensions.st_x(v_rest.location::extensions.geometry),
    extensions.st_y(v_addr.location::extensions.geometry),extensions.st_x(v_addr.location::extensions.geometry),
    v_rule.id,v_rule.name,v_rule.base_fee_minor,v_rule.per_km_fee_minor,v_rule.minimum_fee_minor,
    v_rule.service_fee_minor,v_zone,v_rule.area_fee_minor;
end;
$$;
revoke all on function public.get_customer_delivery_quote_inputs(uuid,uuid) from public,anon;
grant execute on function public.get_customer_delivery_quote_inputs(uuid,uuid) to authenticated;

-- Include the zone surcharge in the direct-delivery quote context as well.
drop function if exists public.get_customer_direct_delivery_quote_inputs(double precision,double precision,double precision,double precision);
create function public.get_customer_direct_delivery_quote_inputs(
 p_pickup_latitude double precision,p_pickup_longitude double precision,
 p_dropoff_latitude double precision,p_dropoff_longitude double precision
)
returns table(customer_id uuid,zone_id uuid,pricing_rule_id uuid,rule_name text,
 base_fee_syp bigint,per_km_fee_syp bigint,minimum_fee_syp bigint,service_fee_syp bigint,area_fee_syp bigint)
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid:=auth.uid(); v_zone uuid; v_rule public.pricing_rules%rowtype;
 v_pick extensions.geography; v_drop extensions.geography;
begin
 if v_uid is null then raise exception 'Authentication required' using errcode='28000'; end if;
 if p_pickup_latitude is null or p_pickup_latitude not between -90 and 90
  or p_pickup_longitude is null or p_pickup_longitude not between -180 and 180
  or p_dropoff_latitude is null or p_dropoff_latitude not between -90 and 90
  or p_dropoff_longitude is null or p_dropoff_longitude not between -180 and 180 then
  raise exception 'إحداثيات الاستلام والتسليم غير صالحة' using errcode='22023'; end if;
 v_pick:=extensions.st_setsrid(extensions.st_makepoint(p_pickup_longitude,p_pickup_latitude),4326)::extensions.geography;
 v_drop:=extensions.st_setsrid(extensions.st_makepoint(p_dropoff_longitude,p_dropoff_latitude),4326)::extensions.geography;
 select z.id into v_zone from public.delivery_zones z where z.is_active and z.boundary is not null
  and extensions.st_covers(z.boundary::extensions.geometry,v_pick::extensions.geometry)
  and extensions.st_covers(z.boundary::extensions.geometry,v_drop::extensions.geometry)
  order by z.name limit 1;
 if v_zone is null then raise exception 'نقطتا الاستلام والتسليم يجب أن تكونا ضمن منطقة توصيل واحدة مفعلة' using errcode='22023'; end if;
 select * into v_rule from public.pricing_rules pr where pr.zone_id=v_zone and pr.is_active
  and (pr.valid_from is null or pr.valid_from<=now()) and (pr.valid_until is null or pr.valid_until>now())
  order by pr.updated_at desc limit 1;
 if not found then raise exception 'لا توجد قاعدة تسعير مفعلة لمنطقة الرحلة' using errcode='22023'; end if;
 return query select v_uid,v_zone,v_rule.id,v_rule.name,v_rule.base_fee_minor,v_rule.per_km_fee_minor,
  v_rule.minimum_fee_minor,v_rule.service_fee_minor,v_rule.area_fee_minor;
end;
$$;
revoke all on function public.get_customer_direct_delivery_quote_inputs(double precision,double precision,double precision,double precision) from public,anon;
grant execute on function public.get_customer_direct_delivery_quote_inputs(double precision,double precision,double precision,double precision) to authenticated;

-- Report the surcharge as its own income source, without double-counting it as delivery income.
drop function if exists public.admin_get_revenue_summary(timestamptz,timestamptz);
create function public.admin_get_revenue_summary(p_from timestamptz default null,p_to timestamptz default null)
returns table(
  order_channel text,fulfillment_type text,delivered_orders bigint,
  restaurant_commission_syp bigint,delivery_fees_syp bigint,area_fees_syp bigint,
  service_fees_syp bigint,company_revenue_syp bigint
)
language plpgsql security definer set search_path = '' as $$
begin
  if not (public.has_role('owner') or public.has_role('admin') or public.has_role('accountant')) then
    raise exception 'غير مصرح بعرض تقرير الإيرادات' using errcode='42501';
  end if;
  return query
  select coalesce(o.order_channel,'platform'),coalesce(o.fulfillment_type,'delivery'),count(*)::bigint,
    coalesce(sum(o.restaurant_commission_minor),0)::bigint,
    coalesce(sum(case when o.fulfillment_type='delivery' then greatest(o.delivery_fee_minor-o.area_fee_minor,0) else 0 end),0)::bigint,
    coalesce(sum(case when o.fulfillment_type='delivery' then o.area_fee_minor else 0 end),0)::bigint,
    coalesce(sum(o.service_fee_minor),0)::bigint,
    coalesce(sum(o.restaurant_commission_minor +
      case when o.fulfillment_type='delivery' then o.delivery_fee_minor else 0 end + o.service_fee_minor),0)::bigint
  from public.orders o where o.status='delivered'
    and (p_from is null or o.delivered_at>=p_from)
    and (p_to is null or o.delivered_at<p_to)
  group by coalesce(o.order_channel,'platform'),coalesce(o.fulfillment_type,'delivery')
  order by 1,2;
end;
$$;
revoke all on function public.admin_get_revenue_summary(timestamptz,timestamptz) from public,anon;
grant execute on function public.admin_get_revenue_summary(timestamptz,timestamptz) to authenticated;


-- Return persisted amounts after the order trigger adds the separately tracked area fee.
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
  return query select v_created.order_id,v_created.order_number,v_created.subtotal_syp,o.delivery_fee_minor,o.service_fee_minor,o.total_minor from public.orders o where o.id=v_created.order_id;
end;
$$;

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
  return query select v_created.order_id,v_created.order_number,v_created.subtotal_syp,o.delivery_fee_minor,o.service_fee_minor,o.total_minor,v_created.restaurant_phone from public.orders o where o.id=v_created.order_id;
end;
$$;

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
  return query select v_created.order_id,v_created.order_number,o.delivery_fee_minor,o.service_fee_minor,o.total_minor from public.orders o where o.id=v_created.order_id;
end;
$$;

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
  return query select v_created.order_id,v_created.order_number,o.delivery_fee_minor,o.service_fee_minor,o.total_minor from public.orders o where o.id=v_created.order_id;
end;
$$;
