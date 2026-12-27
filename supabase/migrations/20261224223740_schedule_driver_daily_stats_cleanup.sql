create extension if not exists pg_cron with schema pg_catalog;

grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'driver-daily-stats-cleanup') then
    perform cron.unschedule('driver-daily-stats-cleanup');
  end if;
end
$$;

select cron.schedule(
  'driver-daily-stats-cleanup',
  '15 3 * * *',
  $job$select public.cleanup_driver_daily_order_stats();$job$
);
