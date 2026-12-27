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

create or replace function public.worker_deactivate_web_push_subscription(p_endpoint text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
  update public.web_push_subscriptions set is_active=false where endpoint=p_endpoint;
end;
$$;
revoke all on function public.worker_deactivate_web_push_subscription(text) from public,anon,authenticated;
grant execute on function public.worker_deactivate_web_push_subscription(text) to service_role;
