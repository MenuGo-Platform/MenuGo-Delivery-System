-- Session 37: centralized notification preferences, provider controls, delivery queue and audit.
-- Provider secrets are intentionally NOT stored in PostgreSQL; configure them as Cloudflare Worker secrets.

-- WhatsApp is a notification channel, distinct from the WhatsApp order intake channel.
alter table public.notifications drop constraint if exists notifications_channel_check;
alter table public.notifications add constraint notifications_channel_check
  check (channel in ('in_app','push','sms','email','whatsapp'));

alter table public.notifications
  add column if not exists provider text,
  add column if not exists locked_at timestamptz,
  add column if not exists failed_at timestamptz;

-- Clients may only mark their own in-app notification as read. They cannot spoof
-- provider outcomes, retry counters, channels, event keys, or queue metadata.
revoke insert,update,delete on public.notifications from anon,authenticated;
grant update(read_at) on public.notifications to authenticated;

create index if not exists notifications_external_queue_idx
  on public.notifications(delivery_status, next_attempt_at, created_at)
  where channel <> 'in_app' and delivery_status in ('queued','failed');

create table if not exists public.notification_channel_settings (
  channel text primary key check (channel in ('push','sms','email','whatsapp')),
  provider text not null check (provider in ('expo','twilio','sendgrid','meta_cloud')),
  is_enabled boolean not null default false,
  integration_status text not null default 'not_configured'
    check (integration_status in ('not_configured','sandbox','verified','disabled')),
  last_verified_at timestamptz,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint notification_channel_verified_before_enable
    check (not is_enabled or integration_status = 'verified')
);

insert into public.notification_channel_settings(channel,provider,is_enabled,integration_status)
values
  ('push','expo',false,'not_configured'),
  ('sms','twilio',false,'not_configured'),
  ('email','sendgrid',false,'not_configured'),
  ('whatsapp','meta_cloud',false,'not_configured')
on conflict (channel) do nothing;

create table if not exists public.notification_templates (
  id uuid primary key default gen_random_uuid(),
  event_key text not null check (length(trim(event_key)) between 2 and 120),
  channel text not null check (channel in ('push','sms','email','whatsapp')),
  title_template text not null check (length(title_template) between 1 and 160),
  body_template text not null check (length(body_template) between 1 and 1200),
  is_enabled boolean not null default true,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique(event_key,channel)
);

-- Placeholders {{title}}, {{body}}, and {{order_number}} are replaced by the fan-out function.
insert into public.notification_templates(event_key,channel,title_template,body_template)
select event_key, channel, '{{title}}', '{{body}}'
from (values
  ('order_placed'),('order_status:confirmed'),('order_status:preparing'),('order_status:ready'),
  ('order_status:assigned'),('order_status:picked_up'),('order_status:on_the_way'),
  ('order_status:delivered'),('order_status:cancelled'),('order_status:failed'),
  ('driver_accepted'),('assignment_accepted'),('driver_assignment_offered'),
  ('support_ticket_created'),('support_customer_reply'),('support_team_reply'),('support_ticket_assigned'),
  ('phone_order_quote'),('phone_order_approved'),('phone_order_unavailable')
) as events(event_key)
cross join (values ('push'),('sms'),('email'),('whatsapp')) as channels(channel)
on conflict (event_key,channel) do nothing;

create table if not exists public.user_notification_preferences (
  user_id uuid not null references public.profiles(id) on delete cascade,
  channel text not null check (channel in ('push','sms','email','whatsapp')),
  enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key(user_id,channel)
);

create table if not exists public.device_push_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  push_token text not null unique check (push_token ~ '^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$'),
  platform text not null check (platform in ('android','ios','web','other')),
  is_active boolean not null default true,
  last_registered_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists device_push_tokens_user_active_idx
  on public.device_push_tokens(user_id,is_active,last_registered_at desc);

-- Separate company test-device registry. It does not reassign a driver's/customer's own token.
create table if not exists public.notification_test_push_tokens (
  admin_user_id uuid not null references public.profiles(id) on delete cascade,
  push_token text primary key check (push_token ~ '^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$'),
  platform text not null check (platform in ('android','ios','web','other')),
  registered_at timestamptz not null default now()
);

