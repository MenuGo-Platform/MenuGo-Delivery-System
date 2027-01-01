-- Driver registration now requires a vehicle model and color, and profile changes
-- remain approval-gated. Legacy applications are kept valid; all new write paths
-- validate the required vehicle fields before inserting an application.

alter table public.driver_applications
  add column if not exists vehicle_model text,
  add column if not exists vehicle_color text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'driver_applications_vehicle_model_length_check'
      and conrelid = 'public.driver_applications'::regclass
  ) then
    alter table public.driver_applications
      add constraint driver_applications_vehicle_model_length_check
      check (vehicle_model is null or length(btrim(vehicle_model)) between 1 and 100);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'driver_applications_vehicle_color_length_check'
      and conrelid = 'public.driver_applications'::regclass
  ) then
    alter table public.driver_applications
      add constraint driver_applications_vehicle_color_length_check
      check (vehicle_color is null or length(btrim(vehicle_color)) between 1 and 60);
  end if;
end;
$$;

-- Disable the legacy seven-argument RPC: it cannot collect the newly required
-- vehicle details. Keep the signature reserved so older clients receive a clear
-- permission error instead of silently creating incomplete applications.
revoke all on function public.submit_driver_application_secure(text,text,text,text,text,text,text)
  from public, anon, authenticated;

