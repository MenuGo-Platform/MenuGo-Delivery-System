-- Session 39: manager-only advertising campaigns, in-app delivery and browser Web Push.
-- VAPID credentials are Worker secrets; they are never stored in PostgreSQL or client code.

create table if not exists public.web_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique check (length(endpoint) between 20 and 2048 and endpoint ~* '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/'),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{80,100}$'),
  auth_key text not null check (auth_key ~ '^[A-Za-z0-9_-]{16,32}$'),
  expiration_time timestamptz,
  is_active boolean not null default true,
  last_registered_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists web_push_subscriptions_user_active_idx
  on public.web_push_subscriptions(user_id,is_active,last_registered_at desc);
alter table public.web_push_subscriptions enable row level security;
revoke all on public.web_push_subscriptions from anon,authenticated;

create table if not exists public.advertising_campaigns (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 2 and 120),
  body text not null check (length(trim(body)) between 2 and 1200),
  image_url text check (image_url is null or (length(image_url)<=2000 and image_url like 'https://%')),
  action_url text check (action_url is null or (length(action_url)<=2000 and (action_url like 'https://%' or (left(action_url,1)='/' and left(action_url,2)<>'//')))),
  action_label text check (action_label is null or length(trim(action_label)) between 1 and 32),
  audience text not null default 'all_customers'
    check (audience in ('all_customers','customers_with_orders','customers_without_orders')),
  send_push boolean not null default false,
  show_on_website boolean not null default true,
  status text not null default 'draft'
    check (status in ('draft','scheduled','queued','sending','sent','paused','cancelled','failed')),
  scheduled_at timestamptz,
  paused_from_status text check (paused_from_status is null or paused_from_status in ('scheduled','queued','sending','sent')),
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  started_at timestamptz,
  sent_at timestamptz,
  constraint advertising_campaign_action_label_requires_url check (action_label is null or action_url is not null),
  constraint advertising_campaign_schedule_valid check (status<>'scheduled' or scheduled_at is not null),
  constraint advertising_campaign_public_site_audience check (not show_on_website or audience='all_customers')
);
create index if not exists advertising_campaigns_due_idx
  on public.advertising_campaigns(status,scheduled_at,created_at)
  where status in ('scheduled','queued','sending');

create table if not exists public.advertising_campaign_recipients (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.advertising_campaigns(id) on delete restrict,
  user_id uuid not null references public.customers(id) on delete restrict,
  in_app_notification_id uuid references public.notifications(id) on delete set null,
  opened_at timestamptz,
  clicked_at timestamptz,
  push_status text not null default 'not_requested'
    check (push_status in ('not_requested','queued','sent','failed','skipped')),
  created_at timestamptz not null default now(),
  unique(campaign_id,user_id)
);
create index if not exists advertising_campaign_recipients_campaign_idx
  on public.advertising_campaign_recipients(campaign_id,created_at desc);
create index if not exists advertising_campaign_recipients_user_idx
  on public.advertising_campaign_recipients(user_id,created_at desc);

create table if not exists public.advertising_push_deliveries (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.advertising_campaigns(id) on delete restrict,
  user_id uuid not null references public.customers(id) on delete restrict,
  transport text not null check (transport in ('web_push','expo')),
  status text not null default 'queued' check (status in ('queued','sent','failed','skipped')),
  attempts integer not null default 0 check (attempts between 0 and 5),
  provider_message_id text,
  last_error text,
  next_attempt_at timestamptz not null default now(),
  locked_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique(campaign_id,user_id,transport)
);
create index if not exists advertising_push_due_idx
  on public.advertising_push_deliveries(status,next_attempt_at,created_at)
  where status in ('queued','failed');
create index if not exists advertising_push_user_date_idx
  on public.advertising_push_deliveries(user_id,created_at desc);

create table if not exists public.advertising_push_attempts (
  id bigint generated always as identity primary key,
  delivery_id uuid not null references public.advertising_push_deliveries(id) on delete restrict,
  attempt_number integer not null check (attempt_number between 1 and 5),
  outcome text not null check (outcome in ('sent','failed','skipped')),
  provider_message_id text,
  error_code text,
  attempted_at timestamptz not null default now(),
  unique(delivery_id,attempt_number)
);