alter table public.notification_channel_settings enable row level security;
alter table public.notification_templates enable row level security;
alter table public.user_notification_preferences enable row level security;
alter table public.device_push_tokens enable row level security;
alter table public.notification_test_push_tokens enable row level security;

create policy user_notification_preferences_read_self
  on public.user_notification_preferences for select to authenticated
  using (user_id = auth.uid());
create policy device_push_tokens_read_self
  on public.device_push_tokens for select to authenticated
  using (user_id = auth.uid());

revoke all on public.notification_channel_settings from anon,authenticated;
revoke all on public.notification_templates from anon,authenticated;
revoke insert,update,delete on public.user_notification_preferences from anon,authenticated;
revoke insert,update,delete on public.device_push_tokens from anon,authenticated;
revoke all on public.notification_test_push_tokens from anon,authenticated;
grant select on public.user_notification_preferences,public.device_push_tokens to authenticated;

create or replace function public.get_my_notification_preferences()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_result jsonb;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode='28000'; end if;
  select jsonb_object_agg(ch.channel,coalesce(pref.enabled,false)) into v_result
  from (values ('push'),('sms'),('email'),('whatsapp')) ch(channel)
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
  if p_channel not in ('push','sms','email','whatsapp') or p_enabled is null then
    raise exception 'قناة الإشعار أو قيمتها غير صالحة' using errcode='22023';
  end if;
  select * into v_user from auth.users where id=v_uid;
  if p_enabled and p_channel='sms' and (v_user.phone is null or v_user.phone_confirmed_at is null) then
    raise exception 'يجب توثيق رقم الهاتف قبل تفعيل رسائل SMS' using errcode='22023';
  elsif p_enabled and p_channel='whatsapp' and (v_user.phone is null or v_user.phone_confirmed_at is null) then
    raise exception 'يجب توثيق رقم الهاتف قبل تفعيل إشعارات واتساب' using errcode='22023';
  elsif p_enabled and p_channel='email' and (v_user.email is null or v_user.email_confirmed_at is null) then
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

