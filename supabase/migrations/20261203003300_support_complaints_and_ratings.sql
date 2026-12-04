-- Session 32: customer ratings, complaints, support desk, and immutable support history.
-- Monetary values remain SYP only; no monetary fields are introduced here.

-- A dedicated support role keeps support access separate from accounting and restaurant administration.
alter table public.roles drop constraint if exists roles_code_valid;
alter table public.roles add constraint roles_code_valid
  check (code in ('owner','admin','operations','accountant','support','restaurant','driver','customer'));
insert into public.roles(code,display_name) values ('support','موظف دعم العملاء')
on conflict (code) do update set display_name=excluded.display_name;

create or replace function public.is_support_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_role('owner')
      or public.has_role('admin')
      or public.has_role('operations')
      or public.has_role('support');
$$;
revoke all on function public.is_support_staff() from public, anon;
grant execute on function public.is_support_staff() to authenticated;

-- Extend the pre-existing ticket record without replacing historical tickets.
alter table public.support_tickets
  add column if not exists category text not null default 'other',
  add column if not exists priority text not null default 'normal',
  add column if not exists restaurant_id uuid references public.restaurants(id) on delete set null,
  add column if not exists resolution_summary text,
  add column if not exists resolved_at timestamptz,
  add column if not exists closed_at timestamptz;

-- Enrich existing historical tickets with their restaurant link without changing the order.
update public.support_tickets st
set restaurant_id = o.restaurant_id
from public.orders o
where st.order_id = o.id and st.restaurant_id is null and o.order_channel <> 'direct';

alter table public.support_tickets drop constraint if exists support_tickets_category_check;
alter table public.support_tickets add constraint support_tickets_category_check
  check (category in ('order_issue','restaurant','driver','delivery','payment','other'));
alter table public.support_tickets drop constraint if exists support_tickets_priority_check;
alter table public.support_tickets add constraint support_tickets_priority_check
  check (priority in ('low','normal','high','urgent'));
create index if not exists support_tickets_queue_idx
  on public.support_tickets(status, priority, created_at desc);
create index if not exists support_tickets_restaurant_idx
  on public.support_tickets(restaurant_id, created_at desc) where restaurant_id is not null;

-- Immutable event stream: customer replies, support responses, status changes, assignment,
-- internal notes, and management interventions are appended, never edited or deleted.
create table if not exists public.support_ticket_events (
  id bigint generated always as identity primary key,
  ticket_id uuid not null references public.support_tickets(id) on delete restrict,
  actor_user_id uuid references public.profiles(id) on delete restrict,
  event_type text not null check (event_type in (
    'ticket_created','customer_reply','support_reply','internal_note',
    'status_changed','assigned','priority_changed','manager_intervention','reopened'
  )),
  message text,
  old_status text,
  new_status text,
  old_assignee uuid references public.profiles(id) on delete restrict,
  new_assignee uuid references public.profiles(id) on delete restrict,
  is_internal boolean not null default false,
  created_at timestamptz not null default now(),
  check (message is null or length(message) <= 5000)
);
create index if not exists support_ticket_events_ticket_idx
  on public.support_ticket_events(ticket_id, created_at, id);

create or replace function public.prevent_support_ticket_event_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'سجل معالجة الشكوى تاريخي ولا يسمح بتعديله أو حذفه';
end;
$$;
drop trigger if exists support_ticket_events_immutable on public.support_ticket_events;
create trigger support_ticket_events_immutable
  before update or delete on public.support_ticket_events
  for each row execute function public.prevent_support_ticket_event_mutation();

-- Backfill one initial event for legacy support tickets so their history is not blank.
insert into public.support_ticket_events(ticket_id,actor_user_id,event_type,message,new_status,created_at)
select st.id,st.opened_by,'ticket_created',st.description,st.status,st.created_at
from public.support_tickets st
where not exists (select 1 from public.support_ticket_events ev where ev.ticket_id = st.id);

