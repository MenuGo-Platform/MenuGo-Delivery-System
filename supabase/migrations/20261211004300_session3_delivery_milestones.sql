-- Session 3: detailed driver milestones without changing the existing orders.status constraint.
create table if not exists public.delivery_milestone_events (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.delivery_assignments(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  driver_id uuid not null references public.drivers(id) on delete cascade,
  milestone text not null check (milestone in (
    'accepted','heading_to_pickup','arrived_at_pickup','picked_up',
    'heading_to_customer','arrived_at_customer','delivered','delivery_failed'
  )),
  failure_reason text,
  created_at timestamptz not null default now(),
  constraint delivery_milestone_failure_reason check (
    (milestone = 'delivery_failed' and nullif(trim(failure_reason),'') is not null)
    or (milestone <> 'delivery_failed' and failure_reason is null)
  )
);
create index if not exists delivery_milestone_events_order_time_idx
  on public.delivery_milestone_events(order_id, created_at);
alter table public.delivery_milestone_events enable row level security;
revoke all on public.delivery_milestone_events from anon, authenticated;
grant select on public.delivery_milestone_events to authenticated;

drop policy if exists delivery_milestones_driver_read on public.delivery_milestone_events;
create policy delivery_milestones_driver_read on public.delivery_milestone_events
for select to authenticated using (
  exists (select 1 from public.drivers d where d.id = driver_id and d.user_id = auth.uid())
);
drop policy if exists delivery_milestones_customer_read on public.delivery_milestone_events;
create policy delivery_milestones_customer_read on public.delivery_milestone_events
for select to authenticated using (
  exists (select 1 from public.orders o where o.id = order_id and o.customer_id = auth.uid())
);

create or replace function public.driver_record_delivery_milestone(
  p_assignment_id uuid, p_milestone text, p_failure_reason text default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_driver public.drivers%rowtype; v_assignment public.delivery_assignments%rowtype;
begin
  if auth.uid() is null then raise exception 'يجب تسجيل الدخول' using errcode='28000'; end if;
  select * into v_driver from public.drivers where user_id=auth.uid() and approval_status='approved';
  if not found then raise exception 'حساب السائق غير معتمد' using errcode='42501'; end if;
  select * into v_assignment from public.delivery_assignments
    where id=p_assignment_id and driver_id=v_driver.id and status in ('accepted','completed') for update;
  if not found then raise exception 'لا توجد مهمة مرتبطة بحسابك' using errcode='42501'; end if;
  -- The core status RPC marks the assignment completed before the app records
  -- the final delivered milestone. Permit that final event only for a completed
  -- assignment whose order is already delivered.
  if v_assignment.status='completed' and (
    p_milestone <> 'delivered'
    or not exists (
      select 1 from public.orders o
      where o.id=v_assignment.order_id and o.status='delivered'
    )
  ) then
    raise exception 'لا يمكن تسجيل مرحلة بعد إكمال المهمة' using errcode='42501';
  end if;
  if p_milestone not in ('accepted','heading_to_pickup','arrived_at_pickup','picked_up',
      'heading_to_customer','arrived_at_customer','delivered','delivery_failed') then
    raise exception 'مرحلة غير صالحة' using errcode='22023';
  end if;
  if p_milestone='delivery_failed' and nullif(trim(p_failure_reason),'') is null then
    raise exception 'يرجى تحديد سبب تعذر التسليم' using errcode='22023';
  end if;
  if p_milestone<>'delivery_failed' and p_failure_reason is not null then
    raise exception 'سبب التعذر غير مطلوب لهذه المرحلة' using errcode='22023';
  end if;
  insert into public.delivery_milestone_events(assignment_id,order_id,driver_id,milestone,failure_reason)
  values(v_assignment.id,v_assignment.order_id,v_driver.id,p_milestone,
    case when p_milestone='delivery_failed' then trim(p_failure_reason) else null end);
  return jsonb_build_object('ok',true);
end; $$;
revoke all on function public.driver_record_delivery_milestone(uuid,text,text) from public, anon;
grant execute on function public.driver_record_delivery_milestone(uuid,text,text) to authenticated;