create or replace function public.submit_driver_application_secure(
  p_full_name text,
  p_phone text,
  p_governorate text,
  p_city text,
  p_email text,
  p_vehicle_type text,
  p_plate_number text,
  p_vehicle_model text,
  p_vehicle_color text,
  p_recovery_secret text
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if nullif(btrim(coalesce(p_full_name, '')), '') is null
     or length(btrim(p_full_name)) not between 2 and 100
     or p_phone is null
     or left(p_phone, 1) <> '+'
     or length(p_phone) not between 9 and 16
     or substring(p_phone from 2) ~ '[^0-9]'
     or nullif(btrim(coalesce(p_city, '')), '') is null
     or length(btrim(p_city)) > 100
     or nullif(btrim(coalesce(p_governorate, '')), '') is null
     or not exists (
       select 1 from public.governorates g
       where g.name_ar = btrim(p_governorate) and g.is_active
     )
     or p_vehicle_type is null or p_vehicle_type not in ('bicycle','motorcycle','car','van','other')
     or nullif(btrim(coalesce(p_plate_number, '')), '') is null
     or length(btrim(p_plate_number)) > 40
     or nullif(btrim(coalesce(p_vehicle_model, '')), '') is null
     or length(btrim(p_vehicle_model)) > 100
     or nullif(btrim(coalesce(p_vehicle_color, '')), '') is null
     or length(btrim(p_vehicle_color)) > 60
     or length(coalesce(p_recovery_secret, '')) < 8 then
    raise exception 'بيانات التسجيل والمركبة غير مكتملة أو غير صالحة' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.driver_applications a
    where a.user_id = v_uid and a.status in ('pending','under_review')
  ) then
    raise exception 'لديك طلب انضمام قيد المراجعة بالفعل' using errcode = '23505';
  end if;

  insert into public.driver_applications (
    user_id, full_name, phone, governorate, city, email,
    vehicle_type, vehicle_plate_number, vehicle_model, vehicle_color, recovery_secret_hash
  )
  values (
    v_uid, btrim(p_full_name), btrim(p_phone), btrim(p_governorate), btrim(p_city),
    nullif(lower(btrim(coalesce(p_email, ''))), ''),
    p_vehicle_type, btrim(p_plate_number), btrim(p_vehicle_model), btrim(p_vehicle_color),
    extensions.crypt(p_recovery_secret, extensions.gen_salt('bf'))
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.submit_driver_application_secure(text,text,text,text,text,text,text,text,text,text)
  from public, anon;
grant execute on function public.submit_driver_application_secure(text,text,text,text,text,text,text,text,text,text)
  to authenticated;

-- Carry the newly required model/color to the vehicle created when operations
-- approves a driver application.
create or replace function public.create_driver_vehicle_from_application()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_app public.driver_applications%rowtype;
  v_vehicle uuid;
begin
  if new.vehicle_id is not null or new.application_id is null then
    return new;
  end if;

  select * into v_app
  from public.driver_applications
  where id = new.application_id;

  if not found or v_app.vehicle_type is null then
    return new;
  end if;

  insert into public.vehicles (
    owner_user_id, vehicle_type, model, color, plate_number, is_active
  )
  values (
    new.user_id, v_app.vehicle_type, v_app.vehicle_model, v_app.vehicle_color,
    v_app.vehicle_plate_number, true
  )
  returning id into v_vehicle;

  new.vehicle_id := v_vehicle;
  return new;
end;
$$;

-- Allow the driver's governorate and vehicle model/color to be requested for
-- review. Manufacturer is intentionally no longer an editable profile field.
create or replace function public.submit_driver_profile_change_request(p_changes jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_driver_id uuid;
  v_key text;
  v_value text;
  v_id uuid;
begin
  if v_user_id is null then
    raise exception 'يجب تسجيل الدخول أولاً';
  end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' or p_changes = '{}'::jsonb then
    raise exception 'لا توجد تعديلات لإرسالها';
  end if;
  if exists (
    select 1 from public.driver_profile_change_requests r
    where r.user_id = v_user_id and r.status = 'pending'
  ) then
    raise exception 'لديك طلب تعديل قيد المراجعة بالفعل';
  end if;
  if not exists (select 1 from public.driver_applications a where a.user_id = v_user_id)
     and not exists (select 1 from public.drivers d where d.user_id = v_user_id) then
    raise exception 'لا يوجد طلب انضمام أو ملف سائق لهذا الحساب';
  end if;

  select d.id into v_driver_id
  from public.drivers d
  where d.user_id = v_user_id
  limit 1;

  for v_key in select jsonb_object_keys(p_changes) loop
    if v_key not in ('full_name','email','governorate','city','vehicle_type','plate_number','model','color') then
      raise exception 'حقل غير مسموح تعديله: %', v_key;
    end if;
    v_value := nullif(btrim(p_changes ->> v_key), '');

    if v_key = 'full_name' and (v_value is null or length(v_value) not between 2 and 100) then
      raise exception 'الاسم غير صالح';
    end if;
    if v_key = 'email' and v_value is not null
       and (length(v_value) > 254 or v_value !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') then
      raise exception 'البريد الإلكتروني غير صالح';
    end if;
    if v_key = 'governorate' and (
      v_value is null or length(v_value) > 100
      or not exists (select 1 from public.governorates g where g.name_ar = v_value and g.is_active)
    ) then
      raise exception 'المحافظة غير صالحة أو غير مفعّلة';
    end if;
    if v_key = 'city' and (v_value is null or length(v_value) > 100) then
      raise exception 'المدينة غير صالحة';
    end if;
    if v_key = 'vehicle_type' and (v_value is null or v_value not in ('bicycle','motorcycle','car','van','other')) then
      raise exception 'نوع المركبة غير صالح';
    end if;
    if v_key = 'plate_number' and (v_value is null or length(v_value) > 100) then
      raise exception 'رقم المركبة غير صالح';
    end if;
    if v_key in ('model','color') and (v_value is null or length(v_value) > 100) then
      raise exception 'طراز المركبة ولونها مطلوبان';
    end if;
  end loop;

  insert into public.driver_profile_change_requests(user_id, driver_id, requested_changes)
  values (v_user_id, v_driver_id, p_changes)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.admin_review_driver_profile_change_request(
  p_request_id uuid,
  p_decision text,
  p_rejection_reason text default null
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.driver_profile_change_requests%rowtype;
  v_changes jsonb;
begin
  if auth.uid() is null or not (
    public.has_role('owner') or public.has_role('admin') or public.has_role('operations')
  ) then
    raise exception 'غير مصرح لك بمراجعة طلبات تعديل السائقين';
  end if;
  if p_decision not in ('approved','rejected') then
    raise exception 'قرار المراجعة غير صالح';
  end if;

  select * into v_request
  from public.driver_profile_change_requests
  where id = p_request_id
  for update;

  if not found or v_request.status <> 'pending' then
    raise exception 'الطلب غير موجود أو تمت مراجعته مسبقاً';
  end if;

  v_changes := v_request.requested_changes;

  if p_decision = 'approved' then
    update public.profiles
    set full_name = coalesce(v_changes ->> 'full_name', full_name),
        email = case when v_changes ? 'email' then nullif(v_changes ->> 'email', '') else email end,
        updated_at = now()
    where id = v_request.user_id;

    update public.driver_applications
    set full_name = coalesce(v_changes ->> 'full_name', full_name),
        email = case when v_changes ? 'email' then nullif(v_changes ->> 'email', '') else email end,
        governorate = coalesce(v_changes ->> 'governorate', governorate),
        city = coalesce(v_changes ->> 'city', city),
        vehicle_type = coalesce(v_changes ->> 'vehicle_type', vehicle_type),
        vehicle_plate_number = case when v_changes ? 'plate_number' then nullif(v_changes ->> 'plate_number', '') else vehicle_plate_number end,
        vehicle_model = case when v_changes ? 'model' then nullif(v_changes ->> 'model', '') else vehicle_model end,
        vehicle_color = case when v_changes ? 'color' then nullif(v_changes ->> 'color', '') else vehicle_color end,
        updated_at = now()
    where user_id = v_request.user_id;

    update public.vehicles v
    set vehicle_type = coalesce(v_changes ->> 'vehicle_type', v.vehicle_type),
        plate_number = case when v_changes ? 'plate_number' then nullif(v_changes ->> 'plate_number', '') else v.plate_number end,
        model = case when v_changes ? 'model' then nullif(v_changes ->> 'model', '') else v.model end,
        color = case when v_changes ? 'color' then nullif(v_changes ->> 'color', '') else v.color end,
        updated_at = now()
    from public.drivers d
    where d.user_id = v_request.user_id
      and v_request.driver_id = d.id
      and v.id = d.vehicle_id;
  end if;

  update public.driver_profile_change_requests
  set status = p_decision,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      rejection_reason = case when p_decision = 'rejected' then nullif(btrim(p_rejection_reason), '') else null end,
      updated_at = now()
  where id = p_request_id;
end;
$$;

revoke all on function public.submit_driver_profile_change_request(jsonb) from public, anon;
grant execute on function public.submit_driver_profile_change_request(jsonb) to authenticated;
revoke all on function public.admin_review_driver_profile_change_request(uuid,text,text) from public, anon;
grant execute on function public.admin_review_driver_profile_change_request(uuid,text,text) to authenticated;