-- Restaurant and delivery-experience ratings complement the driver_ratings table
-- that already exists from the driver-administration session.
create table if not exists public.restaurant_ratings (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete restrict,
  order_id uuid not null references public.orders(id) on delete restrict,
  customer_id uuid not null references public.customers(id) on delete restrict,
  rating smallint not null check (rating between 1 and 5),
  comment text,
  created_at timestamptz not null default now(),
  unique(order_id,customer_id),
  check (comment is null or length(comment) <= 1200)
);
create index if not exists restaurant_ratings_restaurant_date_idx
  on public.restaurant_ratings(restaurant_id,created_at desc);

create table if not exists public.delivery_experience_ratings (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  customer_id uuid not null references public.customers(id) on delete restrict,
  rating smallint not null check (rating between 1 and 5),
  comment text,
  created_at timestamptz not null default now(),
  unique(order_id,customer_id),
  check (comment is null or length(comment) <= 1200)
);
create index if not exists delivery_experience_ratings_date_idx
  on public.delivery_experience_ratings(created_at desc);

alter table public.support_ticket_events enable row level security;
alter table public.restaurant_ratings enable row level security;
alter table public.delivery_experience_ratings enable row level security;

-- Support users can read the support queue, customers can only read their own tickets.
drop policy if exists support_tickets_related_read on public.support_tickets;
drop policy if exists support_tickets_customer_create on public.support_tickets;
drop policy if exists support_tickets_staff_update on public.support_tickets;
create policy support_tickets_customer_or_support_read on public.support_tickets
  for select to authenticated
  using (
    public.is_support_staff()
    or (opened_by = auth.uid() and exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_active))
  );

create policy support_ticket_events_customer_or_support_read on public.support_ticket_events
  for select to authenticated
  using (
    public.is_support_staff()
    or (
      not is_internal
      and exists (
        select 1 from public.support_tickets st
        join public.profiles p on p.id = st.opened_by
        where st.id = ticket_id and st.opened_by = auth.uid() and p.is_active
      )
    )
  );

create policy driver_ratings_customer_read_own on public.driver_ratings
  for select to authenticated using ((customer_id = auth.uid() and exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_active)) or public.is_support_staff());
create policy restaurant_ratings_customer_or_support_read on public.restaurant_ratings
  for select to authenticated using ((customer_id = auth.uid() and exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_active)) or public.is_support_staff()
    or public.can_manage_restaurant(restaurant_id));
create policy delivery_experience_ratings_customer_or_support_read on public.delivery_experience_ratings
  for select to authenticated using ((customer_id = auth.uid() and exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_active)) or public.is_support_staff());

revoke insert, update, delete on public.support_tickets from anon, authenticated;
revoke insert, update, delete on public.support_ticket_events from anon, authenticated;
revoke insert, update, delete on public.driver_ratings from anon, authenticated;
revoke insert, update, delete on public.restaurant_ratings from anon, authenticated;
revoke insert, update, delete on public.delivery_experience_ratings from anon, authenticated;
grant select on public.support_tickets, public.support_ticket_events,
  public.driver_ratings, public.restaurant_ratings, public.delivery_experience_ratings to authenticated;

