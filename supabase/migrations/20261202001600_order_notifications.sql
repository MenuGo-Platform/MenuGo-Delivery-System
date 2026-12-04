-- Session 16: reliable in-app order notifications and delivery audit metadata.
alter table public.notifications
  add column if not exists event_key text,
  add column if not exists delivery_status text not null default 'sent'
    check (delivery_status in ('queued','sent','failed','skipped')),
  add column if not exists attempts integer not null default 0 check (attempts >= 0),
  add column if not exists next_attempt_at timestamptz,
  add column if not exists last_error text,
  add column if not exists provider_message_id text;

create unique index if not exists notifications_event_user_channel_uidx
  on public.notifications(user_id, channel, event_key)
  where event_key is not null;
create index if not exists notifications_retry_idx
  on public.notifications(next_attempt_at, created_at)
  where delivery_status in ('queued','failed');

create table if not exists public.notification_delivery_attempts (
  id bigint generated always as identity primary key,
  notification_id uuid not null references public.notifications(id) on delete cascade,
  attempt_number integer not null check (attempt_number > 0),
  outcome text not null check (outcome in ('sent','failed','skipped')),
  provider text,
  provider_message_id text,
  error_code text,
  attempted_at timestamptz not null default now(),
  unique(notification_id, attempt_number)
);
alter table public.notification_delivery_attempts enable row level security;
create policy notification_delivery_attempts_staff_read
  on public.notification_delivery_attempts for select
  using (public.is_company_staff());

create or replace function public.enqueue_in_app_notification(
  p_user_id uuid, p_event_key text, p_title text, p_body text, p_data jsonb default '{}'::jsonb
) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_user_id is null or p_event_key is null then return; end if;
  insert into public.notifications(user_id, channel, title, body, data, event_key, delivery_status, sent_at)
  values (p_user_id, 'in_app', left(coalesce(p_title,''), 160), left(coalesce(p_body,''), 1000),
          coalesce(p_data,'{}'::jsonb), p_event_key, 'sent', now())
  on conflict (user_id, channel, event_key) where event_key is not null do nothing;
end;
$$;
revoke all on function public.enqueue_in_app_notification(uuid,text,text,text,jsonb) from public, anon, authenticated;

create or replace function public.notify_order_lifecycle()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_event text;
  v_title text;
  v_body text;
  v_order_no bigint;
  v_restaurant_name text;
  v_user_id uuid;
  v_staff record;
begin
  select o.order_number, r.name into v_order_no, v_restaurant_name
  from public.orders o join public.restaurants r on r.id = o.restaurant_id
  where o.id = new.id;

  if tg_op = 'INSERT' then
    v_event := 'order_placed';
    v_title := 'تم تسجيل طلبك';
    v_body := 'استلمنا طلبك رقم ' || v_order_no::text || ' من ' || v_restaurant_name || '.';
  elsif new.status is distinct from old.status then
    v_event := 'order_status:' || new.status;
    v_title := case new.status
      when 'confirmed' then 'المطعم قبل الطلب'
      when 'preparing' then 'بدأ تحضير طلبك'
      when 'ready' then 'طلبك جاهز'
      when 'assigned' then 'تم تعيين سائق لطلبك'
      when 'picked_up' then 'السائق استلم طلبك'
      when 'on_the_way' then 'السائق في الطريق إليك'
      when 'delivered' then 'تم تسليم طلبك'
      when 'cancelled' then 'تم إلغاء الطلب'
      when 'failed' then 'تعذر إكمال الطلب'
      else 'تحديث على طلبك'
    end;
    v_body := 'طلبك رقم ' || v_order_no::text || ': ' || v_title || '.';
  else
    return new;
  end if;

  perform public.enqueue_in_app_notification(new.customer_id, v_event, v_title, v_body,
    jsonb_build_object('type','order_update','order_id',new.id,'order_number',v_order_no,'status',new.status));

  -- Restaurant operators receive operational updates without customer contact details.
  for v_user_id in
    select ru.user_id from public.restaurant_users ru where ru.restaurant_id = new.restaurant_id
  loop
    perform public.enqueue_in_app_notification(v_user_id, v_event || ':restaurant', v_title,
      'طلب رقم ' || v_order_no::text || ' — ' || v_title || '.',
      jsonb_build_object('type','restaurant_order_update','order_id',new.id,'order_number',v_order_no,'status',new.status));
  end loop;

  -- Escalate failed/cancelled orders to company staff.
  if new.status in ('cancelled','failed') and (tg_op = 'INSERT' or new.status is distinct from old.status) then
    for v_staff in
      select distinct ur.user_id
      from public.user_roles ur join public.roles ro on ro.id = ur.role_id
      where ro.code in ('owner','admin','operations')
    loop
      perform public.enqueue_in_app_notification(v_staff.user_id, v_event || ':ops', 'تنبيه تشغيلي لطلب',
        'الطلب رقم ' || v_order_no::text || ' يحتاج إلى متابعة: ' || new.status || '.',
        jsonb_build_object('type','order_attention','order_id',new.id,'order_number',v_order_no,'status',new.status));
    end loop;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_notify_order_lifecycle on public.orders;
create trigger trg_notify_order_lifecycle
after insert or update on public.orders
for each row execute function public.notify_order_lifecycle();

create or replace function public.notify_driver_acceptance()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_customer_id uuid;
  v_order_no bigint;
  v_driver_user_id uuid;
begin
  if new.status = 'accepted' and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    select o.customer_id, o.order_number, d.user_id
      into v_customer_id, v_order_no, v_driver_user_id
    from public.orders o
    join public.drivers d on d.id = new.driver_id
    where o.id = new.order_id;

    perform public.enqueue_in_app_notification(v_customer_id,
      'driver_accepted:' || new.id::text, 'السائق قبل مهمة التوصيل',
      'السائق قبل توصيل طلبك رقم ' || v_order_no::text || '.',
      jsonb_build_object('type','driver_update','order_id',new.order_id,'order_number',v_order_no,'assignment_id',new.id));
    perform public.enqueue_in_app_notification(v_driver_user_id,
      'assignment_accepted:' || new.id::text, 'تم تأكيد مهمة التوصيل',
      'تم قبول مهمة الطلب رقم ' || v_order_no::text || '.',
      jsonb_build_object('type','driver_assignment','order_id',new.order_id,'order_number',v_order_no,'assignment_id',new.id));
  end if;
  return new;
end;
$$;
drop trigger if exists trg_notify_driver_acceptance on public.delivery_assignments;
create trigger trg_notify_driver_acceptance
after insert or update on public.delivery_assignments
for each row execute function public.notify_driver_acceptance();

-- Publish in-app notifications to authenticated clients for realtime updates.
do $$
begin
  alter publication supabase_realtime add table public.notifications;
exception when duplicate_object then null;
end $$;
