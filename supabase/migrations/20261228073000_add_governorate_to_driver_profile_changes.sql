create or replace function public.submit_driver_profile_change_request(p_changes jsonb)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare v_user_id uuid := auth.uid(); v_driver_id uuid; v_key text; v_value text; v_id uuid;
begin
  if v_user_id is null then raise exception 'يجب تسجيل الدخول أولاً'; end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' or p_changes = '{}'::jsonb then raise exception 'لا توجد تعديلات لإرسالها'; end if;
  if exists (select 1 from public.driver_profile_change_requests r where r.user_id = v_user_id and r.status = 'pending') then raise exception 'لديك طلب تعديل قيد المراجعة بالفعل'; end if;
  if not exists (select 1 from public.driver_applications a where a.user_id = v_user_id) and not exists (select 1 from public.drivers d where d.user_id = v_user_id) then raise exception 'لا يوجد طلب انضمام أو ملف سائق لهذا الحساب'; end if;
  select d.id into v_driver_id from public.drivers d where d.user_id = v_user_id limit 1;
  for v_key in select jsonb_object_keys(p_changes) loop
    if v_key not in ('full_name','email','city','governorate','vehicle_type','plate_number','make','model','color') then raise exception 'حقل غير مسموح تعديله: %', v_key; end if;
    v_value := nullif(btrim(p_changes->>v_key), '');
    if v_key = 'full_name' and (v_value is null or length(v_value) < 2 or length(v_value) > 100) then raise exception 'الاسم غير صالح'; end if;
    if v_key = 'email' and v_value is not null and (length(v_value) > 254 or v_value !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') then raise exception 'البريد الإلكتروني غير صالح'; end if;
    if v_key = 'city' and (v_value is null or length(v_value) > 100) then raise exception 'المدينة غير صالحة'; end if;
    if v_key = 'governorate' and (v_value is null or not exists (select 1 from public.governorates g where g.name_ar = v_value and g.is_active)) then raise exception 'المحافظة غير صالحة أو غير مفعّلة'; end if;
    if v_key = 'vehicle_type' and v_value not in ('bicycle','motorcycle','car','van','other') then raise exception 'نوع المركبة غير صالح'; end if;
    if v_key in ('plate_number','make','model','color') and length(coalesce(v_value,'')) > 100 then raise exception 'قيمة بيانات المركبة طويلة جداً'; end if;
  end loop;
  insert into public.driver_profile_change_requests(user_id, driver_id, requested_changes) values (v_user_id, v_driver_id, p_changes) returning id into v_id;
  return v_id;
end;
$function$;

create or replace function public.admin_review_driver_profile_change_request(p_request_id uuid, p_decision text, p_rejection_reason text default null)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare v_request public.driver_profile_change_requests%rowtype; v_changes jsonb;
begin
  if auth.uid() is null or not (public.has_role('owner') or public.has_role('admin') or public.has_role('operations')) then raise exception 'غير مصرح لك بمراجعة طلبات تعديل السائقين'; end if;
  if p_decision not in ('approved','rejected') then raise exception 'قرار المراجعة غير صالح'; end if;
  select * into v_request from public.driver_profile_change_requests where id = p_request_id for update;
  if not found or v_request.status <> 'pending' then raise exception 'الطلب غير موجود أو تمت مراجعته مسبقاً'; end if;
  v_changes := v_request.requested_changes;
  if p_decision = 'approved' then
    update public.profiles set full_name = coalesce(v_changes->>'full_name', full_name), email = case when v_changes ? 'email' then nullif(v_changes->>'email','') else email end, updated_at = now() where id = v_request.user_id;
    update public.driver_applications set full_name = coalesce(v_changes->>'full_name', full_name), email = case when v_changes ? 'email' then nullif(v_changes->>'email','') else email end, city = coalesce(v_changes->>'city', city), governorate = coalesce(v_changes->>'governorate', governorate), vehicle_type = coalesce(v_changes->>'vehicle_type', vehicle_type), vehicle_plate_number = case when v_changes ? 'plate_number' then nullif(v_changes->>'plate_number','') else vehicle_plate_number end, updated_at = now() where user_id = v_request.user_id;
    update public.vehicles v set vehicle_type = coalesce(v_changes->>'vehicle_type', v.vehicle_type), plate_number = case when v_changes ? 'plate_number' then nullif(v_changes->>'plate_number','') else v.plate_number end, make = case when v_changes ? 'make' then nullif(v_changes->>'make','') else v.make end, model = case when v_changes ? 'model' then nullif(v_changes->>'model','') else v.model end, color = case when v_changes ? 'color' then nullif(v_changes->>'color','') else v.color end, updated_at = now()
    from public.drivers d where d.user_id = v_request.user_id and v_request.driver_id = d.id and v.id = d.vehicle_id;
  end if;
  update public.driver_profile_change_requests set status = p_decision, reviewed_by = auth.uid(), reviewed_at = now(), rejection_reason = case when p_decision = 'rejected' then nullif(btrim(p_rejection_reason),'') else null end, updated_at = now() where id = p_request_id;
end;
$function$;