-- Ticket creation validates ownership and derives restaurant/driver links from the real order.
create or replace function public.customer_create_support_ticket(
  p_order_id uuid,
  p_category text,
  p_subject text,
  p_description text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_order public.orders%rowtype;
  v_restaurant_id uuid;
  v_driver_id uuid;
  v_ticket_id uuid;
begin
  if v_uid is null then raise exception 'يجب تسجيل الدخول لتقديم شكوى' using errcode = '28000'; end if;
  if not exists(select 1 from public.profiles p where p.id=v_uid and p.is_active) then
    raise exception 'الحساب غير نشط' using errcode = '42501';
  end if;
  if p_category is null or p_category not in ('order_issue','restaurant','driver','delivery','payment','other') then
    raise exception 'نوع الشكوى غير صحيح' using errcode = '22023';
  end if;
  if length(trim(coalesce(p_subject,''))) < 4 or length(trim(p_subject)) > 150 then
    raise exception 'عنوان الشكوى مطلوب (4 إلى 150 حرفاً)' using errcode = '22023';
  end if;
  if length(trim(coalesce(p_description,''))) < 10 or length(trim(p_description)) > 5000 then
    raise exception 'وصف المشكلة مطلوب (10 إلى 5000 حرف)' using errcode = '22023';
  end if;

  if p_order_id is not null then
    select * into v_order from public.orders o
      where o.id=p_order_id and o.customer_id=v_uid;
    if not found then raise exception 'الطلب غير موجود ضمن حسابك' using errcode = '42501'; end if;
    if v_order.order_channel <> 'direct' then v_restaurant_id := v_order.restaurant_id; end if;
    select da.driver_id into v_driver_id
    from public.delivery_assignments da
    where da.order_id=v_order.id and da.status in ('accepted','completed')
    order by coalesce(da.completed_at,da.assigned_at,da.offered_at) desc, da.created_at desc
    limit 1;
  end if;

  insert into public.support_tickets(opened_by,order_id,subject,description,status,assigned_to,
    category,priority,restaurant_id,driver_id)
  values(v_uid,p_order_id,trim(p_subject),trim(p_description),'open',null,
    p_category,'normal',v_restaurant_id,v_driver_id)
  returning id into v_ticket_id;

  insert into public.support_ticket_events(ticket_id,actor_user_id,event_type,message,new_status)
  values(v_ticket_id,v_uid,'ticket_created',trim(p_description),'open');

  insert into public.audit_logs(actor_user_id,action,entity_table,entity_id,after_data)
  values(v_uid,'support_ticket_created','support_tickets',v_ticket_id::text,
    jsonb_build_object('order_id',p_order_id,'category',p_category,'subject',trim(p_subject)));

  insert into public.notifications(user_id,channel,title,body,data)
  select p.id,'in_app','شكوى جديدة',left(trim(p_subject),240),jsonb_build_object('ticket_id',v_ticket_id)
  from public.profiles p
  where p.is_active and exists(select 1 from public.user_roles ur join public.roles r on r.id=ur.role_id
    where ur.user_id=p.id and r.code in ('owner','admin','operations','support'))
  order by case when exists(select 1 from public.user_roles ur join public.roles r on r.id=ur.role_id where ur.user_id=p.id and r.code='owner') then 1
    when exists(select 1 from public.user_roles ur join public.roles r on r.id=ur.role_id where ur.user_id=p.id and r.code='admin') then 2 else 3 end
  limit 1;

  return v_ticket_id;
end;
$$;
revoke all on function public.customer_create_support_ticket(uuid,text,text,text) from public, anon;
grant execute on function public.customer_create_support_ticket(uuid,text,text,text) to authenticated;

create or replace function public.customer_reply_support_ticket(p_ticket_id uuid,p_message text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_ticket public.support_tickets%rowtype;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if not exists(select 1 from public.profiles p where p.id=v_uid and p.is_active) then
    raise exception 'الحساب غير نشط' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_message,''))) < 2 or length(trim(p_message)) > 5000 then
    raise exception 'اكتب رسالة من حرفين إلى 5000 حرف' using errcode = '22023';
  end if;
  select * into v_ticket from public.support_tickets st
    where st.id=p_ticket_id and st.opened_by=v_uid for update;
  if not found then raise exception 'الشكوى غير موجودة ضمن حسابك' using errcode = '42501'; end if;
  if v_ticket.status='closed' then raise exception 'الشكوى مغلقة نهائياً؛ افتح شكوى جديدة عند الحاجة' using errcode = '22023'; end if;

  insert into public.support_ticket_events(ticket_id,actor_user_id,event_type,message,is_internal)
  values(p_ticket_id,v_uid,'customer_reply',trim(p_message),false);
  if v_ticket.status='resolved' then
    update public.support_tickets set status='open',resolved_at=null where id=p_ticket_id;
    insert into public.support_ticket_events(ticket_id,actor_user_id,event_type,message,old_status,new_status)
    values(p_ticket_id,v_uid,'reopened','أعاد العميل فتح الشكوى برد جديد','resolved','open');
  end if;
  update public.support_tickets set updated_at=now() where id=p_ticket_id;

  insert into public.notifications(user_id,channel,title,body,data)
  select coalesce(v_ticket.assigned_to,(select ur.user_id from public.user_roles ur join public.roles r on r.id=ur.role_id
    where r.code in ('owner','admin','operations','support') order by case r.code when 'owner' then 1 when 'admin' then 2 else 3 end limit 1)),
    'in_app','رد جديد من العميل',left(trim(p_message),240),jsonb_build_object('ticket_id',p_ticket_id)
  where coalesce(v_ticket.assigned_to,(select ur.user_id from public.user_roles ur join public.roles r on r.id=ur.role_id
    where r.code in ('owner','admin','operations','support') order by case r.code when 'owner' then 1 when 'admin' then 2 else 3 end limit 1)) is not null;
