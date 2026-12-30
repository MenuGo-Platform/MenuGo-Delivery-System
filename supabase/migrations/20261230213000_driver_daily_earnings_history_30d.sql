-- Driver daily order detail snapshots: keep only a rolling 30-day history.
-- Original orders and delivery assignments are deliberately NOT deleted.
create table if not exists public.driver_daily_order_details (
  assignment_id uuid primary key references public.delivery_assignments(id) on delete cascade,
  driver_id uuid not null references public.drivers(id) on delete cascade,
  order_id uuid not null,
  order_number bigint not null,
  accepted_at timestamptz not null,
  stat_date date not null,
  driver_fee_syp bigint not null default 0 check (driver_fee_syp >= 0),
  created_at timestamptz not null default now()
);

create index if not exists driver_daily_order_details_driver_date_idx
  on public.driver_daily_order_details (driver_id, stat_date desc, accepted_at desc);

alter table public.driver_daily_order_details enable row level security;

drop policy if exists driver_daily_order_details_read_self on public.driver_daily_order_details;
create policy driver_daily_order_details_read_self
on public.driver_daily_order_details
for select to authenticated
using (
  exists (
    select 1 from public.drivers d
    where d.id = driver_daily_order_details.driver_id
      and d.user_id = (select auth.uid())
  )
);

revoke all on public.driver_daily_order_details from anon, authenticated;
grant select on public.driver_daily_order_details to authenticated;
grant all on public.driver_daily_order_details to service_role;

create or replace function public.capture_driver_daily_order_detail()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_accepted_at timestamptz;
begin
  if new.status = 'accepted'
     and (tg_op = 'INSERT' or (tg_op = 'UPDATE' and old.status is distinct from 'accepted')) then
    v_accepted_at := coalesce(new.responded_at, new.assigned_at, new.created_at, now());

    insert into public.driver_daily_order_details (
      assignment_id, driver_id, order_id, order_number, accepted_at, stat_date, driver_fee_syp
    )
    select
      new.id,
      new.driver_id,
      o.id,
      o.order_number,
      v_accepted_at,
      (v_accepted_at at time zone 'Asia/Damascus')::date,
      greatest(coalesce(o.driver_payout_minor, 0), 0)
    from public.orders o
    where o.id = new.order_id
    on conflict (assignment_id) do nothing;
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_capture_driver_daily_order_detail on public.delivery_assignments;
create trigger trg_capture_driver_daily_order_detail
after insert or update of status on public.delivery_assignments
for each row execute function public.capture_driver_daily_order_detail();

-- Backfill any accepted assignments from the current rolling 30-day window.
insert into public.driver_daily_order_details (
  assignment_id, driver_id, order_id, order_number, accepted_at, stat_date, driver_fee_syp
)
select a.id, a.driver_id, o.id, o.order_number,
  coalesce(a.responded_at, a.assigned_at, a.created_at),
  (coalesce(a.responded_at, a.assigned_at, a.created_at) at time zone 'Asia/Damascus')::date,
  greatest(coalesce(o.driver_payout_minor, 0), 0)
from public.delivery_assignments a
join public.orders o on o.id = a.order_id
where a.status = 'accepted'
  and coalesce(a.responded_at, a.assigned_at, a.created_at) >= now() - interval '30 days'
on conflict (assignment_id) do nothing;

create or replace function public.get_my_driver_daily_earnings_history()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $function$
declare
  v_driver_id uuid;
  v_today date := (now() at time zone 'Asia/Damascus')::date;
  v_history jsonb := '[]'::jsonb;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select d.id into v_driver_id
  from public.drivers d
  where d.user_id = auth.uid()
  limit 1;

  if v_driver_id is null then
    raise exception 'Driver profile not found' using errcode = 'P0002';
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'date', days.stat_date::date,
      'accepted_orders', coalesce(day_rows.accepted_orders, 0),
      'orders', coalesce(day_rows.orders, '[]'::jsonb)
    ) order by days.stat_date desc
  ), '[]'::jsonb)
  into v_history
  from generate_series((v_today - 29)::timestamp, v_today::timestamp, interval '1 day') as days(stat_date)
  left join lateral (
    select
      count(*)::integer as accepted_orders,
      jsonb_agg(jsonb_build_object(
        'assignment_id', detail.assignment_id,
        'order_number', detail.order_number,
        'accepted_at', detail.accepted_at,
        'driver_fee_syp', detail.driver_fee_syp
      ) order by detail.accepted_at desc) as orders
    from public.driver_daily_order_details detail
    where detail.driver_id = v_driver_id
      and detail.stat_date = days.stat_date::date
  ) day_rows on true;

  return jsonb_build_object('driver_id', v_driver_id, 'daily_history', v_history);
end;
$function$;

revoke all on function public.get_my_driver_daily_earnings_history() from public, anon;
grant execute on function public.get_my_driver_daily_earnings_history() to authenticated;

-- The existing daily cleanup job is retained; its function now also removes
-- detail snapshots and enforces a rolling 30-day retention window.
create or replace function public.cleanup_driver_daily_order_stats()
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_deleted_details integer := 0;
  v_deleted_stats integer := 0;
begin
  delete from public.driver_daily_order_details
  where stat_date < (now() at time zone 'Asia/Damascus')::date - 29;
  get diagnostics v_deleted_details = row_count;

  delete from public.driver_daily_order_stats
  where stat_date < (now() at time zone 'UTC')::date - 29;
  get diagnostics v_deleted_stats = row_count;

  return v_deleted_details + v_deleted_stats;
end;
$function$;

revoke all on function public.cleanup_driver_daily_order_stats() from public, anon, authenticated;
grant execute on function public.cleanup_driver_daily_order_stats() to service_role;
