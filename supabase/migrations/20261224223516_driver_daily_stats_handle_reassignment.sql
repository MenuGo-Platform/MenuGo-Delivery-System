create or replace function public.record_driver_daily_accepted_order()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old_date date;
  v_new_date date;
begin
  if tg_op = 'UPDATE'
     and old.status = 'accepted'
     and new.status = 'accepted'
     and old.driver_id is distinct from new.driver_id then
    v_old_date := (coalesce(old.responded_at, old.assigned_at, old.created_at, now()) at time zone 'UTC')::date;
    update public.driver_daily_order_stats
       set accepted_orders = greatest(accepted_orders - 1, 0),
           updated_at = now()
     where driver_id = old.driver_id and stat_date = v_old_date;

    v_new_date := (coalesce(new.responded_at, new.assigned_at, new.created_at, now()) at time zone 'UTC')::date;
    insert into public.driver_daily_order_stats (driver_id, stat_date, accepted_orders)
    values (new.driver_id, v_new_date, 1)
    on conflict (driver_id, stat_date)
    do update set accepted_orders = public.driver_daily_order_stats.accepted_orders + 1,
                  updated_at = now();

  elsif new.status = 'accepted'
        and (tg_op = 'INSERT' or old.status is distinct from 'accepted') then
    v_new_date := (coalesce(new.responded_at, new.assigned_at, new.created_at, now()) at time zone 'UTC')::date;
    insert into public.driver_daily_order_stats (driver_id, stat_date, accepted_orders)
    values (new.driver_id, v_new_date, 1)
    on conflict (driver_id, stat_date)
    do update set accepted_orders = public.driver_daily_order_stats.accepted_orders + 1,
                  updated_at = now();
  end if;

  return new;
end;
$$;

drop trigger if exists trg_record_driver_daily_accepted_order on public.delivery_assignments;
create trigger trg_record_driver_daily_accepted_order
after insert or update of status, driver_id on public.delivery_assignments
for each row execute function public.record_driver_daily_accepted_order();