create or replace function public.register_my_push_token(p_token text,p_platform text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_id uuid;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if p_token is null or p_token !~ '^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$'
     or p_platform not in ('android','ios','web','other') then
    raise exception 'بيانات جهاز Push غير صالحة' using errcode='22023';
  end if;
  insert into public.device_push_tokens(user_id,push_token,platform,is_active,last_registered_at)
  values(v_uid,p_token,p_platform,true,now())
  on conflict(push_token) do update set user_id=excluded.user_id,platform=excluded.platform,is_active=true,last_registered_at=now()
  returning id into v_id;
  insert into public.user_notification_preferences(user_id,channel,enabled,updated_at)
  values(v_uid,'push',true,now())
  on conflict(user_id,channel) do update set enabled=true,updated_at=now();
  return v_id;
end;
$$;
revoke all on function public.register_my_push_token(text,text) from public,anon;
grant execute on function public.register_my_push_token(text,text) to authenticated;

create or replace function public.remove_my_push_token(p_token text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Authentication required' using errcode='28000'; end if;
  update public.device_push_tokens set is_active=false where user_id=v_uid and push_token=p_token;
  if not exists(select 1 from public.device_push_tokens where user_id=v_uid and is_active) then
    insert into public.user_notification_preferences(user_id,channel,enabled,updated_at)
    values(v_uid,'push',false,now())
    on conflict(user_id,channel) do update set enabled=false,updated_at=now();
  end if;
end;
$$;
revoke all on function public.remove_my_push_token(text) from public,anon;
grant execute on function public.remove_my_push_token(text) to authenticated;

create or replace function public.notification_template_event_key(p_event_key text)
returns text language sql immutable set search_path = '' as $$
  select case when p_event_key like 'order_status:%'
    then split_part(p_event_key,':',1)||':'||split_part(p_event_key,':',2)
    else split_part(p_event_key,':',1) end;
$$;
revoke all on function public.notification_template_event_key(text) from public,anon,authenticated;

-- Add stable support event keys to legacy notification inserts from Session 32.
-- This enables editable templates without changing the original support workflows.
create or replace function public.assign_support_notification_event_key()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.channel='in_app' and new.event_key is null and new.data ? 'ticket_id' then
    new.event_key := case new.title
      when 'شكوى جديدة' then 'support_ticket_created:'||coalesce(new.data->>'ticket_id','unknown')
      when 'رد جديد من العميل' then 'support_customer_reply:'||coalesce(new.data->>'ticket_id','unknown')
      when 'رد من فريق الدعم' then 'support_team_reply:'||coalesce(new.data->>'ticket_id','unknown')
      when 'تم تعيين شكوى لك' then 'support_ticket_assigned:'||coalesce(new.data->>'ticket_id','unknown')
      else new.event_key end;
  end if;
  return new;
end;
$$;
revoke all on function public.assign_support_notification_event_key() from public,anon,authenticated;
drop trigger if exists trg_assign_support_notification_event_key on public.notifications;
create trigger trg_assign_support_notification_event_key
  before insert on public.notifications for each row
  execute function public.assign_support_notification_event_key();

-- Fan out existing in-app events into external delivery queues only where the provider,
-- verified contact method, and explicit user preference are all present.
create or replace function public.fanout_notification_channels()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_user auth.users%rowtype;
  v_template public.notification_templates%rowtype;
  v_pref boolean;
  v_event_key text;
  v_template_key text;
  v_channel record;
  v_title text;
  v_body text;
  v_has_destination boolean;
begin
  if new.channel <> 'in_app' then return new; end if;
  select * into v_user from auth.users where id=new.user_id;
  if not found then return new; end if;
  v_event_key := coalesce(new.event_key,'legacy_'||new.id::text);
  v_template_key := public.notification_template_event_key(v_event_key);

  for v_channel in
    select s.channel,s.provider
    from public.notification_channel_settings s
    where s.is_enabled and s.integration_status='verified'
  loop
    select p.enabled into v_pref
    from public.user_notification_preferences p
    where p.user_id=new.user_id and p.channel=v_channel.channel;
    if not coalesce(v_pref,false) then continue; end if;

    v_has_destination := case v_channel.channel
      when 'push' then exists(select 1 from public.device_push_tokens t where t.user_id=new.user_id and t.is_active)
      when 'sms' then v_user.phone is not null and v_user.phone_confirmed_at is not null
      when 'whatsapp' then v_user.phone is not null and v_user.phone_confirmed_at is not null
      when 'email' then v_user.email is not null and v_user.email_confirmed_at is not null
      else false end;
    if not v_has_destination then continue; end if;

    select * into v_template from public.notification_templates t
    where t.event_key=v_template_key and t.channel=v_channel.channel;
    if found and not v_template.is_enabled then continue; end if;
    v_title := coalesce(v_template.title_template,'{{title}}');
    v_body := coalesce(v_template.body_template,'{{body}}');
    v_title := replace(replace(v_title,'{{title}}',new.title),'{{order_number}}',coalesce(new.data->>'order_number',''));
    v_body := replace(replace(replace(v_body,'{{title}}',new.title),'{{body}}',new.body),'{{order_number}}',coalesce(new.data->>'order_number',''));

    insert into public.notifications(user_id,channel,title,body,data,event_key,delivery_status,provider,next_attempt_at)
    values(new.user_id,v_channel.channel,left(v_title,160),left(v_body,1200),new.data,
      v_event_key,'queued',v_channel.provider,now())
    on conflict(user_id,channel,event_key) where event_key is not null do nothing;
  end loop;
  return new;
end;
$$;
revoke all on function public.fanout_notification_channels() from public,anon,authenticated;
drop trigger if exists trg_fanout_notification_channels on public.notifications;
create trigger trg_fanout_notification_channels
  after insert on public.notifications for each row
  when (new.channel='in_app') execute function public.fanout_notification_channels();

-- A newly offered delivery assignment is an actionable driver notification.
create or replace function public.notify_driver_assignment_offer()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_user_id uuid; v_order_number bigint;
begin
  if new.status='offered' and (tg_op='INSERT' or old.status is distinct from new.status) then
    select d.user_id,o.order_number into v_user_id,v_order_number
    from public.drivers d join public.orders o on o.id=new.order_id
    where d.id=new.driver_id;
    if v_user_id is not null then
      perform public.enqueue_in_app_notification(v_user_id,'driver_assignment_offered:'||new.id::text,
        'لديك مهمة توصيل جديدة','تم عرض مهمة الطلب رقم '||v_order_number::text||' عليك. افتح التطبيق لمراجعة التفاصيل.',
        jsonb_build_object('type','driver_assignment_offered','order_id',new.order_id,'order_number',v_order_number,'assignment_id',new.id));
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.notify_driver_assignment_offer() from public,anon,authenticated;
drop trigger if exists trg_notify_driver_assignment_offer on public.delivery_assignments;
create trigger trg_notify_driver_assignment_offer
  after insert or update on public.delivery_assignments
  for each row execute function public.notify_driver_assignment_offer();

create or replace function public.admin_get_notification_center()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_channels jsonb; v_templates jsonb; v_deliveries jsonb;
begin
  if not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'إدارة الإشعارات والتكاملات متاحة للمالك والمدير فقط' using errcode='42501';
  end if;
  select coalesce(jsonb_agg(to_jsonb(s) order by s.channel),'[]'::jsonb) into v_channels
  from public.notification_channel_settings s;
  select coalesce(jsonb_agg(to_jsonb(t) order by t.event_key,t.channel),'[]'::jsonb) into v_templates
  from public.notification_templates t;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',n.id,'user_id',n.user_id,'channel',n.channel,'title',n.title,'body',n.body,
    'delivery_status',n.delivery_status,'attempts',n.attempts,'last_error',n.last_error,
    'provider',n.provider,'created_at',n.created_at,'sent_at',n.sent_at,
    'attempt_history',coalesce((
      select jsonb_agg(jsonb_build_object(
        'attempt_number',a.attempt_number,'outcome',a.outcome,'provider',a.provider,
        'error_code',a.error_code,'attempted_at',a.attempted_at
      ) order by a.attempt_number)
      from public.notification_delivery_attempts a where a.notification_id=n.id
    ),'[]'::jsonb)
  ) order by n.created_at desc),'[]'::jsonb) into v_deliveries
  from (select * from public.notifications where channel<>'in_app' order by created_at desc limit 100) n;
  return jsonb_build_object('channels',v_channels,'templates',v_templates,'deliveries',v_deliveries);
