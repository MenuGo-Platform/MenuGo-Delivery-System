-- Session 10: complete driver administration, employment history and manual assignment.
-- Additive migration: preserves all Session 01-09 tables and records.

alter table public.drivers
  add column if not exists employment_status text not null default 'pending_approval'
    check (employment_status in ('active','suspended','terminated','pending_reapproval','pending_approval')),
  add column if not exists terminated_at timestamptz,
  add column if not exists terminated_by uuid references public.profiles(id) on delete set null,
  add column if not exists termination_reason text,
  add column if not exists suspension_reason text;

alter table public.drivers alter column employment_status set default 'pending_approval';
alter table public.drivers drop constraint if exists drivers_employment_status_check;
alter table public.drivers add constraint drivers_employment_status_check
  check (employment_status in ('active','suspended','terminated','pending_reapproval','pending_approval'));
update public.drivers set employment_status = case
  when approval_status='approved' then 'active'
  when approval_status='suspended' then 'suspended'
  else 'pending_approval' end
where employment_status='pending_approval' or
  (employment_status='active' and approval_status <> 'approved');

alter table public.driver_documents
  add column if not exists rejection_reason text;

create table if not exists public.driver_status_history (
  id bigint generated always as identity primary key,
  driver_id uuid not null references public.drivers(id) on delete restrict,
  action text not null check (action in (
    'approved','suspended','reactivated','terminated','rehire_requested',
    'rehire_approved','application_reviewed','document_approved','document_rejected'
  )),
  previous_status text,
  new_status text,
  reason text,
  actor_user_id uuid references public.profiles(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists driver_status_history_driver_idx
  on public.driver_status_history(driver_id, created_at desc);

alter table public.driver_status_history enable row level security;
drop policy if exists driver_status_history_staff_read on public.driver_status_history;
create policy driver_status_history_staff_read on public.driver_status_history
  for select to authenticated using (public.is_company_staff());

-- The history table is append-only for clients; writes are performed by trusted RPCs.
revoke insert, update, delete on public.driver_status_history from anon, authenticated;

create or replace function public.driver_admin_review_application(
  p_application_id uuid,
  p_decision text,
  p_rejection_reason text default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_app public.driver_applications%rowtype;
  v_driver_id uuid;
begin
  if not (public.has_role('owner') or public.has_role('admin') or public.has_role('operations')) then
    raise exception 'غير مصرح بمراجعة طلبات السائقين' using errcode = '42501';
  end if;
  if p_decision not in ('approved','rejected','under_review') then
    raise exception 'قرار المراجعة غير صالح' using errcode = '22023';
  end if;
  if p_decision = 'rejected' and nullif(trim(coalesce(p_rejection_reason,'')), '') is null then
    raise exception 'سبب رفض الطلب إلزامي' using errcode = '22023';
  end if;

  select * into v_app from public.driver_applications
    where id = p_application_id for update;
  if not found then raise exception 'طلب الانضمام غير موجود' using errcode = 'P0002'; end if;
  if v_app.status in ('approved','rejected') then
    raise exception 'تم اتخاذ قرار نهائي بهذا الطلب مسبقاً' using errcode = '23514';
  end if;

  update public.driver_applications
  set status = p_decision, reviewed_by = auth.uid(), reviewed_at = now(),
      rejection_reason = case when p_decision = 'rejected' then trim(p_rejection_reason) else null end,
      updated_at = now()
  where id = p_application_id;

  if p_decision = 'approved' then
    insert into public.drivers(user_id, application_id, approval_status, availability_status, employment_status, approved_by, approved_at)
    values (v_app.user_id, v_app.id, 'approved', 'offline', 'active', auth.uid(), now())
    on conflict (user_id) do update
      set application_id = excluded.application_id,
          approval_status = 'approved',
          employment_status = case when public.drivers.employment_status in ('pending_reapproval','pending_approval') then 'active'
                                   else public.drivers.employment_status end,
          approved_by = auth.uid(), approved_at = now(), updated_at = now()
    returning id into v_driver_id;

    insert into public.user_roles(user_id, role_id, assigned_by)
    select v_app.user_id, r.id, auth.uid()
    from public.roles r where r.code = 'driver'
    on conflict (user_id, role_id) do nothing;

    insert into public.driver_status_history(driver_id, action, previous_status, new_status, reason, actor_user_id, metadata)
    values (v_driver_id, 'approved', null, 'active', 'اعتماد طلب الانضمام', auth.uid(),
      jsonb_build_object('application_id', v_app.id));
  end if;

  insert into public.audit_logs(actor_user_id, action, entity_table, entity_id, before_data, after_data)
  values (auth.uid(), 'driver_application_' || p_decision, 'driver_applications', v_app.id::text,
    jsonb_build_object('status',v_app.status),
    jsonb_build_object('status',p_decision,'rejection_reason',case when p_decision='rejected' then trim(p_rejection_reason) else null end));

  return jsonb_build_object('ok',true,'driver_id',v_driver_id,'status',p_decision);
end;
$$;

create or replace function public.driver_admin_review_document(
  p_document_id uuid,
  p_decision text,
  p_rejection_reason text default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_doc public.driver_documents%rowtype;
begin
  if not (public.has_role('owner') or public.has_role('admin') or public.has_role('operations')) then
    raise exception 'غير مصرح بمراجعة وثائق السائقين' using errcode = '42501';
  end if;
  if p_decision not in ('approved','rejected') then
    raise exception 'قرار الوثيقة غير صالح' using errcode = '22023';
  end if;
  if p_decision = 'rejected' and nullif(trim(coalesce(p_rejection_reason,'')), '') is null then
    raise exception 'سبب رفض الوثيقة إلزامي' using errcode = '22023';
  end if;
  select * into v_doc from public.driver_documents where id = p_document_id for update;
  if not found then raise exception 'الوثيقة غير موجودة' using errcode = 'P0002'; end if;

  update public.driver_documents
  set status = p_decision, reviewed_by = auth.uid(), reviewed_at = now(),
      rejection_reason = case when p_decision='rejected' then trim(p_rejection_reason) else null end
  where id = p_document_id;

  insert into public.driver_status_history(driver_id, action, previous_status, new_status, reason, actor_user_id, metadata)
  values (v_doc.driver_id,
    case when p_decision='approved' then 'document_approved' else 'document_rejected' end,
    v_doc.status, p_decision,
    case when p_decision='rejected' then trim(p_rejection_reason) else null end,
    auth.uid(), jsonb_build_object('document_id',v_doc.id,'document_type',v_doc.document_type));

  insert into public.audit_logs(actor_user_id, action, entity_table, entity_id, before_data, after_data)
  values (auth.uid(), 'driver_document_' || p_decision, 'driver_documents', v_doc.id::text,
    jsonb_build_object('status',v_doc.status),
    jsonb_build_object('status',p_decision,'rejection_reason',case when p_decision='rejected' then trim(p_rejection_reason) else null end));
  return jsonb_build_object('ok',true);
end;
$$;

create or replace function public.driver_admin_suspend(
  p_driver_id uuid, p_reason text default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_driver public.drivers%rowtype;
begin
  if not (public.has_role('owner') or public.has_role('admin') or public.has_role('operations')) then
    raise exception 'غير مصرح بإيقاف السائق' using errcode = '42501';
  end if;
  if nullif(trim(coalesce(p_reason,'')), '') is null then
    raise exception 'سبب الإيقاف إلزامي' using errcode = '22023';
  end if;
  select * into v_driver from public.drivers where id=p_driver_id for update;
  if not found then raise exception 'السائق غير موجود' using errcode = 'P0002'; end if;
  if v_driver.employment_status='terminated' then raise exception 'السائق مفصول نهائياً' using errcode = '23514'; end if;
  if v_driver.employment_status='suspended' then raise exception 'السائق موقوف مسبقاً' using errcode = '23514'; end if;
  if exists(select 1 from public.delivery_assignments where driver_id=p_driver_id and status='accepted') then
    raise exception 'يجب نقل المهمة النشطة إلى سائق آخر قبل إيقاف هذا السائق' using errcode = '23514';
  end if;

  update public.drivers set employment_status='suspended', approval_status='suspended',
    availability_status='paused', suspension_reason=trim(p_reason), updated_at=now()
  where id=p_driver_id;

  update public.delivery_assignments set status='cancelled', responded_at=now()
    where driver_id=p_driver_id and status='offered';
  update public.delivery_dispatches dd set status='pending', assigned_driver_id=null,
    next_attempt_at=now(), last_error='driver_suspended'
    where exists (select 1 from public.delivery_assignments da
      where da.order_id=dd.order_id and da.driver_id=p_driver_id and da.status='cancelled')
      and dd.status='offered';

  insert into public.driver_status_history(driver_id,action,previous_status,new_status,reason,actor_user_id)
  values(p_driver_id,'suspended',v_driver.employment_status,'suspended',trim(p_reason),auth.uid());
  insert into public.audit_logs(actor_user_id,action,entity_table,entity_id,before_data,after_data)
  values(auth.uid(),'driver_suspended','drivers',p_driver_id::text,
    jsonb_build_object('employment_status',v_driver.employment_status,'approval_status',v_driver.approval_status),
    jsonb_build_object('employment_status','suspended','reason',trim(p_reason)));
  return jsonb_build_object('ok',true);
end;
$$;

create or replace function public.driver_admin_reactivate(
  p_driver_id uuid, p_reason text default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_driver public.drivers%rowtype;
begin
  if not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'إعادة التفعيل تتطلب صلاحية المدير أو المالك' using errcode = '42501';
  end if;
  select * into v_driver from public.drivers where id=p_driver_id for update;
  if not found then raise exception 'السائق غير موجود' using errcode = 'P0002'; end if;
  if v_driver.employment_status <> 'suspended' then raise exception 'السائق ليس موقوفاً مؤقتاً' using errcode = '23514'; end if;
  if exists (select 1 from public.driver_documents where driver_id=p_driver_id and status <> 'approved') then
    raise exception 'لا يمكن إعادة التفعيل قبل اعتماد جميع الوثائق المسجلة' using errcode = '23514';
  end if;

  update public.drivers set employment_status='active', approval_status='approved',
    availability_status='offline', suspension_reason=null, updated_at=now()
  where id=p_driver_id;
  insert into public.driver_status_history(driver_id,action,previous_status,new_status,reason,actor_user_id)
  values(p_driver_id,'reactivated',v_driver.employment_status,'active',nullif(trim(coalesce(p_reason,'')),''),auth.uid());
  insert into public.audit_logs(actor_user_id,action,entity_table,entity_id,before_data,after_data)
  values(auth.uid(),'driver_reactivated','drivers',p_driver_id::text,
    jsonb_build_object('employment_status',v_driver.employment_status),
    jsonb_build_object('employment_status','active','reason',nullif(trim(coalesce(p_reason,'')),'')));
  return jsonb_build_object('ok',true);
end;
$$;

create or replace function public.driver_admin_terminate(
  p_driver_id uuid, p_reason text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_driver public.drivers%rowtype;
begin
  if not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'الفصل النهائي يتطلب صلاحية المدير أو المالك' using errcode = '42501';
  end if;
  if nullif(trim(coalesce(p_reason,'')), '') is null then
    raise exception 'سبب الفصل النهائي إلزامي' using errcode = '22023';
  end if;
  select * into v_driver from public.drivers where id=p_driver_id for update;
  if not found then raise exception 'السائق غير موجود' using errcode = 'P0002'; end if;
  if v_driver.employment_status='terminated' then raise exception 'السائق مفصول مسبقاً' using errcode = '23514'; end if;
  if exists(select 1 from public.delivery_assignments where driver_id=p_driver_id and status='accepted') then
    raise exception 'يجب نقل المهمة النشطة إلى سائق آخر قبل الفصل النهائي' using errcode = '23514';
  end if;

  update public.drivers set employment_status='terminated', approval_status='suspended',
    availability_status='offline', terminated_at=now(), terminated_by=auth.uid(),
    termination_reason=trim(p_reason), updated_at=now()
  where id=p_driver_id;

  update public.delivery_assignments set status='cancelled', responded_at=now()
    where driver_id=p_driver_id and status='offered';
  update public.delivery_dispatches dd set status='pending', assigned_driver_id=null,
    next_attempt_at=now(), last_error='driver_terminated'
    where exists (select 1 from public.delivery_assignments da
      where da.order_id=dd.order_id and da.driver_id=p_driver_id and da.status='cancelled')
      and dd.status='offered';

  insert into public.driver_status_history(driver_id,action,previous_status,new_status,reason,actor_user_id)
  values(p_driver_id,'terminated',v_driver.employment_status,'terminated',trim(p_reason),auth.uid());
  insert into public.audit_logs(actor_user_id,action,entity_table,entity_id,before_data,after_data)
  values(auth.uid(),'driver_terminated','drivers',p_driver_id::text,
    jsonb_build_object('employment_status',v_driver.employment_status),
    jsonb_build_object('employment_status','terminated','reason',trim(p_reason),'terminated_at',now()));
  return jsonb_build_object('ok',true);
end;
$$;

create or replace function public.driver_admin_request_rehire(
  p_driver_id uuid, p_reason text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_driver public.drivers%rowtype;
begin
  if not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'إعادة التوظيف تتطلب صلاحية المدير أو المالك' using errcode = '42501';
  end if;
  if nullif(trim(coalesce(p_reason,'')), '') is null then
    raise exception 'سبب طلب إعادة التوظيف إلزامي' using errcode = '22023';
  end if;
  select * into v_driver from public.drivers where id=p_driver_id for update;
  if not found then raise exception 'السائق غير موجود' using errcode = 'P0002'; end if;
  if v_driver.employment_status <> 'terminated' then raise exception 'إعادة التوظيف متاحة للسائق المفصول نهائياً فقط' using errcode = '23514'; end if;

  update public.drivers set employment_status='pending_reapproval', approval_status='suspended',
    availability_status='offline', updated_at=now()
  where id=p_driver_id;
  insert into public.driver_status_history(driver_id,action,previous_status,new_status,reason,actor_user_id)
  values(p_driver_id,'rehire_requested','terminated','pending_reapproval',trim(p_reason),auth.uid());
  insert into public.audit_logs(actor_user_id,action,entity_table,entity_id,before_data,after_data)
  values(auth.uid(),'driver_rehire_requested','drivers',p_driver_id::text,
    jsonb_build_object('employment_status','terminated'),
    jsonb_build_object('employment_status','pending_reapproval','reason',trim(p_reason)));
  return jsonb_build_object('ok',true);
end;
$$;

create or replace function public.driver_admin_approve_rehire(
  p_driver_id uuid
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_driver public.drivers%rowtype;
begin
  if not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'اعتماد إعادة التوظيف يتطلب صلاحية المدير أو المالك' using errcode = '42501';
  end if;
  select * into v_driver from public.drivers where id=p_driver_id for update;
  if not found then raise exception 'السائق غير موجود' using errcode = 'P0002'; end if;
  if v_driver.employment_status <> 'pending_reapproval' then raise exception 'لا يوجد طلب إعادة توظيف بانتظار الاعتماد' using errcode = '23514'; end if;
  if exists (select 1 from public.driver_documents where driver_id=p_driver_id and status <> 'approved') then
    raise exception 'يجب اعتماد جميع الوثائق المسجلة قبل إعادة التوظيف' using errcode = '23514';
  end if;

  update public.drivers set employment_status='active', approval_status='approved',
    availability_status='offline', terminated_at=null, terminated_by=null,
    termination_reason=null, suspension_reason=null, approved_by=auth.uid(), approved_at=now(), updated_at=now()
  where id=p_driver_id;
  insert into public.driver_status_history(driver_id,action,previous_status,new_status,reason,actor_user_id)
  values(p_driver_id,'rehire_approved','pending_reapproval','active','اعتماد إعادة التوظيف',auth.uid());
  insert into public.audit_logs(actor_user_id,action,entity_table,entity_id,before_data,after_data)
  values(auth.uid(),'driver_rehire_approved','drivers',p_driver_id::text,
    jsonb_build_object('employment_status','pending_reapproval'),
    jsonb_build_object('employment_status','active','approved_by',auth.uid()));
  return jsonb_build_object('ok',true);
end;
$$;

create or replace function public.admin_assign_driver_to_order(
  p_order_id uuid, p_driver_id uuid, p_reason text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_driver public.drivers%rowtype;
  v_previous uuid;
  v_assignment uuid;
begin
  if not (public.has_role('owner') or public.has_role('admin') or public.has_role('operations')) then
    raise exception 'غير مصرح بتعيين السائقين' using errcode = '42501';
  end if;
  if nullif(trim(coalesce(p_reason,'')), '') is null then
    raise exception 'سبب التعيين أو إعادة الإسناد إلزامي' using errcode = '22023';
  end if;

  select * into v_order from public.orders where id=p_order_id for update;
  if not found then raise exception 'الطلب غير موجود' using errcode = 'P0002'; end if;
  if v_order.status not in ('ready','assigned') then
    raise exception 'لا يمكن إسناد السائق إلا للطلب الجاهز أو المسند' using errcode = '23514';
  end if;
  select * into v_driver from public.drivers where id=p_driver_id for update;
  if not found or v_driver.approval_status <> 'approved' or v_driver.employment_status <> 'active' or v_driver.availability_status <> 'available'
     or not exists (select 1 from public.profiles p where p.id=v_driver.user_id and p.is_active) then
    raise exception 'السائق غير معتمد أو غير نشط أو موقوف' using errcode = '23514';
  end if;
  if exists (select 1 from public.delivery_assignments
      where driver_id=p_driver_id and status='accepted' and order_id <> p_order_id) then
    raise exception 'السائق ينفذ طلباً آخر حالياً' using errcode = '23514';
  end if;

  select driver_id into v_previous from public.delivery_assignments
    where order_id=p_order_id and status in ('offered','accepted')
    order by created_at desc limit 1 for update;
  if v_previous = p_driver_id then
    raise exception 'السائق نفسه مسند إلى الطلب حالياً' using errcode = '23514';
  end if;

  update public.delivery_assignments set status='cancelled', responded_at=now()
    where order_id=p_order_id and status in ('offered','accepted');

  insert into public.delivery_assignments(order_id,driver_id,status,responded_at,assigned_at,dispatch_metadata)
  values(p_order_id,p_driver_id,'accepted',now(),now(),
    jsonb_build_object('source','manual_admin_assignment','reason',trim(p_reason),'previous_driver_id',v_previous,'actor_user_id',auth.uid()))
  returning id into v_assignment;

  if v_previous is not null then
    update public.drivers set availability_status='available', updated_at=now()
      where id=v_previous and employment_status='active' and approval_status='approved';
  end if;
  update public.orders set status='assigned', updated_at=now() where id=p_order_id;
  update public.drivers set availability_status='busy', updated_at=now() where id=p_driver_id;
  update public.delivery_dispatches set status='assigned', assigned_driver_id=p_driver_id,
    last_error=null, updated_at=now() where order_id=p_order_id;

  insert into public.order_status_history(order_id,old_status,new_status,changed_by,note)
  values(p_order_id,v_order.status,'assigned',auth.uid(),'إسناد يدوي: '||trim(p_reason));
  insert into public.audit_logs(actor_user_id,action,entity_table,entity_id,before_data,after_data)
  values(auth.uid(),case when v_previous is null then 'driver_manually_assigned' else 'driver_reassigned' end,
    'delivery_assignments',v_assignment::text,
    jsonb_build_object('previous_driver_id',v_previous,'order_id',p_order_id),
    jsonb_build_object('new_driver_id',p_driver_id,'reason',trim(p_reason)));
  return jsonb_build_object('ok',true,'assignment_id',v_assignment,'previous_driver_id',v_previous);
end;
$$;

-- Ensure the dispatch worker also excludes suspended/terminated/pending-reapproval drivers.
create or replace function public.dispatch_get_candidates(
  p_order_id uuid,
  p_max_location_age_seconds integer default 180,
  p_limit integer default 50,
  p_exclude_tried boolean default true
)
returns table(driver_id uuid, latitude double precision, longitude double precision,
              location_received_at timestamptz, service_zone_id uuid)
language plpgsql security definer set search_path = ''
as $$
declare v_order public.orders%rowtype; v_zone_id uuid;
begin
  if p_max_location_age_seconds < 30 or p_max_location_age_seconds > 900 then
    raise exception 'Invalid location freshness window' using errcode = '22023';
  end if;
  if p_limit < 1 or p_limit > 100 then raise exception 'Invalid candidate limit' using errcode = '22023'; end if;
  select * into v_order from public.orders o where o.id=p_order_id and o.status='ready' for share;
  if not found or v_order.delivery_location is null then return; end if;
  select z.id into v_zone_id from public.delivery_zones z
    join public.restaurants r on r.id=v_order.restaurant_id
    where z.is_active and z.boundary is not null and r.location is not null
      and extensions.st_covers(z.boundary::extensions.geometry,r.location::extensions.geometry)
      and extensions.st_covers(z.boundary::extensions.geometry,v_order.delivery_location::extensions.geometry)
    order by z.name limit 1;
  if v_zone_id is null then return; end if;
  return query
  select d.id, extensions.st_y(loc.location::extensions.geometry),
    extensions.st_x(loc.location::extensions.geometry),loc.received_at,d.service_zone_id
  from public.drivers d
  join public.profiles p on p.id=d.user_id and p.is_active
  join lateral (
    select dl.location,dl.received_at from public.driver_locations dl
    where dl.driver_id=d.id
      and dl.received_at>=now()-make_interval(secs=>p_max_location_age_seconds)
      and dl.received_at<=now()+interval '30 seconds'
    order by dl.received_at desc,dl.id desc limit 1
  ) loc on true
  where d.approval_status='approved' and d.employment_status='active'
    and d.availability_status='available' and d.service_zone_id=v_zone_id
    and not exists (select 1 from public.delivery_assignments a
      where a.driver_id=d.id and a.status in ('offered','accepted'))
    and (not p_exclude_tried or not exists (
      select 1 from public.delivery_assignments a where a.order_id=p_order_id and a.driver_id=d.id
      and coalesce((a.dispatch_metadata->>'cycle')::integer,1)=(
        select d2.dispatch_cycle from public.delivery_dispatches d2 where d2.order_id=p_order_id)))
  order by loc.received_at desc limit p_limit;
end;
$$;

create or replace function public.dispatch_offer_driver(
  p_order_id uuid, p_driver_id uuid, p_eta_seconds integer, p_route_distance_meters integer,
  p_response_window_seconds integer default 45, p_location_max_age_seconds integer default 180
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_order public.orders%rowtype; v_driver public.drivers%rowtype;
  v_dispatch public.delivery_dispatches%rowtype; v_zone_id uuid;
  v_assignment_id uuid; v_latest_location timestamptz;
begin
  if p_eta_seconds<0 or p_eta_seconds>86400 or p_route_distance_meters<0
    or p_response_window_seconds<15 or p_response_window_seconds>180
    or p_location_max_age_seconds<30 or p_location_max_age_seconds>900 then
    raise exception 'Invalid dispatch parameters' using errcode='22023';
  end if;
  select * into v_order from public.orders where id=p_order_id for update;
  if not found or v_order.status<>'ready' then return jsonb_build_object('ok',false,'reason','order_not_ready'); end if;
  select * into v_dispatch from public.delivery_dispatches where order_id=p_order_id for update;
  if not found or v_dispatch.status<>'pending' or v_dispatch.next_attempt_at>now() then
    return jsonb_build_object('ok',false,'reason','dispatch_not_due');
  end if;
  if exists(select 1 from public.delivery_assignments where order_id=p_order_id and status in ('offered','accepted')) then
    return jsonb_build_object('ok',false,'reason','order_already_has_active_assignment');
  end if;
  select z.id into v_zone_id from public.delivery_zones z join public.restaurants r on r.id=v_order.restaurant_id
    where z.is_active and z.boundary is not null and r.location is not null
      and extensions.st_covers(z.boundary::extensions.geometry,r.location::extensions.geometry)
      and extensions.st_covers(z.boundary::extensions.geometry,v_order.delivery_location::extensions.geometry)
    order by z.name limit 1;
  if v_zone_id is null then
    update public.delivery_dispatches set last_error='no_active_delivery_zone',next_attempt_at=now()+interval '2 minutes'
      where order_id=p_order_id;
    return jsonb_build_object('ok',false,'reason','no_active_delivery_zone');
  end if;
  select * into v_driver from public.drivers where id=p_driver_id for update;
  if not found or v_driver.approval_status<>'approved' or v_driver.employment_status<>'active'
    or v_driver.availability_status<>'available' or v_driver.service_zone_id is distinct from v_zone_id
    or not exists(select 1 from public.profiles p where p.id=v_driver.user_id and p.is_active) then
    return jsonb_build_object('ok',false,'reason','driver_not_eligible');
  end if;
  select dl.received_at into v_latest_location from public.driver_locations dl
    where dl.driver_id=p_driver_id order by dl.received_at desc,dl.id desc limit 1;
  if v_latest_location is null or v_latest_location<now()-make_interval(secs=>p_location_max_age_seconds)
    or v_latest_location>now()+interval '30 seconds' then
    return jsonb_build_object('ok',false,'reason','driver_location_stale');
  end if;
  if exists(select 1 from public.delivery_assignments where driver_id=p_driver_id and status in ('offered','accepted')) then
    return jsonb_build_object('ok',false,'reason','driver_has_active_assignment');
  end if;
  if exists(select 1 from public.delivery_assignments a where a.order_id=p_order_id and a.driver_id=p_driver_id
    and coalesce((a.dispatch_metadata->>'cycle')::integer,1)=v_dispatch.dispatch_cycle) then
    return jsonb_build_object('ok',false,'reason','driver_already_tried_in_cycle');
  end if;
  insert into public.delivery_assignments(order_id,driver_id,status,response_deadline,dispatch_rank,dispatch_metadata)
  values(p_order_id,p_driver_id,'offered',now()+make_interval(secs=>p_response_window_seconds),
    v_dispatch.attempt_count+1,jsonb_build_object('source','automatic_dispatch','cycle',v_dispatch.dispatch_cycle,
      'route_eta_seconds',p_eta_seconds,'route_distance_meters',p_route_distance_meters,
      'driver_location_received_at',v_latest_location)) returning id into v_assignment_id;
  update public.delivery_dispatches set status='offered',attempt_count=attempt_count+1,
    attempted_driver_ids=array_append(attempted_driver_ids,p_driver_id),last_attempt_at=now(),last_error=null
    where order_id=p_order_id;
  return jsonb_build_object('ok',true,'assignment_id',v_assignment_id,'driver_id',p_driver_id,
    'response_deadline',now()+make_interval(secs=>p_response_window_seconds));
exception when unique_violation then
  return jsonb_build_object('ok',false,'reason','concurrent_assignment_conflict');
end;
$$;

-- Restrict all privileged RPCs to authenticated users; the functions enforce role checks.
revoke all on function public.driver_admin_review_application(uuid,text,text) from public, anon;
revoke all on function public.driver_admin_review_document(uuid,text,text) from public, anon;
revoke all on function public.driver_admin_suspend(uuid,text) from public, anon;
revoke all on function public.driver_admin_reactivate(uuid,text) from public, anon;
revoke all on function public.driver_admin_terminate(uuid,text) from public, anon;
revoke all on function public.driver_admin_request_rehire(uuid,text) from public, anon;
revoke all on function public.driver_admin_approve_rehire(uuid) from public, anon;
revoke all on function public.admin_assign_driver_to_order(uuid,uuid,text) from public, anon;
grant execute on function public.driver_admin_review_application(uuid,text,text) to authenticated;
grant execute on function public.driver_admin_review_document(uuid,text,text) to authenticated;
grant execute on function public.driver_admin_suspend(uuid,text) to authenticated;
grant execute on function public.driver_admin_reactivate(uuid,text) to authenticated;
grant execute on function public.driver_admin_terminate(uuid,text) to authenticated;
grant execute on function public.driver_admin_request_rehire(uuid,text) to authenticated;
grant execute on function public.driver_admin_approve_rehire(uuid) to authenticated;
grant execute on function public.admin_assign_driver_to_order(uuid,uuid,text) to authenticated;

comment on table public.driver_status_history is 'Append-only history for driver approval, suspension, termination, and rehire actions.';

-- Additional profile and support context needed by the driver administration view.
alter table public.profiles add column if not exists email text;
update public.profiles p set email = nullif(trim(u.email),'')
from auth.users u where u.id=p.id and p.email is distinct from nullif(trim(u.email),'');

create or replace function public.handle_new_auth_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_phone text; v_name text; v_customer_role smallint;
begin
  v_phone := nullif(trim(coalesce(new.phone,'')),'');
  v_name := nullif(trim(coalesce(new.raw_user_meta_data->>'full_name',new.raw_user_meta_data->>'name','')),'');
  insert into public.profiles as p(id,full_name,phone,email)
  values(new.id,coalesce(v_name,''),v_phone,nullif(trim(new.email),''))
  on conflict(id) do update set
    phone=coalesce(excluded.phone,p.phone),
    email=coalesce(excluded.email,p.email),
    full_name=case when p.full_name='' then excluded.full_name else p.full_name end;
  insert into public.customers(id) values(new.id) on conflict(id) do nothing;
  select id into v_customer_role from public.roles where code='customer';
  if v_customer_role is not null then
    insert into public.user_roles(user_id,role_id) values(new.id,v_customer_role)
    on conflict(user_id,role_id) do nothing;
  end if;
  return new;
end;
$$;

create or replace function public.sync_auth_user_email_to_profile()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.email is distinct from old.email then
    update public.profiles set email=nullif(trim(new.email),''),updated_at=now() where id=new.id;
  end if;
  return new;
end;
$$;
drop trigger if exists on_auth_user_email_updated on auth.users;
create trigger on_auth_user_email_updated after update of email on auth.users
for each row execute function public.sync_auth_user_email_to_profile();

alter table public.support_tickets
  add column if not exists driver_id uuid references public.drivers(id) on delete set null;
create index if not exists support_tickets_driver_idx on public.support_tickets(driver_id,created_at desc)
  where driver_id is not null;
update public.support_tickets st
set driver_id = (
  select da.driver_id from public.delivery_assignments da
  where da.order_id=st.order_id and da.status in ('accepted','completed')
  order by da.completed_at desc nulls last, da.created_at desc limit 1
)
where st.driver_id is null and st.order_id is not null
  and exists(select 1 from public.delivery_assignments da
    where da.order_id=st.order_id and da.status in ('accepted','completed'));

-- Rating records are introduced for the admin history view; customer-facing rating
-- submission and validation workflow is completed in the later support/ratings session.
create table if not exists public.driver_ratings (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.drivers(id) on delete restrict,
  order_id uuid not null references public.orders(id) on delete restrict,
  customer_id uuid not null references public.customers(id) on delete restrict,
  rating smallint not null check (rating between 1 and 5),
  comment text,
  created_at timestamptz not null default now(),
  unique(order_id,customer_id)
);
create index if not exists driver_ratings_driver_date_idx on public.driver_ratings(driver_id,created_at desc);
alter table public.driver_ratings enable row level security;
drop policy if exists driver_ratings_staff_read on public.driver_ratings;
create policy driver_ratings_staff_read on public.driver_ratings
  for select to authenticated using (public.is_company_staff());
revoke insert,update,delete on public.driver_ratings from anon,authenticated;

-- Driver identity documents are private. The object name is the driver's UUID followed by a file name.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('driver-documents','driver-documents',false,10485760,
  array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,
  allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists driver_documents_private_staff_read on storage.objects;
create policy driver_documents_private_staff_read on storage.objects
for select to authenticated using(bucket_id='driver-documents' and public.is_company_staff());

drop policy if exists driver_documents_private_owner_insert on storage.objects;
create policy driver_documents_private_owner_insert on storage.objects
for insert to authenticated with check(
  bucket_id='driver-documents'
  and exists(select 1 from public.drivers d
    where d.id::text=(storage.foldername(name))[1] and d.user_id=auth.uid())
);

-- Employment eligibility is enforced in every assignment/dispatch entry point.


create or replace function public.driver_admin_set_service_zone(
  p_driver_id uuid, p_service_zone_id uuid
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_driver public.drivers%rowtype; v_zone_name text;
begin
  if not (public.has_role('owner') or public.has_role('admin') or public.has_role('operations')) then
    raise exception 'غير مصرح بتعديل منطقة خدمة السائق' using errcode='42501';
  end if;
  select * into v_driver from public.drivers where id=p_driver_id for update;
  if not found then raise exception 'السائق غير موجود' using errcode='P0002'; end if;
  if v_driver.employment_status in ('terminated','pending_reapproval') then
    raise exception 'لا يمكن تغيير منطقة خدمة سائق مفصول أو بانتظار إعادة التوظيف' using errcode='23514';
  end if;
  if p_service_zone_id is not null then
    select name into v_zone_name from public.delivery_zones where id=p_service_zone_id and is_active;
    if not found then raise exception 'منطقة الخدمة غير موجودة أو غير مفعلة' using errcode='23514'; end if;
  end if;
  update public.drivers set service_zone_id=p_service_zone_id,updated_at=now() where id=p_driver_id;
  insert into public.audit_logs(actor_user_id,action,entity_table,entity_id,before_data,after_data)
  values(auth.uid(),'driver_service_zone_changed','drivers',p_driver_id::text,
    jsonb_build_object('service_zone_id',v_driver.service_zone_id),
    jsonb_build_object('service_zone_id',p_service_zone_id,'service_zone_name',v_zone_name));
  return jsonb_build_object('ok',true);
end;
$$;
revoke all on function public.driver_admin_set_service_zone(uuid,uuid) from public,anon;
grant execute on function public.driver_admin_set_service_zone(uuid,uuid) to authenticated;
