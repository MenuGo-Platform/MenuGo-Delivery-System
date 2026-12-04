-- Session 31: customer account administration, protected address book, and customer order history.
-- Historical orders and snapshots are preserved. Addresses are archived rather than hard-deleted.

alter table public.customer_addresses
  add column if not exists is_active boolean not null default true,
  add column if not exists archived_at timestamptz,
  add column if not exists archived_by uuid references public.profiles(id) on delete set null;

create index if not exists customer_addresses_active_customer_idx
  on public.customer_addresses(customer_id, is_active, is_default desc, updated_at desc);
create index if not exists profiles_full_name_lower_idx
  on public.profiles (lower(full_name));
create index if not exists profiles_phone_idx
  on public.profiles (phone) where phone is not null;

comment on column public.customer_addresses.is_active is
  'False means the address was archived by the customer or an authorized administrator. Existing order snapshots and links are retained.';
comment on column public.customer_addresses.archived_at is 'Archive timestamp; address rows are not physically deleted by customer administration.';
comment on column public.customer_addresses.archived_by is 'User who archived the address, when archived by an administrator.';

-- Operations staff may see profiles needed for drivers and restaurant operations, but not
-- customer-only profiles. Owner and admin retain full customer-management access.
create or replace function public.is_non_customer_service_profile(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    where ur.user_id = target_user_id
      and r.code in ('driver','restaurant')
  );
$$;
revoke all on function public.is_non_customer_service_profile(uuid) from public;
grant execute on function public.is_non_customer_service_profile(uuid) to authenticated;

drop policy if exists profiles_read_self_or_staff on public.profiles;
create policy profiles_read_self_or_authorized_staff on public.profiles for select to authenticated
  using (
    id = auth.uid()
    or public.has_role('owner')
    or public.has_role('admin')
    or (public.has_role('operations') and public.is_non_customer_service_profile(id))
  );

drop policy if exists customers_read_self_or_staff on public.customers;
create policy customers_read_self_or_admin on public.customers for select to authenticated
  using (id = auth.uid() or public.has_role('owner') or public.has_role('admin'));

drop policy if exists addresses_owner_all on public.customer_addresses;
create policy customer_addresses_self_or_admin on public.customer_addresses for all to authenticated
  using (
    (customer_id = auth.uid() and is_active and public.has_role('customer'))
    or public.has_role('owner')
    or public.has_role('admin')
  )
  with check (
    (customer_id = auth.uid() and is_active and public.has_role('customer'))
    or public.has_role('owner')
    or public.has_role('admin')
  );
revoke delete on public.customer_addresses from authenticated;