end;
$$;
revoke all on function public.customer_reply_support_ticket(uuid,text) from public, anon;
grant execute on function public.customer_reply_support_ticket(uuid,text) to authenticated;

-- Support agent directory; only active support/operations/management accounts are returned.
create or replace function public.support_get_agents()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_result jsonb;
begin
  if not public.is_support_staff() then raise exception 'لا تملك صلاحية إدارة الدعم' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'full_name',p.full_name,'roles',x.role_codes)
    order by p.full_name),'[]'::jsonb) into v_result
  from public.profiles p
  join lateral (
    select array_agg(r.code order by r.code) as role_codes
    from public.user_roles ur join public.roles r on r.id=ur.role_id
    where ur.user_id=p.id and r.code in ('owner','admin','operations','support')
  ) x on cardinality(x.role_codes)>0
  where p.is_active;
  return v_result;
end;
$$;
revoke all on function public.support_get_agents() from public, anon;
grant execute on function public.support_get_agents() to authenticated;

create or replace function public.support_get_ticket_queue(p_status text default null,p_limit integer default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_result jsonb;
begin
  if not public.is_support_staff() then raise exception 'لا تملك صلاحية الوصول إلى لوحة الدعم' using errcode = '42501'; end if;
  if p_limit is null or p_limit<1 or p_limit>200 then raise exception 'حد عرض الشكاوى غير صحيح' using errcode = '22023'; end if;
  if p_status is not null and p_status not in ('open','in_progress','resolved','closed') then
    raise exception 'حالة الشكوى غير صحيحة' using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(t.ticket_json order by t.priority_rank,t.created_at asc),'[]'::jsonb)
  into v_result
  from (
    select st.created_at,
      case st.priority when 'urgent' then 1 when 'high' then 2 when 'normal' then 3 else 4 end as priority_rank,
      jsonb_build_object(
        'id',st.id,'opened_by',st.opened_by,'order_id',st.order_id,'order_number',o.order_number,
        'subject',st.subject,'description',st.description,'category',st.category,'priority',st.priority,
        'status',st.status,'assigned_to',st.assigned_to,'assigned_name',ap.full_name,
        'restaurant_id',st.restaurant_id,'restaurant_name',r.name,
        'driver_id',st.driver_id,'driver_name',dp.full_name,'driver_phone',dp.phone,
        'customer_name',cp.full_name,'customer_phone',cp.phone,
        'resolution_summary',st.resolution_summary,'created_at',st.created_at,'updated_at',st.updated_at,
        'resolved_at',st.resolved_at,'closed_at',st.closed_at,
        'events',coalesce((
          select jsonb_agg(jsonb_build_object(
            'id',ev.id,'event_type',ev.event_type,'message',ev.message,
            'actor_user_id',ev.actor_user_id,'actor_name',ep.full_name,
            'old_status',ev.old_status,'new_status',ev.new_status,
            'old_assignee',ev.old_assignee,'new_assignee',ev.new_assignee,
            'is_internal',ev.is_internal,'created_at',ev.created_at
          ) order by ev.created_at,ev.id)
          from public.support_ticket_events ev
          left join public.profiles ep on ep.id=ev.actor_user_id
          where ev.ticket_id=st.id
        ),'[]'::jsonb)
      ) as ticket_json
    from public.support_tickets st
    join public.profiles cp on cp.id=st.opened_by
    left join public.orders o on o.id=st.order_id
    left join public.restaurants r on r.id=st.restaurant_id
    left join public.drivers d on d.id=st.driver_id
    left join public.profiles dp on dp.id=d.user_id
    left join public.profiles ap on ap.id=st.assigned_to
    where p_status is null or st.status=p_status
    order by case st.priority when 'urgent' then 1 when 'high' then 2 when 'normal' then 3 else 4 end,
      case st.status when 'open' then 1 when 'in_progress' then 2 when 'resolved' then 3 else 4 end,
      st.created_at asc
    limit p_limit
  ) t;
  return v_result;
