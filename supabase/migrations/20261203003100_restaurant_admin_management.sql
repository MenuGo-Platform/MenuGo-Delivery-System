-- Session 30: company-side restaurant administration, schedules, membership, channels and QR management.
-- Existing restaurant QR identities are reused and are not regenerated when names/slugs change.
-- All monetary amounts are whole Syrian pounds (SYP).

alter table public.restaurants
  add column if not exists restaurant_portal_enabled boolean not null default true,
  add column if not exists online_orders_enabled boolean not null default true,
  add column if not exists whatsapp_orders_enabled boolean not null default true,
  add column if not exists phone_orders_enabled boolean not null default true;

comment on column public.restaurants.restaurant_portal_enabled is
  'Controls access to the restaurant staff portal; can be disabled for WhatsApp/phone-managed restaurants.';
comment on column public.restaurants.online_orders_enabled is
  'Per-restaurant permission for customer orders through the platform checkout.';
comment on column public.restaurants.whatsapp_orders_enabled is
  'Per-restaurant permission for customer WhatsApp order workflow.';
comment on column public.restaurants.phone_orders_enabled is
  'Per-restaurant permission for customer telephone order workflow.';

-- Internal notes are stored separately because active restaurant rows are publicly readable.
create table if not exists public.restaurant_management_private (
  restaurant_id uuid primary key references public.restaurants(id) on delete restrict,
  management_notes text,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.restaurant_management_private enable row level security;
revoke all on public.restaurant_management_private from public, anon, authenticated;

-- Return the full management view through a single owner/admin-only RPC.
-- Private staff emails are available only inside this protected result.
create or replace function public.admin_get_restaurant_management()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_restaurants jsonb;
  v_default_commission integer;
begin
  if auth.uid() is null or not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'غير مصرح بإدارة المطاعم' using errcode = '42501';
  end if;

  select s.default_restaurant_commission_basis_points into v_default_commission
  from public.platform_revenue_settings s where s.singleton;

  select coalesce(jsonb_agg(q.payload order by q.name), '[]'::jsonb)
    into v_restaurants
  from (
    select r.name,
      jsonb_build_object(
        'id', r.id,
        'name', r.name,
        'slug', r.slug,
        'description', r.description,
        'phone', r.phone,
        'address_line', r.address_line,
        'city', r.city,
        'latitude', case when r.location is null then null else extensions.st_y(r.location::extensions.geometry) end,
        'longitude', case when r.location is null then null else extensions.st_x(r.location::extensions.geometry) end,
        'logo_path', r.logo_path,
        'cover_path', r.cover_path,
        'status', r.status,
        'commission_basis_points', r.commission_basis_points,
        'commission_is_custom', r.commission_is_custom,
        'minimum_order_syp', r.minimum_order_minor,
        'estimated_prep_minutes', r.estimated_prep_minutes,
        'restaurant_portal_enabled', r.restaurant_portal_enabled,
        'online_orders_enabled', r.online_orders_enabled,
        'whatsapp_orders_enabled', r.whatsapp_orders_enabled,
        'phone_orders_enabled', r.phone_orders_enabled,
        'management_notes', (select pm.management_notes from public.restaurant_management_private pm where pm.restaurant_id = r.id),
        'created_at', r.created_at,
        'updated_at', r.updated_at,
        'members', (
          select coalesce(jsonb_agg(jsonb_build_object(
            'user_id', ru.user_id,
            'access_level', ru.access_level,
            'created_at', ru.created_at,
            'full_name', coalesce(nullif(p.full_name, ''), 'حساب دون اسم'),
            'phone', p.phone,
            'email', au.email,
            'is_active', p.is_active
          ) order by case ru.access_level when 'owner' then 0 when 'manager' then 1 else 2 end, p.full_name), '[]'::jsonb)
          from public.restaurant_users ru
          join public.profiles p on p.id = ru.user_id
          left join auth.users au on au.id = ru.user_id
          where ru.restaurant_id = r.id
        ),
        'hours', (
          select coalesce(jsonb_agg(jsonb_build_object(
            'weekday', h.weekday,
            'opens_at', case when h.opens_at is null then null else to_char(h.opens_at, 'HH24:MI') end,
            'closes_at', case when h.closes_at is null then null else to_char(h.closes_at, 'HH24:MI') end,
            'is_closed', h.is_closed
          ) order by h.weekday), '[]'::jsonb)
          from public.restaurant_hours h where h.restaurant_id = r.id
        ),
        'qr', (
          select jsonb_build_object(
            'public_code', q.public_code,
            'created_at', q.created_at,
            'scan_count', (select count(*) from public.qr_scan_events e where e.qr_code_id = q.id),
            'scans_last_7_days', (select count(*) from public.qr_scan_events e where e.qr_code_id = q.id and e.scanned_at >= now() - interval '7 days'),
            'last_scanned_at', (select max(e.scanned_at) from public.qr_scan_events e where e.qr_code_id = q.id)
          )
          from public.restaurant_qr_codes q where q.restaurant_id = r.id
        )
      ) as payload
    from public.restaurants r
  ) q;

  return jsonb_build_object(
    'default_commission_basis_points', coalesce(v_default_commission, 1000),
    'restaurants', v_restaurants
  );
end;
$$;
revoke all on function public.admin_get_restaurant_management() from public, anon;
grant execute on function public.admin_get_restaurant_management() to authenticated;

-- Register a restaurant directly under company management. It can operate through WhatsApp/phone
-- without creating a restaurant portal account or a restaurant_users membership.
create or replace function public.admin_create_managed_restaurant(
  p_name text,
  p_slug text,
  p_phone text,
  p_address_line text,
  p_city text,
  p_description text default null,
  p_latitude double precision default null,
  p_longitude double precision default null,
  p_minimum_order_syp bigint default 0,
  p_estimated_prep_minutes integer default 20,
  p_restaurant_portal_enabled boolean default false,
  p_online_orders_enabled boolean default false,
  p_whatsapp_orders_enabled boolean default true,
  p_phone_orders_enabled boolean default true,
  p_management_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_slug text := lower(trim(coalesce(p_slug, '')));
begin
  if auth.uid() is null or not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'يلزم حساب المالك أو المدير لإضافة مطعم' using errcode = '42501';
  end if;
  if nullif(trim(coalesce(p_name, '')), '') is null
     or nullif(trim(coalesce(p_phone, '')), '') is null
     or nullif(trim(coalesce(p_address_line, '')), '') is null
     or nullif(trim(coalesce(p_city, '')), '') is null then
    raise exception 'اسم المطعم والهاتف والعنوان والمدينة حقول إلزامية' using errcode = '22023';
  end if;
  if v_slug !~ '^[a-z0-9]+([a-z0-9-]*[a-z0-9])?$' or length(v_slug) < 3 or length(v_slug) > 60 then
    raise exception 'معرف المطعم يجب أن يتكون من 3 إلى 60 حرفاً إنجليزياً أو رقماً أو شرطة' using errcode = '22023';
  end if;
  if (p_latitude is null) <> (p_longitude is null)
     or (p_latitude is not null and (p_latitude < -90 or p_latitude > 90))
     or (p_longitude is not null and (p_longitude < -180 or p_longitude > 180)) then
    raise exception 'إحداثيات موقع المطعم غير صالحة' using errcode = '22023';
  end if;
  if p_minimum_order_syp is null or p_minimum_order_syp < 0
     or p_estimated_prep_minutes is null or p_estimated_prep_minutes not between 0 and 600 then
    raise exception 'الحد الأدنى للطلب أو زمن التحضير غير صالح' using errcode = '22023';
  end if;
  if p_restaurant_portal_enabled is null or p_online_orders_enabled is null
     or p_whatsapp_orders_enabled is null or p_phone_orders_enabled is null then
    raise exception 'إعدادات قنوات المطعم غير مكتملة' using errcode = '22023';
  end if;
  if not p_restaurant_portal_enabled and not p_online_orders_enabled
     and not p_whatsapp_orders_enabled and not p_phone_orders_enabled then
    raise exception 'فعّل قناة تشغيل واحدة على الأقل للمطعم' using errcode = '22023';
  end if;

  insert into public.restaurants(
    name, slug, description, phone, address_line, city, location, status, minimum_order_minor, estimated_prep_minutes,
    restaurant_portal_enabled, online_orders_enabled, whatsapp_orders_enabled,
    phone_orders_enabled
  ) values (
    trim(p_name), v_slug, nullif(trim(coalesce(p_description, '')), ''), trim(p_phone),
    trim(p_address_line), trim(p_city),
    case when p_latitude is null then null else extensions.st_setsrid(extensions.st_makepoint(p_longitude, p_latitude), 4326)::extensions.geography end,
    'active', p_minimum_order_syp, p_estimated_prep_minutes, p_restaurant_portal_enabled, p_online_orders_enabled, p_whatsapp_orders_enabled,
    p_phone_orders_enabled
  ) returning id into v_id;

  insert into public.restaurant_management_private(restaurant_id,management_notes,updated_by)
  values(v_id,nullif(trim(coalesce(p_management_notes, '')), ''),auth.uid())
  on conflict(restaurant_id) do update set management_notes=excluded.management_notes,updated_by=excluded.updated_by,updated_at=now();

  insert into public.audit_logs(actor_user_id, action, entity_table, entity_id, after_data)
  values(auth.uid(), 'restaurant_created_by_company', 'restaurants', v_id::text,
    jsonb_build_object('name', trim(p_name), 'minimum_order_syp', p_minimum_order_syp,
      'estimated_prep_minutes', p_estimated_prep_minutes, 'portal_enabled', p_restaurant_portal_enabled,
      'online_orders_enabled', p_online_orders_enabled, 'whatsapp_orders_enabled', p_whatsapp_orders_enabled,
      'phone_orders_enabled', p_phone_orders_enabled));
  return v_id;
end;
$$;
revoke all on function public.admin_create_managed_restaurant(text,text,text,text,text,text,double precision,double precision,bigint,integer,boolean,boolean,boolean,boolean,text) from public, anon;
grant execute on function public.admin_create_managed_restaurant(text,text,text,text,text,text,double precision,double precision,bigint,integer,boolean,boolean,boolean,boolean,text) to authenticated;

-- Update non-financial restaurant profile fields. Commission is handled by the audited commission RPC.
create or replace function public.admin_update_restaurant_profile(
  p_restaurant_id uuid,
  p_name text,
  p_slug text,
  p_phone text,
  p_address_line text,
  p_city text,
  p_description text default null,
  p_latitude double precision default null,
  p_longitude double precision default null,
  p_minimum_order_syp bigint default 0,
  p_estimated_prep_minutes integer default 20,
  p_restaurant_portal_enabled boolean default true,
  p_online_orders_enabled boolean default true,
  p_whatsapp_orders_enabled boolean default true,
  p_phone_orders_enabled boolean default true,
  p_management_notes text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before jsonb;
  v_after jsonb;
  v_slug text := lower(trim(coalesce(p_slug, '')));
begin
  if auth.uid() is null or not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'يلزم حساب المالك أو المدير لتعديل بيانات المطعم' using errcode = '42501';
  end if;
  if p_restaurant_id is null or nullif(trim(coalesce(p_name, '')), '') is null
     or nullif(trim(coalesce(p_phone, '')), '') is null
     or nullif(trim(coalesce(p_address_line, '')), '') is null
     or nullif(trim(coalesce(p_city, '')), '') is null then
    raise exception 'بيانات المطعم الأساسية غير مكتملة' using errcode = '22023';
  end if;
  if v_slug !~ '^[a-z0-9]+([a-z0-9-]*[a-z0-9])?$' or length(v_slug) < 3 or length(v_slug) > 60 then
    raise exception 'معرف المطعم غير صالح' using errcode = '22023';
  end if;
  if (p_latitude is null) <> (p_longitude is null)
     or (p_latitude is not null and (p_latitude < -90 or p_latitude > 90))
     or (p_longitude is not null and (p_longitude < -180 or p_longitude > 180)) then
    raise exception 'إحداثيات موقع المطعم غير صالحة' using errcode = '22023';
  end if;
  if p_minimum_order_syp is null or p_minimum_order_syp < 0
     or p_estimated_prep_minutes is null or p_estimated_prep_minutes not between 0 and 600
     or p_restaurant_portal_enabled is null or p_online_orders_enabled is null
     or p_whatsapp_orders_enabled is null or p_phone_orders_enabled is null then
    raise exception 'إعدادات المطعم أو الحد الأدنى أو زمن التحضير غير صالحة' using errcode = '22023';
  end if;
  if not p_restaurant_portal_enabled and not p_online_orders_enabled
     and not p_whatsapp_orders_enabled and not p_phone_orders_enabled then
    raise exception 'فعّل قناة تشغيل واحدة على الأقل للمطعم' using errcode = '22023';
  end if;

  select jsonb_build_object('name',r.name,'slug',r.slug,'phone',r.phone,'address_line',r.address_line,'city',r.city,
    'description',r.description,'minimum_order_syp',r.minimum_order_minor,'estimated_prep_minutes',r.estimated_prep_minutes,
    'restaurant_portal_enabled',r.restaurant_portal_enabled,'online_orders_enabled',r.online_orders_enabled,
    'whatsapp_orders_enabled',r.whatsapp_orders_enabled,'phone_orders_enabled',r.phone_orders_enabled,
    'management_notes',pm.management_notes)
  into v_before from public.restaurants r left join public.restaurant_management_private pm on pm.restaurant_id=r.id
  where r.id = p_restaurant_id for update of r;
  if not found then raise exception 'المطعم غير موجود' using errcode = 'P0002'; end if;

  update public.restaurants set
    name = trim(p_name), slug = v_slug, phone = trim(p_phone), address_line = trim(p_address_line), city = trim(p_city),
    description = nullif(trim(coalesce(p_description, '')), ''),
    location = case when p_latitude is null then null else extensions.st_setsrid(extensions.st_makepoint(p_longitude, p_latitude), 4326)::extensions.geography end,
    minimum_order_minor = p_minimum_order_syp,
    estimated_prep_minutes = p_estimated_prep_minutes,
    restaurant_portal_enabled = p_restaurant_portal_enabled,
    online_orders_enabled = p_online_orders_enabled,
    whatsapp_orders_enabled = p_whatsapp_orders_enabled,
    phone_orders_enabled = p_phone_orders_enabled,
    updated_at = now()
  where id = p_restaurant_id;

  insert into public.restaurant_management_private(restaurant_id,management_notes,updated_by)
  values(p_restaurant_id,nullif(trim(coalesce(p_management_notes, '')), ''),auth.uid())
  on conflict(restaurant_id) do update set management_notes=excluded.management_notes,updated_by=excluded.updated_by,updated_at=now();

  select jsonb_build_object('name',r.name,'slug',r.slug,'phone',r.phone,'address_line',r.address_line,'city',r.city,
    'description',r.description,'minimum_order_syp',r.minimum_order_minor,'estimated_prep_minutes',r.estimated_prep_minutes,
    'restaurant_portal_enabled',r.restaurant_portal_enabled,'online_orders_enabled',r.online_orders_enabled,
    'whatsapp_orders_enabled',r.whatsapp_orders_enabled,'phone_orders_enabled',r.phone_orders_enabled,
    'management_notes',pm.management_notes)
  into v_after from public.restaurants r left join public.restaurant_management_private pm on pm.restaurant_id=r.id
  where r.id = p_restaurant_id;
  insert into public.audit_logs(actor_user_id, action, entity_table, entity_id, before_data, after_data)
  values(auth.uid(), 'restaurant_profile_updated', 'restaurants', p_restaurant_id::text, v_before, v_after);
end;
$$;
revoke all on function public.admin_update_restaurant_profile(uuid,text,text,text,text,text,text,double precision,double precision,bigint,integer,boolean,boolean,boolean,boolean,text) from public, anon;
grant execute on function public.admin_update_restaurant_profile(uuid,text,text,text,text,text,text,double precision,double precision,bigint,integer,boolean,boolean,boolean,boolean,text) to authenticated;

-- Activation/pause/suspension is retained as a controlled state change with a mandatory reason.
-- Pending applications must go through review_restaurant_application instead.
create or replace function public.admin_set_restaurant_status(
  p_restaurant_id uuid,
  p_status text,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old_status text;
  v_reason text := trim(coalesce(p_reason, ''));
begin
  if auth.uid() is null or not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'يلزم حساب المالك أو المدير لتغيير حالة المطعم' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('active','paused','suspended') then
    raise exception 'الحالة المطلوبة غير صالحة' using errcode = '22023';
  end if;
  if length(v_reason) < 3 or length(v_reason) > 1000 then
    raise exception 'سبب تغيير الحالة إلزامي' using errcode = '22023';
  end if;

  select status into v_old_status from public.restaurants where id = p_restaurant_id for update;
  if not found then raise exception 'المطعم غير موجود' using errcode = 'P0002'; end if;
  if v_old_status in ('pending','rejected') then
    raise exception 'طلبات الانضمام المعلقة أو المرفوضة يجب أن تمر بمسار المراجعة' using errcode = '23514';
  end if;
  if v_old_status = p_status then return; end if;
  update public.restaurants set status = p_status, updated_at = now() where id = p_restaurant_id;
  insert into public.audit_logs(actor_user_id, action, entity_table, entity_id, before_data, after_data)
  values(auth.uid(), 'restaurant_status_changed', 'restaurants', p_restaurant_id::text,
    jsonb_build_object('status',v_old_status), jsonb_build_object('status',p_status,'reason',v_reason));
end;
$$;
revoke all on function public.admin_set_restaurant_status(uuid,text,text) from public, anon;
grant execute on function public.admin_set_restaurant_status(uuid,text,text) to authenticated;

-- Replace the complete seven-day schedule atomically. A closed day has no time range.
create or replace function public.admin_set_restaurant_hours(
  p_restaurant_id uuid,
  p_hours jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item record;
begin
  if auth.uid() is null or not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'يلزم حساب المالك أو المدير لتعديل ساعات العمل' using errcode = '42501';
  end if;
  if p_restaurant_id is null or not exists(select 1 from public.restaurants where id = p_restaurant_id) then
    raise exception 'المطعم غير موجود' using errcode = 'P0002';
  end if;
  if p_hours is null or jsonb_typeof(p_hours) <> 'array' or jsonb_array_length(p_hours) <> 7 then
    raise exception 'يجب إرسال سبعة أيام بالضبط' using errcode = '22023';
  end if;
  if (select count(distinct x.weekday) from jsonb_to_recordset(p_hours) as x(weekday integer, opens_at text, closes_at text, is_closed boolean)) <> 7
     or exists (select 1 from jsonb_to_recordset(p_hours) as x(weekday integer, opens_at text, closes_at text, is_closed boolean)
       where x.weekday is null or x.weekday not between 0 and 6 or x.is_closed is null
         or (not x.is_closed and (x.opens_at is null or x.closes_at is null or x.opens_at !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or x.closes_at !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or x.opens_at = x.closes_at))) then
    raise exception 'جدول ساعات العمل غير صالح؛ تحقق من الأيام والأوقات' using errcode = '22023';
  end if;

  for v_item in
    select * from jsonb_to_recordset(p_hours) as x(weekday integer, opens_at text, closes_at text, is_closed boolean)
  loop
    insert into public.restaurant_hours(restaurant_id,weekday,opens_at,closes_at,is_closed)
    values(p_restaurant_id,v_item.weekday,
      case when v_item.is_closed then null else v_item.opens_at::time end,
      case when v_item.is_closed then null else v_item.closes_at::time end,
      v_item.is_closed)
    on conflict(restaurant_id,weekday) do update set
      opens_at=excluded.opens_at, closes_at=excluded.closes_at, is_closed=excluded.is_closed;
  end loop;

  insert into public.audit_logs(actor_user_id, action, entity_table, entity_id, after_data)
  values(auth.uid(), 'restaurant_hours_updated', 'restaurants', p_restaurant_id::text, p_hours);
end;
$$;
revoke all on function public.admin_set_restaurant_hours(uuid,jsonb) from public, anon;
grant execute on function public.admin_set_restaurant_hours(uuid,jsonb) to authenticated;

-- Resolve a restaurant member by existing profile UUID, phone, or auth email.
-- No auth user/profile is created here; account creation and phone verification remain in Auth.
create or replace function public.admin_set_restaurant_member_by_identity(
  p_restaurant_id uuid,
  p_identity text,
  p_access_level text,
  p_enabled boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_identity text := trim(coalesce(p_identity, ''));
  v_user_id uuid;
  v_profile_name text;
  v_phone text;
  v_email text;
  v_old_level text;
  v_role_id smallint;
  v_match_count integer;
begin
  if auth.uid() is null or not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'يلزم حساب المالك أو المدير لإدارة حسابات المطعم' using errcode = '42501';
  end if;
  if p_restaurant_id is null or not exists(select 1 from public.restaurants where id = p_restaurant_id) then
    raise exception 'المطعم غير موجود' using errcode = 'P0002';
  end if;
  if v_identity = '' or length(v_identity) > 320 then
    raise exception 'أدخل UUID الحساب أو رقم هاتفه أو بريده الإلكتروني' using errcode = '22023';
  end if;
  if p_enabled is null or p_access_level is null or p_access_level not in ('owner','manager','staff') then
    raise exception 'مستوى صلاحية المطعم أو حالة الربط غير صالحة' using errcode = '22023';
  end if;

  -- Serialize membership edits so two concurrent removals cannot remove every owner.
  perform 1 from public.restaurants where id = p_restaurant_id for update;

  select count(*) into v_match_count from public.profiles p left join auth.users au on au.id = p.id
  where p.id::text = v_identity or p.phone = v_identity or lower(coalesce(au.email,'')) = lower(v_identity);
  if v_match_count = 0 then raise exception 'لم يتم العثور على حساب مستخدم بهذا المعرّف؛ يجب إنشاء الحساب والتحقق منه أولاً' using errcode = 'P0002'; end if;
  if v_match_count > 1 then raise exception 'بيانات البحث تطابق أكثر من حساب؛ استخدم UUID الحساب' using errcode = '21000'; end if;

  select p.id, p.full_name, p.phone, au.email into v_user_id,v_profile_name,v_phone,v_email
  from public.profiles p left join auth.users au on au.id = p.id
  where p.id::text = v_identity or p.phone = v_identity or lower(coalesce(au.email,'')) = lower(v_identity)
  limit 1;
  if p_enabled then
    if not exists(select 1 from public.profiles where id = v_user_id and is_active) then
      raise exception 'الحساب غير نشط ولا يمكن منحه صلاحية مطعم' using errcode = '23514';
    end if;
    select access_level into v_old_level from public.restaurant_users where restaurant_id=p_restaurant_id and user_id=v_user_id;
    if v_old_level='owner' and p_access_level <> 'owner'
       and (select count(*) from public.restaurant_users where restaurant_id=p_restaurant_id and access_level='owner') <= 1 then
      raise exception 'لا يمكن تخفيض صلاحية المالك الأخير للمطعم؛ عيّن مالكاً آخر أولاً' using errcode = '23514';
    end if;
    insert into public.restaurant_users(restaurant_id,user_id,access_level)
    values(p_restaurant_id,v_user_id,p_access_level)
    on conflict(restaurant_id,user_id) do update set access_level=excluded.access_level;
    select id into v_role_id from public.roles where code='restaurant';
    if v_role_id is not null then
      insert into public.user_roles(user_id,role_id,assigned_by) values(v_user_id,v_role_id,auth.uid()) on conflict do nothing;
    end if;
    insert into public.audit_logs(actor_user_id,action,entity_table,entity_id,after_data)
    values(auth.uid(),'restaurant_member_enabled','restaurant_users',v_user_id::text,
      jsonb_build_object('restaurant_id',p_restaurant_id,'access_level',p_access_level));
    return jsonb_build_object('user_id',v_user_id,'full_name',coalesce(v_profile_name,''),'phone',v_phone,'email',v_email,'access_level',p_access_level,'enabled',true);
  end if;

  select access_level into v_old_level from public.restaurant_users where restaurant_id=p_restaurant_id and user_id=v_user_id;
  if not found then raise exception 'هذا الحساب غير مرتبط بالمطعم' using errcode = 'P0002'; end if;
  if v_old_level='owner' and (select count(*) from public.restaurant_users where restaurant_id=p_restaurant_id and access_level='owner') <= 1 then
    raise exception 'لا يمكن إزالة المالك الأخير للمطعم؛ عيّن مالكاً آخر أولاً' using errcode = '23514';
  end if;
  delete from public.restaurant_users where restaurant_id=p_restaurant_id and user_id=v_user_id;
  if not exists(select 1 from public.restaurant_users where user_id=v_user_id) then
    delete from public.user_roles ur using public.roles ro where ur.role_id=ro.id and ro.code='restaurant' and ur.user_id=v_user_id;
  end if;
  insert into public.audit_logs(actor_user_id,action,entity_table,entity_id,before_data)
  values(auth.uid(),'restaurant_member_disabled','restaurant_users',v_user_id::text,
    jsonb_build_object('restaurant_id',p_restaurant_id,'access_level',v_old_level));
  return jsonb_build_object('user_id',v_user_id,'full_name',coalesce(v_profile_name,''),'phone',v_phone,'email',v_email,'access_level',v_old_level,'enabled',false);
end;
$$;
revoke all on function public.admin_set_restaurant_member_by_identity(uuid,text,text,boolean) from public, anon;
grant execute on function public.admin_set_restaurant_member_by_identity(uuid,text,text,boolean) to authenticated;

-- Keep the older membership RPC compatible, but route it through the hardened implementation
-- so older clients cannot bypass account checks or remove/demote the restaurant's last owner.
create or replace function public.set_restaurant_member(
  p_restaurant_id uuid,
  p_user_id uuid,
  p_access_level text,
  p_enabled boolean default true
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user_id is null then
    raise exception 'معرّف حساب المستخدم مطلوب' using errcode = '22023';
  end if;
  perform public.admin_set_restaurant_member_by_identity(
    p_restaurant_id, p_user_id::text, p_access_level, p_enabled
  );
end;
$$;
revoke all on function public.set_restaurant_member(uuid,uuid,text,boolean) from public, anon;
grant execute on function public.set_restaurant_member(uuid,uuid,text,boolean) to authenticated;

-- The earlier QR trigger generates the immutable public_code. This assertion/backfill is safe
-- to run even when every restaurant already has a QR code.
insert into public.restaurant_qr_codes(restaurant_id)
select r.id from public.restaurants r
on conflict(restaurant_id) do nothing;

comment on function public.admin_get_restaurant_management() is
  'Owner/admin-only management snapshot with restaurant profiles, memberships, hours, immutable QR code and scan statistics.';
comment on function public.admin_create_managed_restaurant(text,text,text,text,text,text,double precision,double precision,bigint,integer,boolean,boolean,boolean,boolean,text) is
  'Creates an active company-managed restaurant, including WhatsApp/phone-only locations with no restaurant portal user.';


-- Restaurant users cannot use the restaurant portal when the company has disabled it.
-- Company owner/admin access is retained for central management.
create or replace function public.can_manage_restaurant(target_restaurant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_role('owner') or public.has_role('admin') or exists (
    select 1
    from public.restaurant_users ru
    join public.restaurants r on r.id = ru.restaurant_id
    where ru.restaurant_id = target_restaurant_id
      and ru.user_id = auth.uid()
      and r.restaurant_portal_enabled = true
  );
$$;

-- Owners/managers may change operational settings; staff retain normal order/menu workflows.
create or replace function public.can_manage_restaurant_settings(target_restaurant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_role('owner') or public.has_role('admin') or exists (
    select 1
    from public.restaurant_users ru
    join public.restaurants r on r.id = ru.restaurant_id
    where ru.restaurant_id = target_restaurant_id
      and ru.user_id = auth.uid()
      and ru.access_level in ('owner','manager')
      and r.restaurant_portal_enabled = true
  );
$$;

-- Schedule and basic profile settings are not editable by staff-level accounts.
drop policy if exists restaurant_hours_restaurant_manage on public.restaurant_hours;
create policy restaurant_hours_restaurant_manage on public.restaurant_hours for all
  using (public.can_manage_restaurant_settings(restaurant_id) and exists (
    select 1 from public.restaurants r where r.id = restaurant_id and r.status = 'active'
  ))
  with check (public.can_manage_restaurant_settings(restaurant_id) and exists (
    select 1 from public.restaurants r where r.id = restaurant_id and r.status = 'active'
  ));

drop policy if exists restaurants_linked_profile_update on public.restaurants;
create policy restaurants_linked_profile_update on public.restaurants for update
  using (public.can_manage_restaurant_settings(id) and status = 'active')
  with check (public.can_manage_restaurant_settings(id) and status = 'active');

-- Per-restaurant server-side channel and activation enforcement for all order insertion paths.
-- The direct-delivery channel is independent of a registered restaurant's ordering channels.
create or replace function public.enforce_restaurant_order_channel_settings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_restaurant public.restaurants%rowtype;
begin
  if new.restaurant_id is null or new.order_channel = 'direct' then
    return new;
  end if;

  select * into v_restaurant
  from public.restaurants
  where id = new.restaurant_id
  for share;

  if not found then
    raise exception 'المطعم المرتبط بالطلب غير موجود' using errcode = '23503';
  end if;
  if v_restaurant.status <> 'active' then
    raise exception 'المطعم غير نشط ولا يستقبل طلبات جديدة حالياً' using errcode = '55000';
  end if;

  if coalesce(new.order_channel, 'platform') = 'platform' and not v_restaurant.online_orders_enabled then
    raise exception 'الطلب الإلكتروني غير مفعل لهذا المطعم' using errcode = '55000';
  elsif new.order_channel = 'whatsapp' and not v_restaurant.whatsapp_orders_enabled then
    raise exception 'الطلب عبر واتساب غير مفعل لهذا المطعم' using errcode = '55000';
  elsif new.order_channel = 'phone' and not v_restaurant.phone_orders_enabled then
    raise exception 'الطلب عبر الهاتف غير مفعل لهذا المطعم' using errcode = '55000';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_restaurant_order_channel_settings on public.orders;
create trigger trg_enforce_restaurant_order_channel_settings
before insert or update of restaurant_id, order_channel on public.orders
for each row execute function public.enforce_restaurant_order_channel_settings();

comment on table public.restaurant_management_private is
  'Private owner/admin-only restaurant notes; separated from the publicly readable restaurant profile.';
comment on function public.enforce_restaurant_order_channel_settings() is
  'Blocks new orders for inactive restaurants or disabled per-restaurant order channels; existing orders remain unchanged.';
comment on function public.can_manage_restaurant_settings(uuid) is
  'True for company owner/admin and restaurant owner/manager accounts with an enabled restaurant portal; staff cannot edit hours or profile settings.';