alter table public.advertising_campaigns enable row level security;
alter table public.advertising_campaign_recipients enable row level security;
alter table public.advertising_push_deliveries enable row level security;
alter table public.advertising_push_attempts enable row level security;
revoke all on public.advertising_campaigns,public.advertising_campaign_recipients,
  public.advertising_push_deliveries,public.advertising_push_attempts from anon,authenticated;

-- Keep marketing messages out of the generic notification fan-out. Advertising
-- campaigns send only in-app and Push as explicitly selected in the campaign.
drop trigger if exists trg_fanout_notification_channels on public.notifications;
create trigger trg_fanout_notification_channels
  after insert on public.notifications for each row
  when (new.channel='in_app' and coalesce(new.data->>'notification_type','')<>'marketing_campaign')
  execute function public.fanout_notification_channels();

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
  elsif p_enabled and p_channel='push' and not (
    exists(select 1 from public.device_push_tokens t where t.user_id=v_uid and t.is_active)
    or exists(select 1 from public.web_push_subscriptions s where s.user_id=v_uid and s.is_active)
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

create or replace function public.register_my_web_push_subscription(
  p_endpoint text,p_p256dh text,p_auth_key text,p_expiration_time timestamptz default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_id uuid; v_owner uuid;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if not exists(select 1 from public.customers c where c.id=v_uid) then
    raise exception 'تسجيل إشعارات المتصفح متاح لحسابات العملاء فقط' using errcode='42501';
  end if;
  if p_endpoint is null or length(p_endpoint)>2048 or p_endpoint !~* '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/'
     or p_p256dh is null or p_p256dh !~ '^[A-Za-z0-9_-]{80,100}$'
     or p_auth_key is null or p_auth_key !~ '^[A-Za-z0-9_-]{16,32}$' then
    raise exception 'بيانات اشتراك Push للمتصفح غير صالحة' using errcode='22023';
  end if;
  select user_id into v_owner from public.web_push_subscriptions where endpoint=p_endpoint;
  if found and v_owner<>v_uid then
    raise exception 'اشتراك المتصفح مسجل بحساب آخر؛ ألغِ تسجيله من الحساب السابق أولاً' using errcode='42501';
  end if;
  insert into public.web_push_subscriptions(user_id,endpoint,p256dh,auth_key,expiration_time,is_active,last_registered_at)
  values(v_uid,p_endpoint,p_p256dh,p_auth_key,p_expiration_time,true,now())
  on conflict(endpoint) do update set p256dh=excluded.p256dh,auth_key=excluded.auth_key,
    expiration_time=excluded.expiration_time,is_active=true,last_registered_at=now()
    where public.web_push_subscriptions.user_id=excluded.user_id
  returning id into v_id;
  if v_id is null then
    raise exception 'اشتراك المتصفح مسجل بحساب آخر؛ لا يمكن نقله إلى هذا الحساب' using errcode='42501';
  end if;
  insert into public.user_notification_preferences(user_id,channel,enabled,updated_at)
  values(v_uid,'push',true,now())
  on conflict(user_id,channel) do update set enabled=true,updated_at=now();
  return v_id;
end;
$$;
revoke all on function public.register_my_web_push_subscription(text,text,text,timestamptz) from public,anon;
grant execute on function public.register_my_web_push_subscription(text,text,text,timestamptz) to authenticated;

create or replace function public.remove_my_web_push_subscription(p_endpoint text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Authentication required' using errcode='28000'; end if;
  update public.web_push_subscriptions set is_active=false
    where user_id=v_uid and endpoint=p_endpoint;
  if not exists(select 1 from public.web_push_subscriptions where user_id=v_uid and is_active)
     and not exists(select 1 from public.device_push_tokens where user_id=v_uid and is_active) then
    update public.user_notification_preferences set enabled=false,updated_at=now()
      where user_id=v_uid and channel='push';
  end if;
end;
$$;
revoke all on function public.remove_my_web_push_subscription(text) from public,anon;
grant execute on function public.remove_my_web_push_subscription(text) to authenticated;

create or replace function public.record_advertising_campaign_click(p_campaign_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_notification_id uuid;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode='28000'; end if;
  update public.advertising_campaign_recipients r
    set opened_at=coalesce(r.opened_at,now()),clicked_at=coalesce(r.clicked_at,now())
    where r.campaign_id=p_campaign_id and r.user_id=v_uid
    returning r.in_app_notification_id into v_notification_id;
  if not found then raise exception 'الحملة غير موجودة ضمن إشعارات حسابك' using errcode='42501'; end if;
  if v_notification_id is not null then
    update public.notifications set read_at=coalesce(read_at,now())
      where id=v_notification_id and user_id=v_uid;
  end if;
end;
$$;
revoke all on function public.record_advertising_campaign_click(uuid) from public,anon;
grant execute on function public.record_advertising_campaign_click(uuid) to authenticated;

create or replace function public.track_advertising_campaign_open()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_campaign_id uuid;
begin
  if old.read_at is null and new.read_at is not null
     and new.data->>'notification_type'='marketing_campaign' then
    begin v_campaign_id := (new.data->>'campaign_id')::uuid;
    exception when others then return new; end;
    update public.advertising_campaign_recipients
      set opened_at=coalesce(opened_at,new.read_at)
      where campaign_id=v_campaign_id and user_id=new.user_id;
  end if;
  return new;
end;
$$;
revoke all on function public.track_advertising_campaign_open() from public,anon,authenticated;
drop trigger if exists trg_track_advertising_campaign_open on public.notifications;
create trigger trg_track_advertising_campaign_open
  after update of read_at on public.notifications for each row
  execute function public.track_advertising_campaign_open();

create or replace function public.admin_save_advertising_campaign(
  p_campaign_id uuid,p_title text,p_body text,p_image_url text,p_action_url text,
  p_action_label text,p_audience text,p_send_push boolean,p_show_on_website boolean,p_scheduled_at timestamptz
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_id uuid;
begin
  if v_uid is null or not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'إنشاء وإدارة الحملات الإعلانية متاحان للمالك والمدير فقط' using errcode='42501';
  end if;
  if p_title is null or length(trim(p_title)) not between 2 and 120
     or p_body is null or length(trim(p_body)) not between 2 and 1200
     or p_audience not in ('all_customers','customers_with_orders','customers_without_orders')
     or p_send_push is null or p_show_on_website is null
     or (p_show_on_website and p_audience<>'all_customers') then
    raise exception 'عنوان الإعلان ونصه والجمهور غير صالحة' using errcode='22023';
  end if;
  if p_image_url is not null and (length(p_image_url)>2000 or p_image_url not like 'https://%') then
    raise exception 'رابط الصورة يجب أن يكون HTTPS' using errcode='22023';
  end if;
  if p_action_url is not null and (length(p_action_url)>2000 or not
      (p_action_url like 'https://%' or (left(p_action_url,1)='/' and left(p_action_url,2)<>'//'))) then
    raise exception 'رابط زر الإعلان يجب أن يكون HTTPS أو مساراً داخلياً يبدأ بشرطة واحدة' using errcode='22023';
  end if;
  if p_action_label is not null and (length(trim(p_action_label)) not between 1 and 32 or p_action_url is null) then
    raise exception 'اسم الزر يتطلب رابطاً ويجب ألا يتجاوز 32 حرفاً' using errcode='22023';
  end if;
  if p_scheduled_at is not null and p_scheduled_at<=now() then
    raise exception 'موعد الجدولة يجب أن يكون في المستقبل' using errcode='22023';
  end if;
  if p_campaign_id is null then
    insert into public.advertising_campaigns(title,body,image_url,action_url,action_label,audience,send_push,show_on_website,status,scheduled_at,created_by)
    values(trim(p_title),trim(p_body),nullif(trim(p_image_url),''),nullif(trim(p_action_url),''),nullif(trim(p_action_label),''),
      p_audience,p_send_push,p_show_on_website,'draft',p_scheduled_at,v_uid)
    returning id into v_id;
    insert into public.audit_logs(actor_user_id,action,entity_table,entity_id,after_data)
    values(v_uid,'advertising_campaign_created','advertising_campaigns',v_id::text,
      jsonb_build_object('audience',p_audience,'send_push',p_send_push,'show_on_website',p_show_on_website,'scheduled_at',p_scheduled_at));
    return v_id;
  end if;
  update public.advertising_campaigns set title=trim(p_title),body=trim(p_body),image_url=nullif(trim(p_image_url),''),
    action_url=nullif(trim(p_action_url),''),action_label=nullif(trim(p_action_label),''),audience=p_audience,
    send_push=p_send_push,show_on_website=p_show_on_website,scheduled_at=p_scheduled_at,status='draft',
    updated_at=now()
  where id=p_campaign_id and status in ('draft','scheduled')
    and not exists(select 1 from public.advertising_campaign_recipients r where r.campaign_id=p_campaign_id)
  returning id into v_id;
  if v_id is null then raise exception 'لا يمكن تعديل الحملة بعد بدء توزيعها أو لعدم امتلاك صلاحيتها' using errcode='42501'; end if;
  insert into public.audit_logs(actor_user_id,action,entity_table,entity_id,after_data)
  values(v_uid,'advertising_campaign_updated','advertising_campaigns',v_id::text,
    jsonb_build_object('audience',p_audience,'send_push',p_send_push,'show_on_website',p_show_on_website,'scheduled_at',p_scheduled_at));
  return v_id;
end;
$$;
revoke all on function public.admin_save_advertising_campaign(uuid,text,text,text,text,text,text,boolean,boolean,timestamptz) from public,anon;
grant execute on function public.admin_save_advertising_campaign(uuid,text,text,text,text,text,text,boolean,boolean,timestamptz) to authenticated;

create or replace function public.admin_publish_advertising_campaign(p_campaign_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_status text; v_uid uuid := auth.uid(); v_schedule timestamptz;
begin
  if v_uid is null or not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'إرسال الحملات الإعلانية متاح للمالك والمدير فقط' using errcode='42501';
  end if;
  select status,scheduled_at into v_status,v_schedule from public.advertising_campaigns
    where id=p_campaign_id for update;
  if not found or v_status not in ('draft','scheduled') then
    raise exception 'الحملة غير قابلة للإرسال أو لا تملك صلاحيتها' using errcode='22023';
  end if;
  update public.advertising_campaigns set status=case when v_schedule is not null and v_schedule>now() then 'scheduled' else 'queued' end,
    scheduled_at=coalesce(v_schedule,now()),updated_at=now()
  where id=p_campaign_id;
  insert into public.audit_logs(actor_user_id,action,entity_table,entity_id,after_data)
  values(v_uid,'advertising_campaign_published','advertising_campaigns',p_campaign_id::text,
    jsonb_build_object('scheduled_at',v_schedule));
  return case when v_schedule is not null and v_schedule>now() then 'scheduled' else 'queued' end;
end;
$$;
revoke all on function public.admin_publish_advertising_campaign(uuid) from public,anon;
grant execute on function public.admin_publish_advertising_campaign(uuid) to authenticated;

create or replace function public.admin_pause_advertising_campaign(p_campaign_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null or not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'إيقاف الحملات الإعلانية متاح للمالك والمدير فقط' using errcode='42501';
  end if;
  update public.advertising_campaigns set paused_from_status=status,status='paused',updated_at=now()
    where id=p_campaign_id and status in ('scheduled','queued','sending','sent');
  if not found then raise exception 'الحملة غير قابلة للإيقاف' using errcode='22023'; end if;
  insert into public.audit_logs(actor_user_id,action,entity_table,entity_id)
  values(v_uid,'advertising_campaign_paused','advertising_campaigns',p_campaign_id::text);
end;
$$;
revoke all on function public.admin_pause_advertising_campaign(uuid) from public,anon;
grant execute on function public.admin_pause_advertising_campaign(uuid) to authenticated;

create or replace function public.admin_resume_advertising_campaign(p_campaign_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_previous text;
begin
  if v_uid is null or not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'استئناف الحملات الإعلانية متاح للمالك والمدير فقط' using errcode='42501';
  end if;
  select paused_from_status into v_previous from public.advertising_campaigns
    where id=p_campaign_id and status='paused' for update;
  if not found then raise exception 'الحملة ليست متوقفة مؤقتاً' using errcode='22023'; end if;
  update public.advertising_campaigns set status=coalesce(v_previous,'sending'),paused_from_status=null,updated_at=now()
    where id=p_campaign_id;
  insert into public.audit_logs(actor_user_id,action,entity_table,entity_id)
  values(v_uid,'advertising_campaign_resumed','advertising_campaigns',p_campaign_id::text);
end;
$$;
revoke all on function public.admin_resume_advertising_campaign(uuid) from public,anon;
grant execute on function public.admin_resume_advertising_campaign(uuid) to authenticated;

create or replace function public.admin_cancel_advertising_campaign(p_campaign_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_recipients integer;
begin
  if v_uid is null or not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'إلغاء الحملات الإعلانية متاح للمالك والمدير فقط' using errcode='42501';
  end if;
  select count(*) into v_recipients from public.advertising_campaign_recipients where campaign_id=p_campaign_id;
  update public.advertising_campaigns set status='cancelled',updated_at=now()
    where id=p_campaign_id and status in ('draft','scheduled','queued') and v_recipients=0;
  if not found then raise exception 'لا يمكن إلغاء الحملة بعد بدء توزيعها؛ استخدم الإيقاف المؤقت لإيقاف Push المتبقي' using errcode='22023'; end if;
  insert into public.audit_logs(actor_user_id,action,entity_table,entity_id)
  values(v_uid,'advertising_campaign_cancelled','advertising_campaigns',p_campaign_id::text);
end;
$$;
revoke all on function public.admin_cancel_advertising_campaign(uuid) from public,anon;
grant execute on function public.admin_cancel_advertising_campaign(uuid) to authenticated;

create or replace function public.admin_get_advertising_campaigns()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_rows jsonb;
begin
  if v_uid is null or not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'عرض الحملات الإعلانية متاح للمالك والمدير فقط' using errcode='42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',c.id,'title',c.title,'body',c.body,'image_url',c.image_url,'action_url',c.action_url,
    'action_label',c.action_label,'audience',c.audience,'send_push',c.send_push,'show_on_website',c.show_on_website,'status',c.status,
    'scheduled_at',c.scheduled_at,'created_at',c.created_at,'started_at',c.started_at,'sent_at',c.sent_at,
    'recipient_count',(select count(*) from public.advertising_campaign_recipients r where r.campaign_id=c.id),
    'opened_count',(select count(*) from public.advertising_campaign_recipients r where r.campaign_id=c.id and r.opened_at is not null),
    'clicked_count',(select count(*) from public.advertising_campaign_recipients r where r.campaign_id=c.id and r.clicked_at is not null),
    'push_queued_count',(select count(*) from public.advertising_push_deliveries d where d.campaign_id=c.id and d.status='queued'),
    'push_sent_count',(select count(*) from public.advertising_push_deliveries d where d.campaign_id=c.id and d.status='sent'),
    'push_failed_count',(select count(*) from public.advertising_push_deliveries d where d.campaign_id=c.id and d.status='failed'),
    'push_skipped_count',(select count(*) from public.advertising_push_deliveries d where d.campaign_id=c.id and d.status='skipped')
  ) order by c.created_at desc),'[]'::jsonb) into v_rows
  from (select * from public.advertising_campaigns order by created_at desc limit 50) c;
  return v_rows;
end;
$$;
revoke all on function public.admin_get_advertising_campaigns() from public,anon;
grant execute on function public.admin_get_advertising_campaigns() to authenticated;

-- Anonymous visitors may see only currently active, broadly targeted website campaigns.
-- This RPC returns display content only, not recipients, private audience data, or metrics.
create or replace function public.get_active_public_advertising_campaigns()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_rows jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',c.id,'title',c.title,'body',c.body,'image_url',c.image_url,
    'action_url',c.action_url,'action_label',c.action_label
  ) order by c.created_at desc),'[]'::jsonb) into v_rows
  from (
    select id,title,body,image_url,action_url,action_label,created_at
    from public.advertising_campaigns
    where show_on_website and audience='all_customers'
      and status in ('sending','sent') and started_at is not null
    order by created_at desc limit 5
  ) c;
  return v_rows;
end;
$$;
revoke all on function public.get_active_public_advertising_campaigns() from public;
grant execute on function public.get_active_public_advertising_campaigns() to anon,authenticated;

-- Service-role scheduler: distribute in small batches, create in-app notices for every
-- selected customer, and queue Push only for opted-in devices with a daily frequency cap.
create or replace function public.worker_expand_advertising_campaigns(p_campaign_limit integer default 5,p_batch_size integer default 200)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_campaign public.advertising_campaigns%rowtype;
  v_user record;
  v_recipient_id uuid;
  v_notification_id uuid;
  v_added integer := 0;
  v_processed integer := 0;
  v_campaigns integer := 0;
  v_push_added integer;
  v_has_push boolean;
  v_has_web boolean;
  v_has_expo boolean;
  v_push_count integer;
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
  if p_campaign_limit not between 1 and 20 or p_batch_size not between 1 and 1000 then
    raise exception 'Batch bounds are invalid' using errcode='22023';
  end if;
  for v_campaign in
    select * from public.advertising_campaigns c
    where c.status in ('scheduled','queued','sending') and coalesce(c.scheduled_at,now())<=now()
    order by c.scheduled_at nulls first,c.created_at
    for update skip locked limit p_campaign_limit
  loop
    v_campaigns:=v_campaigns+1;
    v_campaign.started_at := coalesce(v_campaign.started_at,now());
    update public.advertising_campaigns set status='sending',started_at=v_campaign.started_at,updated_at=now()
      where id=v_campaign.id;
    for v_user in
      select c.id as user_id from public.customers c
      join public.profiles p on p.id=c.id and p.is_active
      where c.created_at<=v_campaign.started_at
        and not exists(select 1 from public.advertising_campaign_recipients r where r.campaign_id=v_campaign.id and r.user_id=c.id)
        and (v_campaign.audience='all_customers'
          or (v_campaign.audience='customers_with_orders' and exists(select 1 from public.orders o where o.customer_id=c.id and o.created_at<=v_campaign.started_at))
          or (v_campaign.audience='customers_without_orders' and not exists(select 1 from public.orders o where o.customer_id=c.id and o.created_at<=v_campaign.started_at)))
      order by c.id limit p_batch_size
    loop
      v_recipient_id:=null; v_notification_id:=null;
      insert into public.advertising_campaign_recipients(campaign_id,user_id,push_status)
      values(v_campaign.id,v_user.user_id,case when v_campaign.send_push then 'skipped' else 'not_requested' end)
      on conflict(campaign_id,user_id) do nothing returning id into v_recipient_id;
      if v_recipient_id is null then continue; end if;
      insert into public.notifications(user_id,channel,title,body,data,event_key)
      values(v_user.user_id,'in_app',v_campaign.title,v_campaign.body,
        jsonb_build_object('notification_type','marketing_campaign','campaign_id',v_campaign.id,
          'image_url',v_campaign.image_url,'action_url',v_campaign.action_url,'action_label',v_campaign.action_label),
        'advertising_campaign:'||v_campaign.id::text||':'||v_user.user_id::text)
      returning id into v_notification_id;
      update public.advertising_campaign_recipients set in_app_notification_id=v_notification_id
        where id=v_recipient_id;
      v_added:=v_added+1;
      if v_campaign.send_push then
        select coalesce(pref.enabled,false) into v_has_push from (select 1) seed
        left join public.user_notification_preferences pref on pref.user_id=v_user.user_id and pref.channel='push';
        select exists(select 1 from public.web_push_subscriptions s where s.user_id=v_user.user_id and s.is_active),
          exists(select 1 from public.device_push_tokens t where t.user_id=v_user.user_id and t.is_active)
          into v_has_web,v_has_expo;
        select count(distinct d.campaign_id) into v_push_count from public.advertising_push_deliveries d
          where d.user_id=v_user.user_id and d.created_at>now()-interval '24 hours'
            and d.status in ('queued','sent','failed');
        v_push_added:=0;
        if coalesce(v_has_push,false) and v_push_count<3 then
          if v_has_web then
            insert into public.advertising_push_deliveries(campaign_id,user_id,transport)
            values(v_campaign.id,v_user.user_id,'web_push') on conflict do nothing;
            if found then v_push_added:=v_push_added+1; end if;
          end if;
          if v_has_expo then
            insert into public.advertising_push_deliveries(campaign_id,user_id,transport)
            values(v_campaign.id,v_user.user_id,'expo') on conflict do nothing;
            if found then v_push_added:=v_push_added+1; end if;
          end if;
        end if;
        update public.advertising_campaign_recipients set push_status=case when v_push_added>0 then 'queued' else 'skipped' end
          where id=v_recipient_id;
      end if;
    end loop;
    if not exists(
      select 1 from public.customers c join public.profiles p on p.id=c.id and p.is_active
      where c.created_at<=v_campaign.started_at
        and not exists(select 1 from public.advertising_campaign_recipients r where r.campaign_id=v_campaign.id and r.user_id=c.id)
        and (v_campaign.audience='all_customers'
          or (v_campaign.audience='customers_with_orders' and exists(select 1 from public.orders o where o.customer_id=c.id and o.created_at<=v_campaign.started_at))
          or (v_campaign.audience='customers_without_orders' and not exists(select 1 from public.orders o where o.customer_id=c.id and o.created_at<=v_campaign.started_at)))
    ) then
      update public.advertising_campaigns set status='sent',sent_at=coalesce(sent_at,now()),updated_at=now()
        where id=v_campaign.id and status='sending';
    end if;
  end loop;
  return jsonb_build_object('campaigns_processed',v_campaigns,'recipients_added',v_added);
end;
$$;
revoke all on function public.worker_expand_advertising_campaigns(integer,integer) from public,anon,authenticated;
grant execute on function public.worker_expand_advertising_campaigns(integer,integer) to service_role;

create or replace function public.worker_claim_advertising_push_deliveries(p_limit integer default 50)
returns table(
  delivery_id uuid,campaign_id uuid,user_id uuid,transport text,title text,body text,
  image_url text,action_url text,attempt_number integer,web_push_subscriptions jsonb,expo_push_tokens text[]
)
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
  if p_limit not between 1 and 100 then raise exception 'Batch size is invalid' using errcode='22023'; end if;
  -- Keep queued deliveries while a campaign is paused so the owner/admin can resume it.
  -- Only permanently cancel pending deliveries for campaigns that cannot be resumed.
  update public.advertising_push_deliveries d set status='skipped',last_error='campaign_cancelled',locked_at=null
    from public.advertising_campaigns c
    where c.id=d.campaign_id and c.status='cancelled' and d.status in ('queued','failed');
  update public.advertising_push_deliveries d set status='skipped',
    last_error='user_opted_out_or_push_subscription_unavailable',locked_at=null
  where d.status in ('queued','failed') and (
    not exists(select 1 from public.user_notification_preferences p where p.user_id=d.user_id and p.channel='push' and p.enabled)
    or (d.transport='web_push' and not exists(select 1 from public.web_push_subscriptions s where s.user_id=d.user_id and s.is_active))
    or (d.transport='expo' and not exists(select 1 from public.device_push_tokens t where t.user_id=d.user_id and t.is_active))
  );
  return query
  with due as (
    select d.id from public.advertising_push_deliveries d
    join public.advertising_campaigns c on c.id=d.campaign_id and c.status in ('sending','sent')
    where d.status in ('queued','failed') and d.attempts<5 and d.next_attempt_at<=now()
      and (d.locked_at is null or d.locked_at<now()-interval '5 minutes')
      and exists(select 1 from public.user_notification_preferences p where p.user_id=d.user_id and p.channel='push' and p.enabled)
      and ((d.transport='web_push' and exists(select 1 from public.web_push_subscriptions s where s.user_id=d.user_id and s.is_active))
        or (d.transport='expo' and exists(select 1 from public.device_push_tokens t where t.user_id=d.user_id and t.is_active)))
    order by d.created_at,d.id for update of d skip locked limit p_limit
  ), claimed as (
    update public.advertising_push_deliveries d set attempts=d.attempts+1,locked_at=now(),last_error=null
      from due where d.id=due.id
      returning d.id,d.campaign_id,d.user_id,d.transport,d.attempts
  )
  select cl.id,cl.campaign_id,cl.user_id,cl.transport,c.title,c.body,c.image_url,c.action_url,cl.attempts,
    coalesce((select jsonb_agg(jsonb_build_object('endpoint',s.endpoint,'p256dh',s.p256dh,'auth',s.auth_key))
      from public.web_push_subscriptions s where s.user_id=cl.user_id and s.is_active),'[]'::jsonb),
    coalesce((select array_agg(t.push_token) from public.device_push_tokens t where t.user_id=cl.user_id and t.is_active),'{}'::text[])
  from claimed cl join public.advertising_campaigns c on c.id=cl.campaign_id;
end;
$$;
revoke all on function public.worker_claim_advertising_push_deliveries(integer) from public,anon,authenticated;
grant execute on function public.worker_claim_advertising_push_deliveries(integer) to service_role;

create or replace function public.worker_deactivate_web_push_subscription(p_endpoint text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
  update public.web_push_subscriptions set is_active=false where endpoint=p_endpoint;
end;
$$;
revoke all on function public.worker_deactivate_web_push_subscription(text) from public,anon,authenticated;
grant execute on function public.worker_deactivate_web_push_subscription(text) to service_role;

create or replace function public.worker_complete_advertising_push_delivery(
  p_delivery_id uuid,p_outcome text,p_provider_message_id text default null,
  p_error_code text default null,p_retry_seconds integer default 60
)
returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.advertising_push_deliveries%rowtype; v_status text; v_next timestamptz;
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
  if p_outcome not in ('sent','failed','skipped') or p_retry_seconds not between 10 and 3600 then
    raise exception 'Push delivery result invalid' using errcode='22023';
  end if;
  select * into v_row from public.advertising_push_deliveries where id=p_delivery_id for update;
  if not found then raise exception 'Push delivery not found' using errcode='P0002'; end if;
  if p_outcome='sent' then v_status:='sent'; v_next:=null;
  elsif p_outcome='skipped' then v_status:='skipped'; v_next:=null;
  elsif v_row.attempts>=5 then v_status:='failed'; v_next:=null;
  else v_status:='queued'; v_next:=now()+make_interval(secs=>p_retry_seconds); end if;
  update public.advertising_push_deliveries set status=v_status,
    provider_message_id=case when p_outcome='sent' then p_provider_message_id else provider_message_id end,
    last_error=case when p_outcome in ('failed','skipped') then left(coalesce(p_error_code,'push_delivery_failed'),160) else null end,
    sent_at=case when p_outcome='sent' then now() else sent_at end,
    next_attempt_at=v_next,locked_at=null where id=p_delivery_id;
  insert into public.advertising_push_attempts(delivery_id,attempt_number,outcome,provider_message_id,error_code)
  values(p_delivery_id,greatest(v_row.attempts,1),p_outcome,p_provider_message_id,
    case when p_outcome<>'sent' then left(coalesce(p_error_code,'push_delivery_failed'),120) else null end)
  on conflict(delivery_id,attempt_number) do nothing;
  update public.advertising_campaign_recipients r set push_status=case
    when exists(select 1 from public.advertising_push_deliveries d where d.campaign_id=v_row.campaign_id and d.user_id=v_row.user_id and d.status='queued') then 'queued'
    when exists(select 1 from public.advertising_push_deliveries d where d.campaign_id=v_row.campaign_id and d.user_id=v_row.user_id and d.status='sent') then 'sent'
    when exists(select 1 from public.advertising_push_deliveries d where d.campaign_id=v_row.campaign_id and d.user_id=v_row.user_id and d.status='failed') then 'failed'
    else 'skipped' end
  where r.campaign_id=v_row.campaign_id and r.user_id=v_row.user_id;
end;
$$;
revoke all on function public.worker_complete_advertising_push_delivery(uuid,text,text,text,integer) from public,anon,authenticated;
grant execute on function public.worker_complete_advertising_push_delivery(uuid,text,text,text,integer) to service_role;

comment on table public.advertising_campaigns is 'Advertising campaigns controlled only by owner/admin. Status and metrics are managed through guarded RPCs.';
comment on table public.advertising_campaign_recipients is 'One recipient per campaign/customer. Open and click timestamps are tracked without exposing audiences to customers.';
comment on table public.advertising_push_deliveries is 'Separate opt-in marketing Push queue with maximum three campaign Push deliveries per user in a rolling 24-hour window.';
comment on table public.web_push_subscriptions is 'Private browser Push subscriptions. VAPID private credentials are stored only in Cloudflare Worker secrets.';
