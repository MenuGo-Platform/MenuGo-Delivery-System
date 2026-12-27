create table if not exists public.driver_daily_order_stats (
  driver_id uuid not null references public.drivers(id) on delete cascade,
  stat_date date not null,
  accepted_orders integer not null default 0 check (accepted_orders >= 0),
  updated_at timestamptz not null default now(),
  primary key (driver_id, stat_date)
);

create index if not exists driver_daily_order_stats_date_idx
  on public.driver_daily_order_stats (stat_date desc, driver_id);

alter table public.driver_daily_order_stats enable row level security;

drop policy if exists driver_daily_stats_read_self_or_staff on public.driver_daily_order_stats;
create policy driver_daily_stats_read_self_or_staff
on public.driver_daily_order_stats
for select to authenticated
using (
  exists (
    select 1 from public.drivers d
    where d.id = driver_daily_order_stats.driver_id
      and d.user_id = (select auth.uid())
  )
  or public.has_role('owner')
  or public.has_role('admin')
  or public.has_role('operations')
);

revoke all on public.driver_daily_order_stats from anon;
grant select on public.driver_daily_order_stats to authenticated;
grant all on public.driver_daily_order_stats to service_role;

create or replace function public.record_driver_daily_accepted_order()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_stat_date date;
begin
  if new.status = 'accepted'
     and (tg_op = 'INSERT' or old.status is distinct from 'accepted') then
    v_stat_date := (coalesce(new.responded_at, new.assigned_at, new.created_at, now()) at time zone 'UTC')::date;

    insert into public.driver_daily_order_stats (driver_id, stat_date, accepted_orders)
    values (new.driver_id, v_stat_date, 1)
    on conflict (driver_id, stat_date)
    do update set accepted_orders = public.driver_daily_order_stats.accepted_orders + 1,
                  updated_at = now();
  end if;

  return new;
end;
$$;

drop trigger if exists trg_record_driver_daily_accepted_order on public.delivery_assignments;
create trigger trg_record_driver_daily_accepted_order
after insert or update of status on public.delivery_assignments
for each row execute function public.record_driver_daily_accepted_order();

create or replace function public.cleanup_driver_daily_order_stats()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted integer;
begin
  delete from public.driver_daily_order_stats
  where stat_date < (now() at time zone 'UTC')::date - 90;
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.cleanup_driver_daily_order_stats() from public, anon, authenticated;
grant execute on function public.cleanup_driver_daily_order_stats() to service_role;