-- Customer account search for the owner/admin only. E-mail is read from Supabase Auth,
-- phone is read from the profile synchronized by the verified Auth phone flow.
create or replace function public.admin_list_customers(
  p_search text default null,
  p_limit integer default 100,
  p_offset integer default 0
)
returns table(
  customer_id uuid,
  full_name text,
  phone text,
  phone_confirmed_at timestamptz,
  email text,
  email_confirmed_at timestamptz,
  is_active boolean,
  created_at timestamptz,
  updated_at timestamptz,
  orders_count bigint,
  last_order_at timestamptz,
  addresses_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_search text := nullif(trim(coalesce(p_search,'')), '');
begin
  if not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'لا تملك صلاحية إدارة حسابات العملاء' using errcode = '42501';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 200 or p_offset is null or p_offset < 0 then
    raise exception 'حدود عرض العملاء غير صحيحة' using errcode = '22023';
  end if;

  return query
  select c.id, p.full_name, p.phone, u.phone_confirmed_at, nullif(u.email,''), u.email_confirmed_at,
         p.is_active, p.created_at, p.updated_at,
         coalesce(o.orders_count,0)::bigint, o.last_order_at,
         coalesce(a.addresses_count,0)::bigint
  from public.customers c
  join public.profiles p on p.id = c.id
  left join auth.users u on u.id = c.id
  left join lateral (
    select count(*)::bigint as orders_count, max(ord.created_at) as last_order_at
    from public.orders ord where ord.customer_id = c.id
  ) o on true
  left join lateral (
    select count(*)::bigint as addresses_count
    from public.customer_addresses ca where ca.customer_id = c.id and ca.is_active
  ) a on true
  where v_search is null
     or p.full_name ilike '%' || v_search || '%'
     or coalesce(p.phone,'') ilike '%' || v_search || '%'
     or coalesce(u.email,'') ilike '%' || v_search || '%'
     or c.id::text = v_search
  order by p.created_at desc, c.id
  limit p_limit offset p_offset;
end;
$$;
revoke all on function public.admin_list_customers(text,integer,integer) from public, anon;
grant execute on function public.admin_list_customers(text,integer,integer) to authenticated;

-- Full customer detail, addresses and order/item/status history are returned only to owner/admin.
create or replace function public.admin_get_customer_details(p_customer_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'لا تملك صلاحية الاطلاع على تفاصيل العميل' using errcode = '42501';
  end if;
  if not exists (select 1 from public.customers c where c.id = p_customer_id) then
    raise exception 'حساب العميل غير موجود' using errcode = 'P0002';
  end if;

  select jsonb_build_object(
    'customer', jsonb_build_object(
      'id', p.id,
      'full_name', p.full_name,
      'phone', p.phone,
      'phone_confirmed_at', u.phone_confirmed_at,
      'email', nullif(u.email,''),
      'email_confirmed_at', u.email_confirmed_at,
      'is_active', p.is_active,
      'created_at', p.created_at,
      'updated_at', p.updated_at,
      'default_address_id', c.default_address_id
    ),
    'addresses', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id,
        'label', a.label,
        'recipient_name', a.recipient_name,
        'recipient_phone', a.recipient_phone,
        'address_line', a.address_line,
        'building', a.building,
        'floor', a.floor,
        'apartment', a.apartment,
        'delivery_notes', a.delivery_notes,
        'latitude', case when a.location is null then null else extensions.st_y(a.location::extensions.geometry) end,
        'longitude', case when a.location is null then null else extensions.st_x(a.location::extensions.geometry) end,
        'is_default', a.is_default,
        'created_at', a.created_at,
        'updated_at', a.updated_at
      ) order by a.is_default desc, a.updated_at desc, a.created_at desc)
      from public.customer_addresses a
      where a.customer_id = p_customer_id and a.is_active
    ), '[]'::jsonb),
    'orders', coalesce((
      select jsonb_agg(order_row.order_json order by order_row.created_at desc)
      from (
        select ord.created_at,
          jsonb_build_object(
            'id', ord.id,
            'order_number', ord.order_number,
            'status', ord.status,
            'order_channel', ord.order_channel,
            'fulfillment_type', ord.fulfillment_type,
            'payment_method', ord.payment_method,
            'payment_status', ord.payment_status,
            'currency_code', ord.currency_code,
            'subtotal_syp', ord.subtotal_minor,
            'discount_syp', ord.discount_minor,
            'delivery_fee_syp', ord.delivery_fee_minor,
            'service_fee_syp', ord.service_fee_minor,
            'total_syp', ord.total_minor,
            'restaurant_name', r.name,
            'placed_at', ord.placed_at,
            'delivered_at', ord.delivered_at,
            'cancelled_at', ord.cancelled_at,
            'delivery_address_snapshot', ord.delivery_address_snapshot,
            'assigned_driver', (
              select jsonb_build_object(
                'name', dp.full_name,
                'phone', dp.phone,
                'assignment_status', da.status,
                'assigned_at', da.assigned_at,
                'completed_at', da.completed_at
              )
              from public.delivery_assignments da
              join public.drivers d on d.id = da.driver_id
              join public.profiles dp on dp.id = d.user_id
              where da.order_id = ord.id
                and da.status in ('accepted','completed')
              order by coalesce(da.assigned_at, da.offered_at) desc, da.created_at desc
              limit 1
            ),
            'items', coalesce((
              select jsonb_agg(jsonb_build_object(
                'id', oi.id,
                'product_id', oi.product_id,
                'product_name', oi.product_name_snapshot,
                'quantity', oi.quantity,
                'unit_price_syp', oi.unit_price_minor,
                'line_total_syp', oi.line_total_minor,
                'selected_options', oi.selected_options
              ) order by oi.created_at, oi.id)
              from public.order_items oi where oi.order_id = ord.id
            ), '[]'::jsonb),
            'status_history', coalesce((
              select jsonb_agg(jsonb_build_object(
                'old_status', h.old_status,
                'new_status', h.new_status,
                'note', h.note,
                'created_at', h.created_at
              ) order by h.created_at, h.id)
              from public.order_status_history h where h.order_id = ord.id
            ), '[]'::jsonb)
          ) as order_json
        from public.orders ord
        left join public.restaurants r on r.id = ord.restaurant_id
        where ord.customer_id = p_customer_id
        order by ord.created_at desc
        limit 50
      ) order_row
    ), '[]'::jsonb)
  ) into v_result
  from public.customers c
  join public.profiles p on p.id = c.id
  left join auth.users u on u.id = c.id
  where c.id = p_customer_id;

  return v_result;
