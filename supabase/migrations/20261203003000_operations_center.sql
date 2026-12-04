-- Session 29: unified live operations center, operational interventions and assignment audit.
-- All operational monetary values remain in whole Syrian pounds (SYP); this migration
-- does not create, edit or delete financial records.

create table if not exists public.delivery_operations_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders(id) on delete restrict,
  assignment_id uuid references public.delivery_assignments(id) on delete set null,
  driver_id uuid references public.drivers(id) on delete set null,
  event_type text not null check (event_type in (
    'manual_assignment',
    'driver_reassignment',
    'automatic_offer',
    'assignment_status_changed',
    'delay_intervention',
    'operational_issue',
    'staff_note',
    'unassigned_follow_up'
  )),
  actor_user_id uuid references public.profiles(id) on delete set null,
  reason text not null check (length(trim(reason)) between 3 and 1200),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default now()
);

create index if not exists delivery_operations_events_order_idx
  on public.delivery_operations_events(order_id, created_at desc, id desc);
create index if not exists delivery_operations_events_created_idx
  on public.delivery_operations_events(created_at desc);

alter table public.delivery_operations_events enable row level security;
drop policy if exists delivery_operations_events_staff_read on public.delivery_operations_events;
create policy delivery_operations_events_staff_read
  on public.delivery_operations_events for select to authenticated
  using (public.is_company_staff());
revoke insert, update, delete on public.delivery_operations_events from public, anon, authenticated;
grant select on public.delivery_operations_events to authenticated;

comment on table public.delivery_operations_events is
  'Append-only operations-center intervention and assignment event history. Rows are written only by audited SECURITY DEFINER functions/triggers.';

-- Keep an immutable operations timeline for manual and automatic assignment events,
-- as well as driver responses and cancellations. Existing delivery_assignments remain
-- the source of truth for assignment state; this table is the staff-readable audit trail.
create or replace function public.capture_delivery_assignment_operations_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_source text;
  v_reason text;
  v_event_type text;
  v_actor uuid;
begin
  if tg_op = 'INSERT' then
    v_source := coalesce(new.dispatch_metadata->>'source', 'unknown');
    v_actor := auth.uid();
    if new.dispatch_metadata ? 'actor_user_id' then
      begin
        v_actor := (new.dispatch_metadata->>'actor_user_id')::uuid;
      exception when others then
        v_actor := auth.uid();
      end;
    end if;

    if v_source = 'manual_admin_assignment' then
      v_event_type := case
        when nullif(new.dispatch_metadata->>'previous_driver_id', '') is null then 'manual_assignment'
        else 'driver_reassignment'
      end;
      v_reason := coalesce(nullif(trim(new.dispatch_metadata->>'reason'), ''), 'إسناد يدوي من مركز الإدارة');
      insert into public.delivery_operations_events(
        order_id, assignment_id, driver_id, event_type, actor_user_id, reason, details
      ) values (
        new.order_id, new.id, new.driver_id, v_event_type, v_actor, left(v_reason, 1200),
        jsonb_build_object(
          'source', v_source,
          'previous_driver_id', new.dispatch_metadata->>'previous_driver_id',
          'assignment_status', new.status
        )
      );
    elsif v_source = 'automatic_dispatch' then
      insert into public.delivery_operations_events(
        order_id, assignment_id, driver_id, event_type, actor_user_id, reason, details
      ) values (
        new.order_id, new.id, new.driver_id, 'automatic_offer', v_actor,
        'تم إنشاء عرض إسناد تلقائي للسائق',
        jsonb_build_object(
          'source', v_source,
          'dispatch_cycle', new.dispatch_metadata->>'cycle',
          'route_eta_seconds', new.dispatch_metadata->>'route_eta_seconds',
          'route_distance_meters', new.dispatch_metadata->>'route_distance_meters',
          'assignment_status', new.status
        )
      );
    end if;
    return new;
  end if;

  if new.status is distinct from old.status then
    insert into public.delivery_operations_events(
      order_id, assignment_id, driver_id, event_type, actor_user_id, reason, details
    ) values (
      new.order_id, new.id, new.driver_id, 'assignment_status_changed', auth.uid(),
      'تغيرت حالة الإسناد من ' || old.status || ' إلى ' || new.status,
      jsonb_build_object('old_status', old.status, 'new_status', new.status,
        'source', coalesce(new.dispatch_metadata->>'source', 'unknown'))
    );
  end if;
  return new;
