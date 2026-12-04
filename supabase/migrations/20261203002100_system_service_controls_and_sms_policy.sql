-- Session 21: centrally managed order services and customer phone verification policy.
-- Defaults preserve the behavior of the Session 20 handoff: all order services remain enabled.
create table if not exists public.system_settings (
  setting_key text primary key check (setting_key in (
    'restaurant_online_order','whatsapp_order','phone_order','direct_delivery',
    'self_pickup','driver_order_restaurant','sms_phone_verification'
  )),
  enabled boolean not null,
  updated_by uuid,
  updated_at timestamptz not null default now()
);

insert into public.system_settings(setting_key,enabled) values
 ('restaurant_online_order',true),('whatsapp_order',true),('phone_order',true),
 ('direct_delivery',true),('self_pickup',true),('driver_order_restaurant',true),
 ('sms_phone_verification',true)
on conflict (setting_key) do nothing;

create table if not exists public.system_setting_audit (
  id bigint generated always as identity primary key,
  setting_key text not null check (setting_key in (
    'restaurant_online_order','whatsapp_order','phone_order','direct_delivery',
    'self_pickup','driver_order_restaurant','sms_phone_verification'
  )),
  old_enabled boolean not null,
  new_enabled boolean not null,
  changed_by uuid,
  changed_at timestamptz not null default now(),
  change_source text not null default 'admin_dashboard'
);
create index if not exists system_setting_audit_key_date_idx
  on public.system_setting_audit(setting_key,changed_at desc);

alter table public.system_settings enable row level security;
alter table public.system_setting_audit enable row level security;
revoke all on public.system_settings from anon, authenticated;
revoke all on public.system_setting_audit from anon, authenticated;

create or replace function public.is_system_setting_enabled(p_setting_key text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select s.enabled from public.system_settings s where s.setting_key=p_setting_key),false);
$$;
revoke all on function public.is_system_setting_enabled(text) from public,anon,authenticated;

create or replace function public.customer_phone_verification_required()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_system_setting_enabled('sms_phone_verification');
$$;
revoke all on function public.customer_phone_verification_required() from public;
grant execute on function public.customer_phone_verification_required() to anon,authenticated;

create or replace function public.admin_get_system_settings()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_settings jsonb; v_audit jsonb;
begin
  if not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'ليست لديك صلاحية إدارة إعدادات النظام' using errcode='42501';
  end if;
  select coalesce(jsonb_object_agg(setting_key, jsonb_build_object(
    'enabled',enabled,'updated_at',updated_at,'updated_by',updated_by
  )),'{}'::jsonb) into v_settings from public.system_settings;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',a.id,'setting_key',a.setting_key,'old_enabled',a.old_enabled,
    'new_enabled',a.new_enabled,'changed_by',a.changed_by,'changed_at',a.changed_at,
    'actor_name',p.full_name
  ) order by a.changed_at desc,a.id desc),'[]'::jsonb)
  into v_audit
  from (select * from public.system_setting_audit order by changed_at desc,id desc limit 100) a
  left join public.profiles p on p.id=a.changed_by;
  return jsonb_build_object('settings',v_settings,'audit',v_audit);
end $$;
revoke all on function public.admin_get_system_settings() from public,anon;
grant execute on function public.admin_get_system_settings() to authenticated;

create or replace function public.admin_set_system_setting(p_setting_key text,p_enabled boolean)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_old boolean; v_actor uuid := auth.uid();
begin
  if v_actor is null or not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'ليست لديك صلاحية تغيير إعدادات النظام' using errcode='42501';
  end if;
  if p_setting_key is null or p_setting_key not in (
    'restaurant_online_order','whatsapp_order','phone_order','direct_delivery',
    'self_pickup','driver_order_restaurant','sms_phone_verification'
  ) or p_enabled is null then
    raise exception 'مفتاح الإعداد أو قيمته غير صالحين' using errcode='22023';
  end if;
  select enabled into v_old from public.system_settings where setting_key=p_setting_key for update;
  if not found then raise exception 'الإعداد غير موجود' using errcode='P0002'; end if;
  if v_old is distinct from p_enabled then
    update public.system_settings set enabled=p_enabled,updated_by=v_actor,updated_at=now()
      where setting_key=p_setting_key;
    insert into public.system_setting_audit(setting_key,old_enabled,new_enabled,changed_by)
      values(p_setting_key,v_old,p_enabled,v_actor);
  end if;
  return jsonb_build_object('setting_key',p_setting_key,'enabled',p_enabled);
end $$;
revoke all on function public.admin_set_system_setting(text,boolean) from public,anon;
grant execute on function public.admin_set_system_setting(text,boolean) to authenticated;

-- Server-side enforcement for every newly inserted order, regardless of which client calls an RPC.
-- Existing orders and their active assignments are deliberately untouched.
create or replace function public.enforce_order_service_settings()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.order_channel='platform' and not public.is_system_setting_enabled('restaurant_online_order') then
    raise exception 'الطلب الإلكتروني من المطاعم متوقف حالياً' using errcode='55000';
  elsif new.order_channel='whatsapp' and not public.is_system_setting_enabled('whatsapp_order') then
    raise exception 'الطلب عبر واتساب متوقف حالياً' using errcode='55000';
  elsif new.order_channel='phone' and not public.is_system_setting_enabled('phone_order') then
    raise exception 'الطلب عبر الهاتف متوقف حالياً' using errcode='55000';
  elsif new.order_channel='direct' and not public.is_system_setting_enabled('direct_delivery') then
    raise exception 'خدمة الدليفري المباشر متوقفة حالياً' using errcode='55000';
  end if;
  if new.fulfillment_type='pickup' and not public.is_system_setting_enabled('self_pickup') then
    raise exception 'خدمة الاستلام الذاتي متوقفة حالياً' using errcode='55000';
  end if;
  return new;
end $$;
drop trigger if exists trg_enforce_order_service_settings on public.orders;
create trigger trg_enforce_order_service_settings
before insert on public.orders
for each row execute function public.enforce_order_service_settings();

-- The "driver calls the restaurant for the customer" phone-order path is a separately switchable service.
create or replace function public.enforce_driver_restaurant_order_setting()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.contact_mode='driver_calls'
     and not public.is_system_setting_enabled('driver_order_restaurant') then
    raise exception 'خدمة طلب السائق للطعام من المطعم متوقفة حالياً' using errcode='55000';
  end if;
  return new;
end $$;
drop trigger if exists trg_enforce_driver_restaurant_order_setting on public.phone_order_details;
create trigger trg_enforce_driver_restaurant_order_setting
before insert on public.phone_order_details
for each row execute function public.enforce_driver_restaurant_order_setting();

comment on table public.system_settings is
  'Session 21: authoritative server-side switches for order services and phone verification policy.';
comment on table public.system_setting_audit is
  'Append-only audit history of system setting changes; historical orders are never modified.';

create or replace function public.get_enabled_order_services()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'restaurant_online_order',public.is_system_setting_enabled('restaurant_online_order'),
    'whatsapp_order',public.is_system_setting_enabled('whatsapp_order'),
    'phone_order',public.is_system_setting_enabled('phone_order'),
    'direct_delivery',public.is_system_setting_enabled('direct_delivery'),
    'self_pickup',public.is_system_setting_enabled('self_pickup'),
    'driver_order_restaurant',public.is_system_setting_enabled('driver_order_restaurant')
  );
$$;
revoke all on function public.get_enabled_order_services() from public;
grant execute on function public.get_enabled_order_services() to anon,authenticated;