end;
$$;
revoke all on function public.admin_get_customer_details(uuid) from public, anon;
grant execute on function public.admin_get_customer_details(uuid) to authenticated;

-- Read-only order history for the signed-in customer. The function always scopes by auth.uid().
create or replace function public.get_customer_order_history(p_limit integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_result jsonb;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_limit is null or p_limit < 1 or p_limit > 50 then
    raise exception 'حد عرض سجل الطلبات غير صحيح' using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(order_row.order_json order by order_row.created_at desc), '[]'::jsonb)
    into v_result
  from (
    select ord.created_at,
      jsonb_build_object(
        'id', ord.id,
        'restaurant_id', ord.restaurant_id,
        'restaurant_name', r.name,
        'order_number', ord.order_number,
        'status', ord.status,
        'order_channel', ord.order_channel,
        'fulfillment_type', ord.fulfillment_type,
        'payment_status', ord.payment_status,
        'currency_code', ord.currency_code,
        'subtotal_syp', ord.subtotal_minor,
        'discount_syp', ord.discount_minor,
        'delivery_fee_syp', ord.delivery_fee_minor,
        'service_fee_syp', ord.service_fee_minor,
        'total_syp', ord.total_minor,
        'placed_at', ord.placed_at,
        'delivered_at', ord.delivered_at,
        'items', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', oi.id,
            'product_id', oi.product_id,
            'product_name', oi.product_name_snapshot,
            'quantity', oi.quantity,
            'unit_price_syp', oi.unit_price_minor,
            'line_total_syp', oi.line_total_minor,
            'selected_options', oi.selected_options
          ) order by oi.created_at, oi.id)
          from public.order_items oi where oi.order_id = ord.id
        ), '[]'::jsonb)
      ) as order_json
    from public.orders ord
    left join public.restaurants r on r.id = ord.restaurant_id
    where ord.customer_id = v_uid
    order by ord.created_at desc
    limit p_limit
  ) order_row;
  return v_result;
end;
$$;
revoke all on function public.get_customer_order_history(integer) from public, anon;
grant execute on function public.get_customer_order_history(integer) to authenticated;