end;
$$;
revoke all on function public.support_get_ticket_queue(text,integer) from public, anon;
grant execute on function public.support_get_ticket_queue(text,integer) to authenticated;

create or replace function public.support_update_ticket(
  p_ticket_id uuid,
  p_action text,
  p_message text default null,
  p_status text default null,
  p_assigned_to uuid default null,
  p_priority text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ticket public.support_tickets%rowtype;
  v_uid uuid := auth.uid();
  v_new_status text;
  v_event_type text;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if not public.is_support_staff() then raise exception 'لا تملك صلاحية معالجة الشكاوى' using errcode = '42501'; end if;
  select * into v_ticket from public.support_tickets where id=p_ticket_id for update;
  if not found then raise exception 'الشكوى غير موجودة' using errcode = 'P0002'; end if;

  if p_action in ('reply','internal_note','manager_intervention') then
    if length(trim(coalesce(p_message,'')))<2 or length(trim(p_message))>5000 then
      raise exception 'الرسالة مطلوبة (2 إلى 5000 حرف)' using errcode = '22023';
    end if;
    if p_action='manager_intervention' and not (public.has_role('owner') or public.has_role('admin') or public.has_role('operations')) then
      raise exception 'التدخل الإداري متاح للمالك والمدير والعمليات فقط' using errcode = '42501';
    end if;
    v_event_type := case p_action when 'reply' then 'support_reply' when 'internal_note' then 'internal_note' else 'manager_intervention' end;
    insert into public.support_ticket_events(ticket_id,actor_user_id,event_type,message,is_internal)
    values(p_ticket_id,v_uid,v_event_type,trim(p_message),p_action in ('internal_note','manager_intervention'));
    if p_action='reply' then
      insert into public.notifications(user_id,channel,title,body,data)
      values(v_ticket.opened_by,'in_app','رد من فريق الدعم',left(trim(p_message),240),jsonb_build_object('ticket_id',p_ticket_id));
    end if;
  elsif p_action='status' then
    if p_status is null or p_status not in ('open','in_progress','resolved','closed') then raise exception 'حالة الشكوى غير صحيحة' using errcode = '22023'; end if;
    if p_status='closed' and not (public.has_role('owner') or public.has_role('admin') or public.has_role('operations')) then
      raise exception 'إغلاق الشكوى نهائياً يتطلب صلاحية المدير أو العمليات' using errcode = '42501';
    end if;
    v_new_status := p_status;
    update public.support_tickets set status=v_new_status,
      resolved_at=case when v_new_status='resolved' then now() when v_new_status in ('open','in_progress') then null else resolved_at end,
      closed_at=case when v_new_status='closed' then now() when v_new_status<>'closed' then null else closed_at end,
      resolution_summary=case when v_new_status='resolved' and nullif(trim(coalesce(p_message,'')),'') is not null then trim(p_message) else resolution_summary end
    where id=p_ticket_id;
    insert into public.support_ticket_events(ticket_id,actor_user_id,event_type,message,old_status,new_status)
    values(p_ticket_id,v_uid,'status_changed',nullif(trim(coalesce(p_message,'')),''),v_ticket.status,v_new_status);
  elsif p_action='assign' then
    if p_assigned_to is not null and not exists (
      select 1 from public.profiles p where p.id=p_assigned_to and p.is_active
        and exists(select 1 from public.user_roles ur join public.roles r on r.id=ur.role_id
          where ur.user_id=p.id and r.code in ('owner','admin','operations','support'))
    ) then raise exception 'موظف الدعم المحدد غير نشط أو لا يملك صلاحية الدعم' using errcode = '22023'; end if;
    update public.support_tickets set assigned_to=p_assigned_to where id=p_ticket_id;
    insert into public.support_ticket_events(ticket_id,actor_user_id,event_type,message,old_assignee,new_assignee)
    values(p_ticket_id,v_uid,'assigned',nullif(trim(coalesce(p_message,'')),''),v_ticket.assigned_to,p_assigned_to);
    if p_assigned_to is not null and p_assigned_to is distinct from v_ticket.assigned_to then
      insert into public.notifications(user_id,channel,title,body,data)
      values(p_assigned_to,'in_app','تم تعيين شكوى لك',left(v_ticket.subject,240),jsonb_build_object('ticket_id',p_ticket_id));
    end if;
  elsif p_action='priority' then
    if p_priority is null or p_priority not in ('low','normal','high','urgent') then raise exception 'درجة الأولوية غير صحيحة' using errcode = '22023'; end if;
    update public.support_tickets set priority=p_priority where id=p_ticket_id;
    insert into public.support_ticket_events(ticket_id,actor_user_id,event_type,message)
    values(p_ticket_id,v_uid,'priority_changed',p_priority);
  else
    raise exception 'إجراء الشكوى غير معروف' using errcode = '22023';
  end if;

  update public.support_tickets set updated_at=now() where id=p_ticket_id;
  insert into public.audit_logs(actor_user_id,action,entity_table,entity_id,before_data,after_data)
  values(v_uid,'support_ticket_'||p_action,'support_tickets',p_ticket_id::text,
    jsonb_build_object('status',v_ticket.status,'priority',v_ticket.priority,'assigned_to',v_ticket.assigned_to),
    jsonb_build_object('action',p_action,'status',coalesce(p_status,v_ticket.status),
      'priority',case when p_action='priority' then p_priority else v_ticket.priority end,
      'assigned_to',case when p_action='assign' then p_assigned_to else v_ticket.assigned_to end));
end;
$$;
revoke all on function public.support_update_ticket(uuid,text,text,text,uuid,text) from public, anon;
grant execute on function public.support_update_ticket(uuid,text,text,text,uuid,text) to authenticated;

-- Ratings are submitted only after a delivered order, and the server resolves its restaurant/driver links.
create or replace function public.customer_submit_order_ratings(
  p_order_id uuid,
  p_restaurant_rating smallint default null,
  p_driver_rating smallint default null,
  p_delivery_rating smallint default null,
  p_comment text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_order public.orders%rowtype;
  v_driver_id uuid;
  v_saved jsonb := '{}'::jsonb;
begin
  if v_uid is null then raise exception 'يجب تسجيل الدخول لتقييم الطلب' using errcode = '28000'; end if;
  if not exists(select 1 from public.profiles p where p.id=v_uid and p.is_active) then
    raise exception 'الحساب غير نشط' using errcode = '42501';
  end if;
  if p_restaurant_rating is null and p_driver_rating is null and p_delivery_rating is null then
    raise exception 'اختر تقييماً واحداً على الأقل' using errcode = '22023';
  end if;
  if (p_restaurant_rating is not null and p_restaurant_rating not between 1 and 5)
    or (p_driver_rating is not null and p_driver_rating not between 1 and 5)
    or (p_delivery_rating is not null and p_delivery_rating not between 1 and 5) then
    raise exception 'يجب أن يكون التقييم من نجمة إلى خمس نجوم' using errcode = '22023';
  end if;
  if length(coalesce(p_comment,''))>1200 then raise exception 'التعليق أطول من الحد المسموح' using errcode = '22023'; end if;
  select * into v_order from public.orders o where o.id=p_order_id and o.customer_id=v_uid;
  if not found then raise exception 'الطلب غير موجود ضمن حسابك' using errcode = '42501'; end if;
  if v_order.status<>'delivered' then raise exception 'يمكن تقييم الطلب بعد تأكيد تسليمه فقط' using errcode = '22023'; end if;
  if p_restaurant_rating is not null and v_order.order_channel='direct' then
    raise exception 'طلب الدليفري المباشر لا يرتبط بتقييم مطعم' using errcode = '22023';
  end if;
  if p_delivery_rating is not null and v_order.fulfillment_type<>'delivery' then
    raise exception 'تقييم التوصيل متاح لطلبات التوصيل فقط' using errcode = '22023';
  end if;

  if p_driver_rating is not null or p_delivery_rating is not null then
    select da.driver_id into v_driver_id from public.delivery_assignments da
    where da.order_id=p_order_id and da.status in ('accepted','completed')
    order by coalesce(da.completed_at,da.assigned_at,da.offered_at) desc, da.created_at desc limit 1;
    if p_driver_rating is not null and v_driver_id is null then
      raise exception 'لا يوجد سائق استلم هذا الطلب لتقييمه' using errcode = '22023';
    end if;
  end if;

  if p_restaurant_rating is not null then
    insert into public.restaurant_ratings(restaurant_id,order_id,customer_id,rating,comment)
    values(v_order.restaurant_id,p_order_id,v_uid,p_restaurant_rating,nullif(trim(coalesce(p_comment,'')),''));
    v_saved := v_saved || jsonb_build_object('restaurant',true);
  end if;
  if p_driver_rating is not null then
    insert into public.driver_ratings(driver_id,order_id,customer_id,rating,comment)
    values(v_driver_id,p_order_id,v_uid,p_driver_rating,nullif(trim(coalesce(p_comment,'')),''));
    v_saved := v_saved || jsonb_build_object('driver',true);
  end if;
  if p_delivery_rating is not null then
    insert into public.delivery_experience_ratings(order_id,customer_id,rating,comment)
    values(p_order_id,v_uid,p_delivery_rating,nullif(trim(coalesce(p_comment,'')),''));
    v_saved := v_saved || jsonb_build_object('delivery',true);
  end if;
  return v_saved;
end;
$$;
revoke all on function public.customer_submit_order_ratings(uuid,smallint,smallint,smallint,text) from public, anon;
grant execute on function public.customer_submit_order_ratings(uuid,smallint,smallint,smallint,text) to authenticated;

-- Preserve the customer history API and add the assigned-driver facts used by review eligibility.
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
        'id',ord.id,'restaurant_id',ord.restaurant_id,'restaurant_name',r.name,
        'order_number',ord.order_number,'status',ord.status,'order_channel',ord.order_channel,
        'fulfillment_type',ord.fulfillment_type,'payment_status',ord.payment_status,
        'currency_code',ord.currency_code,'subtotal_syp',ord.subtotal_minor,
        'discount_syp',ord.discount_minor,'delivery_fee_syp',ord.delivery_fee_minor,
        'service_fee_syp',ord.service_fee_minor,'total_syp',ord.total_minor,
        'placed_at',ord.placed_at,'delivered_at',ord.delivered_at,
        'assigned_driver',(
          select jsonb_build_object('driver_id',da.driver_id,'assignment_status',da.status)
          from public.delivery_assignments da
          where da.order_id=ord.id and da.status in ('accepted','completed')
          order by coalesce(da.completed_at,da.assigned_at,da.offered_at) desc,da.created_at desc limit 1
        ),
        'items',coalesce((
          select jsonb_agg(jsonb_build_object(
            'id',oi.id,'product_id',oi.product_id,'product_name',oi.product_name_snapshot,
            'quantity',oi.quantity,'unit_price_syp',oi.unit_price_minor,
            'line_total_syp',oi.line_total_minor,'selected_options',oi.selected_options
          ) order by oi.created_at,oi.id)
          from public.order_items oi where oi.order_id=ord.id
        ),'[]'::jsonb)
      ) as order_json
    from public.orders ord
    left join public.restaurants r on r.id=ord.restaurant_id
    where ord.customer_id=v_uid
    order by ord.created_at desc limit p_limit
  ) order_row;
  return v_result;