end;
$$;
revoke all on function public.admin_get_notification_center() from public,anon;
grant execute on function public.admin_get_notification_center() to authenticated;

create or replace function public.admin_register_notification_test_push_token(p_token text,p_platform text default 'other')
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_existing_admin uuid;
begin
  if v_uid is null or not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'تسجيل جهاز اختبار Push متاح للمالك والمدير فقط' using errcode='42501';
  end if;
  if p_token is null or p_token !~ '^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$'
     or p_platform not in ('android','ios','web','other') then
    raise exception 'رمز جهاز Push أو نوع الجهاز غير صالح' using errcode='22023';
  end if;
  -- A normal customer/driver device token must never be reused as a company test token.
  if exists(select 1 from public.device_push_tokens where push_token=p_token) then
    raise exception 'رمز الجهاز مستخدم بالفعل في حساب مستخدم. استخدم جهاز اختبار مستقل تابعاً للشركة.' using errcode='42501';
  end if;
  select admin_user_id into v_existing_admin from public.notification_test_push_tokens where push_token=p_token;
  if found and v_existing_admin<>v_uid then
    raise exception 'هذا الرمز مرتبط بحساب مدير آخر.' using errcode='42501';
  end if;
  insert into public.notification_test_push_tokens(admin_user_id,push_token,platform,registered_at)
  values(v_uid,p_token,p_platform,now())
  on conflict(push_token) do update set platform=excluded.platform,registered_at=now()
    where public.notification_test_push_tokens.admin_user_id=v_uid;
  insert into public.user_notification_preferences(user_id,channel,enabled,updated_at)
  values(v_uid,'push',true,now())
  on conflict(user_id,channel) do update set enabled=true,updated_at=now();
  insert into public.audit_logs(actor_user_id,action,entity_table,entity_id,after_data)
  values(v_uid,'notification_test_push_token_registered','notification_test_push_tokens',null,
    jsonb_build_object('platform',p_platform));