-- Updating a customer must not edit Auth phone/email. Those stay under the configured Auth/SMS flows.
create or replace function public.admin_update_customer_profile(
  p_customer_id uuid,
  p_full_name text,
  p_is_active boolean,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before public.profiles%rowtype;
begin
  if not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'لا تملك صلاحية تعديل حسابات العملاء' using errcode = '42501';
  end if;
  if nullif(trim(coalesce(p_full_name,'')), '') is null or length(trim(p_full_name)) > 150 then
    raise exception 'اسم العميل مطلوب ويجب ألا يتجاوز 150 حرفاً' using errcode = '22023';
  end if;
  if p_is_active is null or length(trim(coalesce(p_reason,''))) < 3 or length(trim(p_reason)) > 1000 then
    raise exception 'سبب تعديل الحساب مطلوب (3 إلى 1000 حرف)' using errcode = '22023';
  end if;

  select p.* into v_before
  from public.profiles p
  join public.customers c on c.id = p.id
  where p.id = p_customer_id
  for update of p;
  if not found then raise exception 'حساب العميل غير موجود' using errcode = 'P0002'; end if;

  if p_is_active is distinct from v_before.is_active and exists (
    select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id
    where ur.user_id = p_customer_id and r.code <> 'customer'
  ) then
    raise exception 'هذا الحساب مرتبط أيضاً بدور سائق أو مطعم أو موظف؛ لا يمكن إيقافه من إدارة العملاء' using errcode = '22023';
  end if;
  if p_customer_id = auth.uid() and not p_is_active then
    raise exception 'لا يمكن إيقاف الحساب الإداري المستخدم حالياً' using errcode = '22023';
  end if;

  update public.profiles
  set full_name = trim(p_full_name), is_active = p_is_active, updated_at = now()
  where id = p_customer_id;

  insert into public.audit_logs(actor_user_id, action, entity_table, entity_id, before_data, after_data)
  values (
    auth.uid(), 'customer_profile_updated', 'profiles', p_customer_id::text,
    jsonb_build_object('full_name',v_before.full_name,'is_active',v_before.is_active),
    jsonb_build_object('full_name',trim(p_full_name),'is_active',p_is_active,'reason',trim(p_reason))
  );
end;
$$;
revoke all on function public.admin_update_customer_profile(uuid,text,boolean,text) from public, anon;
grant execute on function public.admin_update_customer_profile(uuid,text,boolean,text) to authenticated;

create or replace function public.admin_update_customer_address(
  p_customer_id uuid,
  p_address_id uuid,
  p_label text,
  p_recipient_name text,
  p_recipient_phone text,
  p_address_line text,
  p_building text,
  p_floor text,
  p_apartment text,
  p_delivery_notes text,
  p_latitude double precision,
  p_longitude double precision,
  p_is_default boolean,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before public.customer_addresses%rowtype;
begin
  if not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'لا تملك صلاحية تعديل عناوين العملاء' using errcode = '42501';
  end if;
  if nullif(trim(coalesce(p_address_line,'')), '') is null or length(trim(p_address_line)) > 500 then
    raise exception 'العنوان التفصيلي مطلوب ويجب ألا يتجاوز 500 حرف' using errcode = '22023';
  end if;
  if p_latitude is null or p_latitude not between -90 and 90
     or p_longitude is null or p_longitude not between -180 and 180 then
    raise exception 'إحداثيات الموقع غير صحيحة' using errcode = '22023';
  end if;
  if p_is_default is null or length(trim(coalesce(p_reason,''))) < 3 or length(trim(p_reason)) > 1000 then
    raise exception 'سبب تعديل العنوان مطلوب (3 إلى 1000 حرف)' using errcode = '22023';
  end if;

  select * into v_before from public.customer_addresses a
  where a.id = p_address_id and a.customer_id = p_customer_id and a.is_active
  for update;
  if not found then raise exception 'العنوان غير موجود أو مؤرشف' using errcode = 'P0002'; end if;

  if p_is_default then
    update public.customer_addresses set is_default = false, updated_at = now()
    where customer_id = p_customer_id and is_active and id <> p_address_id;
  end if;

  update public.customer_addresses
  set label = coalesce(nullif(trim(p_label),''),'عنوان محفوظ'),
      recipient_name = nullif(trim(coalesce(p_recipient_name,'')),''),
      recipient_phone = nullif(trim(coalesce(p_recipient_phone,'')),''),
      address_line = trim(p_address_line),
      building = nullif(trim(coalesce(p_building,'')),''),
      floor = nullif(trim(coalesce(p_floor,'')),''),
      apartment = nullif(trim(coalesce(p_apartment,'')),''),
      delivery_notes = nullif(trim(coalesce(p_delivery_notes,'')),''),
      location = extensions.st_setsrid(extensions.st_makepoint(p_longitude,p_latitude),4326)::extensions.geography,
      is_default = p_is_default,
      updated_at = now()
  where id = p_address_id;

  if p_is_default then
    update public.customers set default_address_id = p_address_id where id = p_customer_id;
  elsif exists (select 1 from public.customers c where c.id = p_customer_id and c.default_address_id = p_address_id) then
    update public.customers set default_address_id = null where id = p_customer_id;
  end if;

  insert into public.audit_logs(actor_user_id, action, entity_table, entity_id, before_data, after_data)
  values (
    auth.uid(), 'customer_address_updated', 'customer_addresses', p_address_id::text,
    jsonb_build_object('label',v_before.label,'address_line',v_before.address_line,'building',v_before.building,
      'floor',v_before.floor,'apartment',v_before.apartment,'is_default',v_before.is_default,
      'latitude',case when v_before.location is null then null else extensions.st_y(v_before.location::extensions.geometry) end,
      'longitude',case when v_before.location is null then null else extensions.st_x(v_before.location::extensions.geometry) end),
    jsonb_build_object('label',coalesce(nullif(trim(p_label),''),'عنوان محفوظ'),'address_line',trim(p_address_line),
      'building',nullif(trim(coalesce(p_building,'')),''),'floor',nullif(trim(coalesce(p_floor,'')),''),
      'apartment',nullif(trim(coalesce(p_apartment,'')),''),'is_default',p_is_default,
      'latitude',p_latitude,'longitude',p_longitude,'reason',trim(p_reason))
  );
end;
$$;
revoke all on function public.admin_update_customer_address(uuid,uuid,text,text,text,text,text,text,text,text,double precision,double precision,boolean,text) from public, anon;
grant execute on function public.admin_update_customer_address(uuid,uuid,text,text,text,text,text,text,text,text,double precision,double precision,boolean,text) to authenticated;

create or replace function public.admin_archive_customer_address(
  p_customer_id uuid,
  p_address_id uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before public.customer_addresses%rowtype;
  v_next_default uuid;
begin
  if not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'لا تملك صلاحية أرشفة عناوين العملاء' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_reason,''))) < 3 or length(trim(p_reason)) > 1000 then
    raise exception 'سبب أرشفة العنوان مطلوب (3 إلى 1000 حرف)' using errcode = '22023';
  end if;

  select * into v_before from public.customer_addresses a
  where a.id = p_address_id and a.customer_id = p_customer_id and a.is_active
  for update;
  if not found then raise exception 'العنوان غير موجود أو مؤرشف مسبقاً' using errcode = 'P0002'; end if;

  update public.customer_addresses
  set is_active = false, is_default = false, archived_at = now(), archived_by = auth.uid(), updated_at = now()
  where id = p_address_id;

  select a.id into v_next_default
  from public.customer_addresses a
  where a.customer_id = p_customer_id and a.is_active
  order by a.is_default desc, a.updated_at desc, a.created_at desc
  limit 1;
  if v_next_default is not null then
    update public.customer_addresses set is_default = (id = v_next_default), updated_at = now()
      where customer_id = p_customer_id and is_active;
  end if;
  update public.customers set default_address_id = v_next_default where id = p_customer_id;

  insert into public.audit_logs(actor_user_id, action, entity_table, entity_id, before_data, after_data)
  values (
    auth.uid(), 'customer_address_archived', 'customer_addresses', p_address_id::text,
    jsonb_build_object('label',v_before.label,'address_line',v_before.address_line,'is_default',v_before.is_default),
    jsonb_build_object('is_active',false,'reason',trim(p_reason),'archived_at',now())
  );