end;
$$;
revoke all on function public.capture_delivery_assignment_operations_event() from public, anon, authenticated;
drop trigger if exists delivery_assignment_operations_event on public.delivery_assignments;
create trigger delivery_assignment_operations_event
  after insert or update of status on public.delivery_assignments
  for each row execute function public.capture_delivery_assignment_operations_event();

-- Record staff intervention without changing the order's customer/restaurant workflow state.
create or replace function public.admin_record_order_intervention(
  p_order_id uuid,
  p_event_type text,
  p_reason text,
  p_details jsonb default '{}'::jsonb
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_event_id bigint;
  v_reason text := trim(coalesce(p_reason, ''));
  v_details jsonb := coalesce(p_details, '{}'::jsonb);
begin
  if not (public.has_role('owner') or public.has_role('admin') or public.has_role('operations')) then
    raise exception 'غير مصرح بتسجيل تدخلات مركز العمليات' using errcode = '42501';
  end if;
  if p_event_type is null or p_event_type not in ('delay_intervention','operational_issue','staff_note','unassigned_follow_up') then
    raise exception 'نوع التدخل غير صالح' using errcode = '22023';
  end if;
  if length(v_reason) < 3 or length(v_reason) > 1200 then
    raise exception 'سبب التدخل إلزامي ويجب ألا يتجاوز 1200 حرف' using errcode = '22023';
  end if;
  if jsonb_typeof(v_details) <> 'object' or octet_length(v_details::text) > 8000 then
    raise exception 'تفاصيل التدخل غير صالحة أو كبيرة جداً' using errcode = '22023';
  end if;

  select * into v_order from public.orders where id = p_order_id for share;
  if not found then raise exception 'الطلب غير موجود' using errcode = 'P0002'; end if;

  insert into public.delivery_operations_events(
    order_id, event_type, actor_user_id, reason, details
  ) values (
    p_order_id, p_event_type, auth.uid(), v_reason,
    v_details || jsonb_build_object('order_number', v_order.order_number, 'order_status_at_intervention', v_order.status)
  ) returning id into v_event_id;

  insert into public.audit_logs(actor_user_id, action, entity_table, entity_id, after_data)
  values (
    auth.uid(), 'operations_' || p_event_type, 'orders', p_order_id::text,
    jsonb_build_object('event_id', v_event_id, 'reason', v_reason, 'details', v_details)
  );

  return jsonb_build_object('ok', true, 'event_id', v_event_id);
end;
$$;
revoke all on function public.admin_record_order_intervention(uuid, text, text, jsonb) from public, anon;
grant execute on function public.admin_record_order_intervention(uuid, text, text, jsonb) to authenticated;

-- A single read-only snapshot powers the operations center. Contact fields and live
-- driver coordinates are returned only to owner/admin/operations, never to accountants,
-- restaurant members, drivers or customers through this endpoint.
create or replace function public.admin_get_operations_center(p_limit integer default 200)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_orders jsonb;
  v_drivers jsonb;
  v_summary jsonb;
begin
  if not (public.has_role('owner') or public.has_role('admin') or public.has_role('operations')) then
    raise exception 'غير مصرح بعرض مركز العمليات' using errcode = '42501';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 300 then
    raise exception 'حد الطلبات يجب أن يكون بين 1 و300' using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(q.payload order by q.sort_at desc, q.order_number desc), '[]'::jsonb)
    into v_orders
  from (
    select o.created_at as sort_at, o.order_number,
      jsonb_build_object(
        'order_id', o.id,
        'order_number', o.order_number,
        'status', o.status,
        'order_channel', coalesce(o.order_channel, 'platform'),
        'fulfillment_type', coalesce(o.fulfillment_type, 'delivery'),
        'created_at', o.created_at,
        'placed_at', o.placed_at,
        'confirmed_at', o.confirmed_at,
        'ready_at', o.ready_at,
        'updated_at', o.updated_at,
        'whatsapp_status', o.whatsapp_status,
        'customer_name', coalesce(cp.full_name, 'عميل'),
        'customer_phone', cp.phone,
        'restaurant_name', r.name,
        'restaurant_phone', r.phone,
        'driver_id', a.driver_id,
        'driver_name', dp.full_name,
        'driver_phone', dp.phone,
        'assignment_id', a.id,
        'assignment_status', a.status,
        'assignment_created_at', a.created_at,
        'driver_latitude', live.latitude,
        'driver_longitude', live.longitude,
        'driver_location_received_at', live.received_at,
        'driver_location_fresh', coalesce(live.received_at >= now() - interval '90 seconds'
          and live.received_at <= now() + interval '30 seconds', false),
        'delivery_address', o.delivery_address_snapshot,
        'pickup_address', coalesce(o.pickup_address_snapshot, case when r.id is not null then jsonb_build_object('label', 'المطعم', 'address_line', r.address_line, 'city', r.city) else null end),
        'pickup_contact_name', dd.pickup_contact_name,
        'pickup_contact_phone', dd.pickup_contact_phone,
        'dropoff_contact_name', dd.dropoff_contact_name,
        'dropoff_contact_phone', dd.dropoff_contact_phone,
        'general_order_notes', o.general_order_notes,
        'restaurant_notes', o.restaurant_notes,
        'driver_notes', o.driver_notes,
        'direct_item_description', dd.item_description,
        'phone_request_description', ph.request_description,
        'phone_workflow_status', ph.workflow_status,
        'phone_approval_status', ph.approval_status,
        'dispatch_status', qd.status,
        'dispatch_last_error', qd.last_error,
        'dispatch_attempt_count', qd.attempt_count,
        'is_unassigned', (
          coalesce(o.fulfillment_type, 'delivery') = 'delivery'
          and o.status in ('ready','assigned','picked_up','on_the_way')
          and a.id is null
        ),
        'is_delayed_preparation', (
          o.status in ('placed','confirmed','preparing')
          and coalesce(o.confirmed_at, o.placed_at) + make_interval(mins => coalesce(r.estimated_prep_minutes, 20) + 10) < now()
        ),
        'is_waiting_assignment', (
          coalesce(o.fulfillment_type, 'delivery') = 'delivery'
          and o.status = 'ready' and a.id is null
          and coalesce(o.ready_at, o.updated_at) < now() - interval '5 minutes'
        ),
        'is_location_stale', (
          o.status in ('assigned','picked_up','on_the_way') and a.status = 'accepted'
          and (live.received_at is null or live.received_at < now() - interval '90 seconds')
        ),
        'attention_reason', case
          when o.status in ('placed','confirmed','preparing')
            and coalesce(o.confirmed_at, o.placed_at) + make_interval(mins => coalesce(r.estimated_prep_minutes, 20) + 10) < now()
            then 'تجاوز زمن التحضير المتوقع مع مهلة 10 دقائق'
          when coalesce(o.fulfillment_type, 'delivery') = 'delivery' and o.status = 'ready'
            and a.id is null and coalesce(o.ready_at, o.updated_at) < now() - interval '5 minutes'
            then 'الطلب جاهز ولم يُسند إلى سائق منذ أكثر من 5 دقائق'
          when coalesce(o.fulfillment_type, 'delivery') = 'delivery'
            and qd.last_error is not null and qd.status in ('pending','exhausted')
            then 'يوجد تعثر في محاولة الإسناد التلقائي: ' || qd.last_error
          when o.status in ('assigned','picked_up','on_the_way') and a.status = 'accepted'
            and (live.received_at is null or live.received_at < now() - interval '90 seconds')
            then 'تحديث موقع السائق غير مستلم منذ أكثر من 90 ثانية'
          when coalesce(o.fulfillment_type, 'delivery') = 'delivery' and o.status in ('assigned','picked_up','on_the_way') and a.id is null
            then 'حالة الطلب تشير إلى إسناد أو توصيل دون مهمة سائق نشطة'
          else null
        end,
        'history', coalesce((
          select jsonb_agg(recent.payload order by recent.occurred_at, recent.sort_id)
          from (
            select h.occurred_at, h.sort_id, h.payload
            from (
            select a2.created_at as occurred_at, a2.id::text as sort_id,
              jsonb_build_object(
                'kind', 'assignment', 'event_type', 'assignment_created',
                'assignment_id', a2.id, 'driver_name', ap.full_name,
                'assignment_status', a2.status, 'source', a2.dispatch_metadata->>'source',
                'reason', a2.dispatch_metadata->>'reason', 'created_at', a2.created_at,
                'actor_name', actor.full_name
              ) as payload
            from public.delivery_assignments a2
            join public.drivers ad on ad.id = a2.driver_id
            left join public.profiles ap on ap.id = ad.user_id
            left join public.profiles actor on actor.id = case
              when coalesce(a2.dispatch_metadata->>'actor_user_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                then (a2.dispatch_metadata->>'actor_user_id')::uuid
              else null end
            where a2.order_id = o.id
            union all
            select e.created_at, e.id::text,
              jsonb_build_object(
                'kind', 'operation', 'event_type', e.event_type,
                'reason', e.reason, 'details', e.details,
                'created_at', e.created_at,
                'actor_name', ep.full_name,
                'driver_name', edp.full_name
              )
            from public.delivery_operations_events e
            left join public.profiles ep on ep.id = e.actor_user_id
            left join public.drivers ed on ed.id = e.driver_id
            left join public.profiles edp on edp.id = ed.user_id
            where e.order_id = o.id
            ) h
            order by h.occurred_at desc, h.sort_id desc
            limit 30
          ) recent
        ), '[]'::jsonb)
      ) as payload
    from public.orders o
    left join public.profiles cp on cp.id = o.customer_id
    left join public.restaurants r on r.id = o.restaurant_id
    left join public.phone_order_details ph on ph.order_id = o.id
    left join public.direct_delivery_details dd on dd.order_id = o.id
    left join public.delivery_dispatches qd on qd.order_id = o.id
    left join lateral (
      select da.id, da.driver_id, da.status, da.created_at
      from public.delivery_assignments da
      where da.order_id = o.id and da.status in ('offered','accepted')
      order by da.created_at desc, da.id desc limit 1
    ) a on true
    left join public.drivers d on d.id = a.driver_id
    left join public.profiles dp on dp.id = d.user_id
    left join lateral (
      select extensions.st_y(dl.location::extensions.geometry) as latitude,
             extensions.st_x(dl.location::extensions.geometry) as longitude,
             dl.received_at
      from public.driver_live_locations dl
      where dl.assignment_id = a.id
      order by dl.received_at desc limit 1
    ) live on true
    where o.status in ('placed','confirmed','preparing','ready','assigned','picked_up','on_the_way')
    order by o.created_at desc, o.order_number desc
    limit p_limit
  ) q;

  select coalesce(jsonb_agg(jsonb_build_object(
    'driver_id', d.id,
    'driver_name', p.full_name,
    'driver_phone', p.phone,
    'availability_status', case when active_a.status = 'offered' then 'offered' when active_a.status = 'accepted' then 'busy' else d.availability_status end,
    'employment_status', d.employment_status,
    'location_latitude', loc.latitude,
    'location_longitude', loc.longitude,
    'location_received_at', loc.received_at,
    'location_fresh', coalesce(loc.received_at >= now() - interval '90 seconds'
      and loc.received_at <= now() + interval '30 seconds', false),
    'location_source', loc.location_source,
    'active_assignment_status', active_a.status,
    'active_order_number', active_o.order_number
  ) order by case d.availability_status when 'available' then 0 when 'busy' then 1 when 'paused' then 2 else 3 end, p.full_name), '[]'::jsonb)
    into v_drivers
  from public.drivers d
  join public.profiles p on p.id = d.user_id and p.is_active
  left join lateral (
    select a.status, a.order_id
    from public.delivery_assignments a
    where a.driver_id = d.id and a.status in ('offered','accepted')
    order by a.created_at desc, a.id desc limit 1
  ) active_a on true
  left join public.orders active_o on active_o.id = active_a.order_id
  left join lateral (
    select point.latitude, point.longitude, point.received_at, point.location_source
    from (
      select extensions.st_y(dl.location::extensions.geometry) as latitude,
             extensions.st_x(dl.location::extensions.geometry) as longitude,
             dl.received_at, 'dispatch_heartbeat'::text as location_source
      from public.driver_locations dl where dl.driver_id = d.id
      union all
      select extensions.st_y(ll.location::extensions.geometry),
             extensions.st_x(ll.location::extensions.geometry),
             ll.received_at, 'active_delivery'::text
      from public.driver_live_locations ll where ll.driver_id = d.id
    ) point
    order by point.received_at desc limit 1
  ) loc on true
  where d.approval_status = 'approved'
    and d.employment_status = 'active'
    and d.availability_status in ('available','busy','paused','offline');

  select jsonb_build_object(
    'active_orders', (
      select count(*)::bigint from public.orders o
      where o.status in ('placed','confirmed','preparing','ready','assigned','picked_up','on_the_way')
    ),
    'attention_orders', (
      select count(*)::bigint
      from public.orders o
      left join public.restaurants r on r.id = o.restaurant_id
      left join public.delivery_dispatches qd on qd.order_id = o.id
      left join lateral (
        select a.id, a.status
        from public.delivery_assignments a
        where a.order_id = o.id and a.status in ('offered','accepted')
        order by a.created_at desc, a.id desc limit 1
      ) a on true
      left join lateral (
        select dl.received_at
        from public.driver_live_locations dl
        where dl.assignment_id = a.id
        order by dl.received_at desc limit 1
      ) live on true
      where o.status in ('placed','confirmed','preparing','ready','assigned','picked_up','on_the_way')
        and (
          (o.status in ('placed','confirmed','preparing')
            and coalesce(o.confirmed_at, o.placed_at) + make_interval(mins => coalesce(r.estimated_prep_minutes, 20) + 10) < now())
          or (coalesce(o.fulfillment_type, 'delivery') = 'delivery' and o.status = 'ready'
            and a.id is null and coalesce(o.ready_at, o.updated_at) < now() - interval '5 minutes')
          or (coalesce(o.fulfillment_type, 'delivery') = 'delivery'
            and qd.last_error is not null and qd.status in ('pending','exhausted'))
          or (o.status in ('assigned','picked_up','on_the_way') and a.status = 'accepted'
            and (live.received_at is null or live.received_at < now() - interval '90 seconds'))
          or (coalesce(o.fulfillment_type, 'delivery') = 'delivery' and o.status in ('assigned','picked_up','on_the_way') and a.id is null)
        )
    ),
    'unassigned_delivery_orders', (
      select count(*)::bigint
      from public.orders o
      where coalesce(o.fulfillment_type, 'delivery') = 'delivery'
        and o.status in ('ready','assigned','picked_up','on_the_way')
        and not exists (select 1 from public.delivery_assignments a
          where a.order_id = o.id and a.status in ('offered','accepted'))
    ),
    'available_drivers', (
      select count(*)::bigint from public.drivers d
      join public.profiles p on p.id = d.user_id and p.is_active
      where d.approval_status = 'approved' and d.employment_status = 'active'
        and d.availability_status = 'available'
        and not exists (select 1 from public.delivery_assignments a
          where a.driver_id = d.id and a.status in ('offered','accepted'))
    ),
    'busy_drivers', (
      select count(*)::bigint from public.drivers d
      join public.profiles p on p.id = d.user_id and p.is_active
      where d.approval_status = 'approved' and d.employment_status = 'active'
        and (d.availability_status = 'busy' or exists (select 1 from public.delivery_assignments a
          where a.driver_id = d.id and a.status = 'accepted'))
    ),
    'offered_drivers', (
      select count(*)::bigint from public.drivers d
      join public.profiles p on p.id = d.user_id and p.is_active
      where d.approval_status = 'approved' and d.employment_status = 'active'
        and exists (select 1 from public.delivery_assignments a
          where a.driver_id = d.id and a.status = 'offered')
    )
  ) into v_summary;

  return jsonb_build_object(
    'generated_at', now(),
    'summary', v_summary,
    'orders', v_orders,
    'drivers', v_drivers
  );
end;
$$;
revoke all on function public.admin_get_operations_center(integer) from public, anon;
grant execute on function public.admin_get_operations_center(integer) to authenticated;

-- Manual assignment / reassignment is retained for existing screens, but tightened:
-- one driver cannot receive a second task while either an offer or accepted task is active.
create or replace function public.admin_assign_driver_to_order(
  p_order_id uuid,
  p_driver_id uuid,
  p_reason text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_driver public.drivers%rowtype;
  v_previous uuid;
  v_assignment uuid;
  v_reason text := trim(coalesce(p_reason, ''));
begin
  if not (public.has_role('owner') or public.has_role('admin') or public.has_role('operations')) then
    raise exception 'غير مصرح بتعيين السائقين' using errcode = '42501';
  end if;
  if length(v_reason) < 3 or length(v_reason) > 1200 then
    raise exception 'سبب التعيين أو إعادة الإسناد إلزامي ويجب ألا يتجاوز 1200 حرف' using errcode = '22023';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'الطلب غير موجود' using errcode = 'P0002'; end if;
  if v_order.fulfillment_type <> 'delivery' or v_order.status not in ('ready','assigned') then
    raise exception 'يمكن إسناد السائق فقط لطلب توصيل جاهز أو مسند' using errcode = '23514';
  end if;

  select a.driver_id into v_previous
  from public.delivery_assignments a
  where a.order_id = p_order_id and a.status in ('offered','accepted')
  order by a.created_at desc, a.id desc limit 1
  for update;
  if v_previous = p_driver_id then
    raise exception 'السائق نفسه مسند إلى الطلب حالياً' using errcode = '23514';
  end if;

  -- Lock the old and new driver rows in a stable order to avoid double assignment
  -- and reduce deadlock risk when two dispatchers transfer tasks simultaneously.
  perform d.id
  from public.drivers d
  where d.id = p_driver_id or (v_previous is not null and d.id = v_previous)
  order by d.id
  for update;

  select * into v_driver from public.drivers where id = p_driver_id;
  if not found
    or v_driver.approval_status <> 'approved'
    or v_driver.employment_status <> 'active'
    or v_driver.availability_status <> 'available'
    or not exists (select 1 from public.profiles p where p.id = v_driver.user_id and p.is_active) then
    raise exception 'السائق غير معتمد أو غير نشط أو غير متاح أو موقوف' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.delivery_assignments a
    where a.driver_id = p_driver_id and a.order_id <> p_order_id and a.status in ('offered','accepted')
  ) then
    raise exception 'السائق لديه عرض أو مهمة نشطة أخرى' using errcode = '23514';
  end if;

  update public.delivery_assignments
  set status = 'cancelled', responded_at = now()
  where order_id = p_order_id and status in ('offered','accepted');

  insert into public.delivery_assignments(
    order_id, driver_id, status, responded_at, assigned_at, dispatch_metadata
  ) values (
    p_order_id, p_driver_id, 'accepted', now(), now(),
    jsonb_build_object(
      'source', 'manual_admin_assignment',
      'reason', v_reason,
      'previous_driver_id', v_previous,
      'actor_user_id', auth.uid()
    )
  ) returning id into v_assignment;

  if v_previous is not null then
    update public.drivers d
    set availability_status = 'available', updated_at = now()
    where d.id = v_previous
      and d.employment_status = 'active'
      and d.approval_status = 'approved'
      and d.availability_status = 'busy'
      and exists (select 1 from public.profiles p where p.id = d.user_id and p.is_active)
      and not exists (
        select 1 from public.delivery_assignments a
        where a.driver_id = d.id and a.status in ('offered','accepted')
      );
  end if;

  update public.orders set status = 'assigned', updated_at = now() where id = p_order_id;
  update public.drivers set availability_status = 'busy', updated_at = now() where id = p_driver_id;
  update public.delivery_dispatches
  set status = 'assigned', assigned_driver_id = p_driver_id, last_error = null, updated_at = now()
  where order_id = p_order_id;

  -- The orders status trigger records ready -> assigned automatically. A reassignment
  -- keeps the order status unchanged, so add one explicit status-history note in that case.
  if v_order.status = 'assigned' then
    insert into public.order_status_history(order_id, old_status, new_status, changed_by, note)
    values (p_order_id, 'assigned', 'assigned', auth.uid(), 'إعادة إسناد يدوية: ' || v_reason);
  end if;

  insert into public.audit_logs(actor_user_id, action, entity_table, entity_id, before_data, after_data)
  values (
    auth.uid(), case when v_previous is null then 'driver_manually_assigned' else 'driver_reassigned' end,
    'delivery_assignments', v_assignment::text,
    jsonb_build_object('previous_driver_id', v_previous, 'order_id', p_order_id),
    jsonb_build_object('new_driver_id', p_driver_id, 'reason', v_reason)
  );

  return jsonb_build_object('ok', true, 'assignment_id', v_assignment, 'previous_driver_id', v_previous);
end;
$$;
revoke all on function public.admin_assign_driver_to_order(uuid, uuid, text) from public, anon;
grant execute on function public.admin_assign_driver_to_order(uuid, uuid, text) to authenticated;

-- Enable Realtime for the tables the operations screen listens to. Polling remains
-- available in the client if the publication is not present in a local/test database.
do $$
declare
  v_table text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach v_table in array array[
      'orders',
      'delivery_assignments',
      'delivery_dispatches',
      'delivery_operations_events',
      'driver_locations',
      'driver_live_locations'
    ] loop
      if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = v_table
      ) then
        execute format('alter publication supabase_realtime add table public.%I', v_table);
      end if;
    end loop;
  end if;
end;
$$;

comment on function public.admin_get_operations_center(integer) is
  'Session 29 operations snapshot for owner/admin/operations: active orders across channels, current driver assignment, current driver coordinates, available driver locations, attention flags and order history. Only coordinates fresher than 90 seconds are considered live by clients.';
comment on function public.admin_record_order_intervention(uuid, text, text, jsonb) is
  'Session 29 append-only staff intervention log. Requires owner/admin/operations and a reason; does not modify order status.';
comment on function public.admin_assign_driver_to_order(uuid, uuid, text) is
  'Session 29 safe manual assignment/reassignment. Requires eligible active driver with no other offered or accepted task and a mandatory staff reason.';