end;
$$;
revoke all on function public.get_customer_order_history(integer) from public, anon;
grant execute on function public.get_customer_order_history(integer) to authenticated;

-- Realtime is best-effort; polling remains available to clients when publication is not configured.
do $$
begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then
    if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='support_tickets') then
      alter publication supabase_realtime add table public.support_tickets;
    end if;
    if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='support_ticket_events') then
      alter publication supabase_realtime add table public.support_ticket_events;
    end if;
  end if;
end $$;


create or replace function public.support_get_rating_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_result jsonb;
begin
  if not public.is_support_staff() then raise exception 'لا تملك صلاحية عرض ملخص التقييمات' using errcode = '42501'; end if;
  select jsonb_build_object(
    'restaurant',jsonb_build_object('count',coalesce((select count(*) from public.restaurant_ratings),0),
      'average',coalesce((select round(avg(rating)::numeric,2) from public.restaurant_ratings),0)),
    'driver',jsonb_build_object('count',coalesce((select count(*) from public.driver_ratings),0),
      'average',coalesce((select round(avg(rating)::numeric,2) from public.driver_ratings),0)),
    'delivery',jsonb_build_object('count',coalesce((select count(*) from public.delivery_experience_ratings),0),
      'average',coalesce((select round(avg(rating)::numeric,2) from public.delivery_experience_ratings),0)),
    'recent',coalesce((
      select jsonb_agg(x.item order by x.created_at desc) from (
        select jsonb_build_object('kind','restaurant','name',r.name,'rating',rr.rating,
          'comment',rr.comment,'order_id',rr.order_id,'created_at',rr.created_at) as item,rr.created_at
        from public.restaurant_ratings rr join public.restaurants r on r.id=rr.restaurant_id
        union all
        select jsonb_build_object('kind','driver','name',p.full_name,'rating',dr.rating,
          'comment',dr.comment,'order_id',dr.order_id,'created_at',dr.created_at),dr.created_at
        from public.driver_ratings dr join public.drivers d on d.id=dr.driver_id join public.profiles p on p.id=d.user_id
        union all
        select jsonb_build_object('kind','delivery','name','تجربة التوصيل','rating',er.rating,
          'comment',er.comment,'order_id',er.order_id,'created_at',er.created_at),er.created_at
        from public.delivery_experience_ratings er
        order by created_at desc limit 20
      ) x
    ),'[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;
revoke all on function public.support_get_rating_overview() from public, anon;
grant execute on function public.support_get_rating_overview() to authenticated;