end;
$$;
revoke all on function public.admin_archive_customer_address(uuid,uuid,text) from public, anon;
grant execute on function public.admin_archive_customer_address(uuid,uuid,text) to authenticated;

-- Default address selection must ignore archived rows.
create or replace function public.set_customer_default_address(p_address_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare v_customer_id uuid := auth.uid();
begin
  if v_customer_id is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if not exists (
    select 1 from public.customer_addresses a
    where a.id = p_address_id and a.customer_id = v_customer_id and a.is_active
  ) then raise exception 'Address not found or archived' using errcode = 'P0002'; end if;
  update public.customer_addresses set is_default = (id = p_address_id), updated_at = now()
    where customer_id = v_customer_id and is_active;
  update public.customers set default_address_id = p_address_id where id = v_customer_id;
end;
$$;
revoke all on function public.set_customer_default_address(uuid) from public;
grant execute on function public.set_customer_default_address(uuid) to authenticated;

-- Defense in depth: all order-creation paths reject disabled accounts and archived addresses.
create or replace function public.guard_customer_order_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.profiles p where p.id = new.customer_id and p.is_active
  ) then
    raise exception 'حساب العميل موقوف ولا يمكنه إنشاء طلب جديد' using errcode = '42501';
  end if;
  if new.address_id is not null and not exists (
    select 1 from public.customer_addresses a
    where a.id = new.address_id and a.customer_id = new.customer_id and a.is_active
  ) then
    raise exception 'عنوان التسليم غير متاح أو مؤرشف' using errcode = '22023';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_guard_customer_order_insert on public.orders;
create trigger trg_guard_customer_order_insert
before insert on public.orders
for each row execute function public.guard_customer_order_insert();

comment on function public.admin_list_customers(text,integer,integer) is
  'Owner/admin-only customer directory. Phone is sourced from the verified Auth phone synchronization and email from auth.users.';
comment on function public.admin_get_customer_details(uuid) is
  'Owner/admin-only details, active address book, order snapshots, order items and status history.';
comment on function public.get_customer_order_history(integer) is
  'Returns only the signed-in customer order history, including immutable item snapshots for reordering.';