end;
$$;
revoke all on function public.admin_register_notification_test_push_token(text,text) from public,anon;
grant execute on function public.admin_register_notification_test_push_token(text,text) to authenticated;


create or replace function public.admin_queue_notification_test(p_channel text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_setting public.notification_channel_settings%rowtype;
  v_user auth.users%rowtype;
  v_id uuid;
begin
  if v_uid is null or not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'إرسال اختبار التكامل متاح للمالك والمدير فقط' using errcode='42501';
  end if;
  if p_channel not in ('push','sms','email','whatsapp') then
    raise exception 'قناة الاختبار غير صالحة' using errcode='22023';
  end if;
  select * into v_setting from public.notification_channel_settings where channel=p_channel;
  if not found or v_setting.integration_status='disabled' then
    raise exception 'القناة معطّلة. غيّر حالتها قبل اختبار المزود.' using errcode='22023';
  end if;
  select * into v_user from auth.users where id=v_uid;
  if p_channel='push' and not exists(select 1 from public.device_push_tokens t where t.user_id=v_uid and t.is_active)
     and not exists(select 1 from public.notification_test_push_tokens t where t.admin_user_id=v_uid) then
    raise exception 'سجّل جهاز اختبار تابعاً للشركة أولاً.' using errcode='22023';
  elsif p_channel in ('sms','whatsapp') and (v_user.phone is null or v_user.phone_confirmed_at is null) then
    raise exception 'يجب توثيق رقم هاتف المدير قبل اختبار هذه القناة.' using errcode='22023';
  elsif p_channel='email' and (v_user.email is null or v_user.email_confirmed_at is null) then
    raise exception 'يجب توثيق بريد المدير قبل اختبار هذه القناة.' using errcode='22023';
  end if;
  insert into public.notifications(user_id,channel,title,body,data,event_key,delivery_status,provider,next_attempt_at)
  values(v_uid,p_channel,'اختبار قناة الإشعارات','هذه رسالة اختبار من منصة إدارة التوصيل للتأكد من إعداد مزود الإشعارات.',
    jsonb_build_object('is_test',true,'test_requested_by',v_uid),
    'notification_test:'||p_channel||':'||gen_random_uuid()::text,'queued',v_setting.provider,now())
  returning id into v_id;
  insert into public.audit_logs(actor_user_id,action,entity_table,entity_id,after_data)
  values(v_uid,'notification_provider_test_queued','notifications',v_id::text,
    jsonb_build_object('channel',p_channel,'provider',v_setting.provider));
  return v_id;
end;
$$;
revoke all on function public.admin_queue_notification_test(text) from public,anon;
grant execute on function public.admin_queue_notification_test(text) to authenticated;

create or replace function public.admin_update_notification_channel(
  p_channel text,p_enabled boolean,p_integration_status text
)
returns void language plpgsql security definer set search_path = '' as $$
declare v_provider text; v_old public.notification_channel_settings%rowtype;
begin
  if not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'ليست لديك صلاحية إدارة قنوات الإشعارات' using errcode='42501';
  end if;
  if p_channel not in ('push','sms','email','whatsapp') or p_enabled is null
     or p_integration_status not in ('not_configured','sandbox','verified','disabled') then
    raise exception 'إعداد قناة الإشعار غير صالح' using errcode='22023';
  end if;
  if p_enabled and p_integration_status<>'verified' then
    raise exception 'لا يمكن تفعيل القناة قبل التحقق الفعلي من المزود وإجراء إرسال اختباري ناجح' using errcode='22023';
  end if;
  select * into v_old from public.notification_channel_settings where channel=p_channel for update;
  if p_integration_status='verified' and v_old.integration_status<>'verified' and not exists (
    select 1 from public.notifications n
    join public.notification_delivery_attempts a on a.notification_id=n.id
    where n.user_id=auth.uid() and n.channel=p_channel
      and n.data->>'is_test'='true' and a.outcome='sent'
      and a.attempted_at>=now()-interval '24 hours'
  ) then
    raise exception 'أرسل اختباراً ناجحاً إلى حساب المدير خلال آخر 24 ساعة قبل اعتماد القناة.' using errcode='22023';
  end if;
  update public.notification_channel_settings set is_enabled=p_enabled,integration_status=p_integration_status,
    last_verified_at=case when p_integration_status='verified' and v_old.integration_status<>'verified' then now() else last_verified_at end,
    updated_by=auth.uid(),updated_at=now() where channel=p_channel;
  insert into public.audit_logs(actor_user_id,action,entity_table,entity_id,before_data,after_data)
  values(auth.uid(),'notification_channel_updated','notification_channel_settings',p_channel,
    jsonb_build_object('is_enabled',v_old.is_enabled,'integration_status',v_old.integration_status),
    jsonb_build_object('is_enabled',p_enabled,'integration_status',p_integration_status));
end;
$$;
revoke all on function public.admin_update_notification_channel(text,boolean,text) from public,anon;
grant execute on function public.admin_update_notification_channel(text,boolean,text) to authenticated;

create or replace function public.admin_save_notification_template(
  p_event_key text,p_channel text,p_title_template text,p_body_template text,p_is_enabled boolean
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'ليست لديك صلاحية تعديل قوالب الإشعارات' using errcode='42501';
  end if;
  if length(trim(coalesce(p_event_key,''))) not between 2 and 120
     or p_channel not in ('push','sms','email','whatsapp')
     or length(coalesce(p_title_template,'')) not between 1 and 160
     or length(coalesce(p_body_template,'')) not between 1 and 1200
     or p_is_enabled is null then
    raise exception 'بيانات قالب الإشعار غير صالحة' using errcode='22023';
  end if;
  insert into public.notification_templates(event_key,channel,title_template,body_template,is_enabled,updated_by,updated_at)
  values(trim(p_event_key),p_channel,trim(p_title_template),trim(p_body_template),p_is_enabled,auth.uid(),now())
  on conflict(event_key,channel) do update set title_template=excluded.title_template,
    body_template=excluded.body_template,is_enabled=excluded.is_enabled,updated_by=auth.uid(),updated_at=now()
  returning id into v_id;
  insert into public.audit_logs(actor_user_id,action,entity_table,entity_id,after_data)
  values(auth.uid(),'notification_template_saved','notification_templates',v_id::text,
    jsonb_build_object('event_key',p_event_key,'channel',p_channel,'is_enabled',p_is_enabled));
  return v_id;
end;
$$;
revoke all on function public.admin_save_notification_template(text,text,text,text,boolean) from public,anon;
grant execute on function public.admin_save_notification_template(text,text,text,text,boolean) to authenticated;

create or replace function public.admin_retry_notification(p_notification_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_old public.notifications%rowtype; v_new_id uuid;
begin
  if not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'ليست لديك صلاحية إعادة إرسال الإشعار' using errcode='42501';
  end if;
  select * into v_old from public.notifications where id=p_notification_id and channel<>'in_app' for update;
  if not found or v_old.delivery_status not in ('failed','skipped') then
    raise exception 'لا يمكن إعادة إرسال هذا الإشعار' using errcode='22023';
  end if;
  if not exists(select 1 from public.user_notification_preferences p
    where p.user_id=v_old.user_id and p.channel=v_old.channel and p.enabled) then
    raise exception 'المستخدم لم يعد موافقاً على هذه القناة أو أوقف تفضيلاتها.' using errcode='22023';
  end if;
  if not exists(select 1 from public.notification_channel_settings s
    where s.channel=v_old.channel and s.is_enabled and s.integration_status='verified') then
    raise exception 'قناة الإرسال غير مفعّلة أو لم تعد موثقة.' using errcode='22023';
  end if;
  if v_old.channel='push' and not exists(select 1 from public.device_push_tokens t where t.user_id=v_old.user_id and t.is_active) then
    raise exception 'لا يوجد جهاز Push نشط لهذا المستخدم.' using errcode='22023';
  elsif v_old.channel in ('sms','whatsapp') and not exists(select 1 from auth.users u where u.id=v_old.user_id and u.phone is not null and u.phone_confirmed_at is not null) then
    raise exception 'رقم هاتف المستخدم لم يعد موثقاً.' using errcode='22023';
  elsif v_old.channel='email' and not exists(select 1 from auth.users u where u.id=v_old.user_id and u.email is not null and u.email_confirmed_at is not null) then
    raise exception 'بريد المستخدم لم يعد موثقاً.' using errcode='22023';
  end if;
  insert into public.notifications(user_id,channel,title,body,data,event_key,delivery_status,provider,next_attempt_at)
  values(v_old.user_id,v_old.channel,v_old.title,v_old.body,v_old.data,
    coalesce(v_old.event_key,'manual_retry')||':manual:'||gen_random_uuid()::text,
    'queued',v_old.provider,now()) returning id into v_new_id;
  insert into public.audit_logs(actor_user_id,action,entity_table,entity_id,after_data)
  values(auth.uid(),'notification_manual_retry','notifications',v_new_id::text,
    jsonb_build_object('source_notification_id',p_notification_id,'channel',v_old.channel));
  return v_new_id;
end;
$$;
revoke all on function public.admin_retry_notification(uuid) from public,anon;
grant execute on function public.admin_retry_notification(uuid) to authenticated;

create or replace function public.worker_deactivate_invalid_push_token(p_token text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.role(),'')<>'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  update public.device_push_tokens set is_active=false where push_token=p_token;
  delete from public.notification_test_push_tokens where push_token=p_token;
end;
$$;
revoke all on function public.worker_deactivate_invalid_push_token(text) from public,anon,authenticated;
grant execute on function public.worker_deactivate_invalid_push_token(text) to service_role;

create or replace function public.claim_notification_deliveries(p_limit integer default 20)
returns table(
  notification_id uuid,user_id uuid,channel text,title text,body text,data jsonb,
  attempt_number integer,provider text,phone text,email text,push_tokens text[]
)
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.role(),'')<>'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  if p_limit is null or p_limit not between 1 and 100 then
    raise exception 'Batch size must be between 1 and 100' using errcode='22023';
  end if;
  update public.notifications n set delivery_status='skipped',
    last_error='channel_disabled_user_opted_out_or_destination_unavailable',
    failed_at=null,next_attempt_at=null,locked_at=null
  where n.channel<>'in_app' and n.delivery_status in ('queued','failed') and n.attempts<5
    and (
      not exists(select 1 from public.notification_channel_settings s where s.channel=n.channel
        and ((s.is_enabled and s.integration_status='verified')
          or (n.data->>'is_test'='true' and s.integration_status<>'disabled')))
      or (coalesce(n.data->>'is_test','false')<>'true' and not exists(
        select 1 from public.user_notification_preferences p
        where p.user_id=n.user_id and p.channel=n.channel and p.enabled))
      or (coalesce(n.data->>'is_test','false')<>'true' and n.channel='push' and not exists(
        select 1 from public.device_push_tokens t where t.user_id=n.user_id and t.is_active))
      or (n.data->>'is_test'='true' and n.channel='push'
        and not exists(select 1 from public.device_push_tokens t where t.user_id=n.user_id and t.is_active)
        and not exists(select 1 from public.notification_test_push_tokens t where t.admin_user_id=n.user_id))
      or (coalesce(n.data->>'is_test','false')<>'true' and n.channel in ('sms','whatsapp') and not exists(
        select 1 from auth.users u where u.id=n.user_id and u.phone is not null and u.phone_confirmed_at is not null))
      or (coalesce(n.data->>'is_test','false')<>'true' and n.channel='email' and not exists(
        select 1 from auth.users u where u.id=n.user_id and u.email is not null and u.email_confirmed_at is not null))
    );
  return query
  with due as (
    select n.id from public.notifications n
    where n.channel<>'in_app' and n.delivery_status in ('queued','failed')
      and n.attempts<5 and (n.next_attempt_at is null or n.next_attempt_at<=now())
      and (n.locked_at is null or n.locked_at<now()-interval '5 minutes')
      and exists(select 1 from public.notification_channel_settings s where s.channel=n.channel
        and ((s.is_enabled and s.integration_status='verified')
          or (n.data->>'is_test'='true' and s.integration_status<>'disabled')))
      and (n.data->>'is_test'='true' or exists(
        select 1 from public.user_notification_preferences p
        where p.user_id=n.user_id and p.channel=n.channel and p.enabled))
    order by n.created_at,n.id
    for update skip locked limit p_limit
  ), claimed as (
    update public.notifications n set attempts=n.attempts+1,locked_at=now(),
      failed_at=null
    from due where n.id=due.id
    returning n.id,n.user_id,n.channel,n.title,n.body,n.data,n.attempts,n.provider
  )
  select c.id,c.user_id,c.channel,c.title,c.body,c.data,c.attempts,
    coalesce(c.provider,s.provider),coalesce(nullif(p.phone,''),nullif(u.phone,'')),nullif(u.email,''),
    coalesce((select array_agg(token_value) from (
      select t.push_token as token_value from public.device_push_tokens t
      where t.user_id=c.user_id and t.is_active
      union
      select tt.push_token as token_value from public.notification_test_push_tokens tt
      where c.data->>'is_test'='true' and tt.admin_user_id=c.user_id
    ) all_tokens),'{}'::text[])
  from claimed c
  left join public.notification_channel_settings s on s.channel=c.channel
  left join public.profiles p on p.id=c.user_id
  left join auth.users u on u.id=c.user_id;
end;
$$;
revoke all on function public.claim_notification_deliveries(integer) from public,anon,authenticated;
grant execute on function public.claim_notification_deliveries(integer) to service_role;

create or replace function public.complete_notification_delivery(
  p_notification_id uuid,p_outcome text,p_provider text default null,
  p_provider_message_id text default null,p_error_code text default null,p_retry_seconds integer default 60
)
returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.notifications%rowtype; v_status text; v_next timestamptz;
begin
  if coalesce(auth.role(),'')<>'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  if p_outcome not in ('sent','failed','skipped') or p_retry_seconds not between 10 and 3600 then
    raise exception 'Delivery result is invalid' using errcode='22023';
  end if;
  select * into v_row from public.notifications where id=p_notification_id for update;
  if not found then raise exception 'Notification not found' using errcode='P0002'; end if;
  if p_outcome='sent' then
    v_status:='sent'; v_next:=null;
  elsif p_outcome='skipped' then
    v_status:='skipped'; v_next:=null;
  elsif v_row.attempts>=5 then
    v_status:='failed'; v_next:=null;
  else
    v_status:='queued'; v_next:=now()+make_interval(secs=>p_retry_seconds);
  end if;
  update public.notifications set delivery_status=v_status,provider=coalesce(p_provider,provider),
    provider_message_id=case when p_outcome='sent' then p_provider_message_id else provider_message_id end,
    sent_at=case when p_outcome='sent' then now() else sent_at end,
    last_error=case when p_outcome in ('failed','skipped') then left(coalesce(p_error_code,'provider_delivery_failed'),250) else null end,
    failed_at=case when v_status='failed' then now() else null end,
    next_attempt_at=v_next,locked_at=null
  where id=p_notification_id;
  insert into public.notification_delivery_attempts(notification_id,attempt_number,outcome,provider,provider_message_id,error_code)
  values(p_notification_id,greatest(v_row.attempts,1),p_outcome,p_provider,p_provider_message_id,
    case when p_outcome='failed' then left(coalesce(p_error_code,'provider_delivery_failed'),120) else null end)
  on conflict(notification_id,attempt_number) do nothing;
end;
$$;
revoke all on function public.complete_notification_delivery(uuid,text,text,text,text,integer) from public,anon,authenticated;
grant execute on function public.complete_notification_delivery(uuid,text,text,text,text,integer) to service_role;

comment on table public.notification_channel_settings is
  'Provider metadata and enablement only. Credentials belong in encrypted Cloudflare Worker secrets, never in this table.';
comment on table public.notification_templates is
  'Editable external notification templates. Supported placeholders: {{title}}, {{body}}, {{order_number}}.';
comment on table public.device_push_tokens is
  'Expo push tokens linked to the authenticated user. Tokens are private and are never shown in the admin delivery log.';
comment on function public.claim_notification_deliveries(integer) is
  'Service-role-only queue claim using row locks and SKIP LOCKED. Each claim increments attempt count and leases the row for five minutes.';
comment on function public.complete_notification_delivery(uuid,text,text,text,text,integer) is
  'Service-role-only result handler with bounded retries and append-only delivery attempts.';
