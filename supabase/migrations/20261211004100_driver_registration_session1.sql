-- Session 1: driver registration additions. Existing application/driver data is preserved.
alter table public.driver_applications
  add column if not exists email text,
  add column if not exists vehicle_type text check (vehicle_type is null or vehicle_type in ('bicycle','motorcycle','car','van','other')),
  add column if not exists vehicle_plate_number text,
  add column if not exists recovery_secret_hash text;

-- Keep recovery secrets as one-way hashes only; plaintext is never stored.
create or replace function public.submit_driver_application_secure(
  p_full_name text,
  p_phone text,
  p_city text,
  p_email text,
  p_vehicle_type text,
  p_plate_number text,
  p_recovery_secret text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if nullif(trim(coalesce(p_full_name,'')),'') is null
     or nullif(trim(coalesce(p_city,'')),'') is null
     or nullif(trim(coalesce(p_plate_number,'')),'') is null
     or p_vehicle_type not in ('bicycle','motorcycle','car','van','other')
     or length(coalesce(p_recovery_secret,'')) < 8 then
    raise exception 'بيانات التسجيل غير مكتملة أو رمز الاستعادة قصير' using errcode='22023';
  end if;
  if exists(select 1 from public.driver_applications a where a.user_id=v_uid and a.status in ('pending','under_review')) then
    raise exception 'لديك طلب انضمام قيد المراجعة بالفعل' using errcode='23505';
  end if;
  insert into public.driver_applications(
    user_id,full_name,phone,city,email,vehicle_type,vehicle_plate_number,recovery_secret_hash
  ) values (
    v_uid,trim(p_full_name),trim(p_phone),trim(p_city),nullif(trim(coalesce(p_email,'')),''),
    p_vehicle_type,trim(p_plate_number),extensions.crypt(p_recovery_secret,extensions.gen_salt('bf'))
  ) returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.submit_driver_application_secure(text,text,text,text,text,text,text) from public,anon;
grant execute on function public.submit_driver_application_secure(text,text,text,text,text,text,text) to authenticated;

-- Create and link the selected vehicle when an approved driver record is first created.
create or replace function public.create_driver_vehicle_from_application()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_app public.driver_applications%rowtype; v_vehicle uuid;
begin
  if new.vehicle_id is not null or new.application_id is null then return new; end if;
  select * into v_app from public.driver_applications where id=new.application_id;
  if not found or v_app.vehicle_type is null then return new; end if;
  insert into public.vehicles(owner_user_id,vehicle_type,plate_number,is_active)
  values(new.user_id,v_app.vehicle_type,v_app.vehicle_plate_number,true)
  returning id into v_vehicle;
  new.vehicle_id := v_vehicle;
  return new;
end;
$$;
drop trigger if exists drivers_create_vehicle_from_application on public.drivers;
create trigger drivers_create_vehicle_from_application
before insert on public.drivers
for each row execute function public.create_driver_vehicle_from_application();

-- Driver-facing preferences expose Push and email only. Legacy SMS/WhatsApp rows remain untouched.
create or replace function public.get_my_notification_preferences()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_result jsonb;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode='28000'; end if;
  select jsonb_object_agg(ch.channel,coalesce(pref.enabled,false)) into v_result
  from (values ('push'),('email')) ch(channel)
  left join public.user_notification_preferences pref on pref.user_id=v_uid and pref.channel=ch.channel;
  return coalesce(v_result,'{}'::jsonb);
end;
$$;
revoke all on function public.get_my_notification_preferences() from public,anon;
grant execute on function public.get_my_notification_preferences() to authenticated;

create or replace function public.set_my_notification_preference(p_channel text,p_enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_user auth.users%rowtype;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if p_channel not in ('push','email') or p_enabled is null then
    raise exception 'قناة الإشعار أو قيمتها غير صالحة' using errcode='22023';
  end if;
  select * into v_user from auth.users where id=v_uid;
  if p_enabled and p_channel='email' and (v_user.email is null or v_user.email_confirmed_at is null) then
    raise exception 'يجب توثيق البريد الإلكتروني قبل تفعيل إشعارات البريد' using errcode='22023';
  elsif p_enabled and p_channel='push' and not exists(
    select 1 from public.device_push_tokens t where t.user_id=v_uid and t.is_active
  ) then
    raise exception 'لم يتم تسجيل جهاز لاستقبال إشعارات Push' using errcode='22023';
  end if;
  insert into public.user_notification_preferences(user_id,channel,enabled,updated_at)
  values(v_uid,p_channel,p_enabled,now())
  on conflict(user_id,channel) do update set enabled=excluded.enabled,updated_at=now();
end;
$$;
revoke all on function public.set_my_notification_preference(text,boolean) from public,anon;
grant execute on function public.set_my_notification_preference(text,boolean) to authenticated;
