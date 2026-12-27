do $$
declare
  v_job_id bigint;
begin
  for v_job_id in
    select jobid from cron.job where jobname = 'driver-whatsapp-otp-session-cleanup'
  loop
    perform cron.unschedule(v_job_id);
  end loop;

  perform cron.schedule(
    'driver-whatsapp-otp-session-cleanup',
    '30 3 * * *',
    $cleanup$delete from public.driver_whatsapp_otp_sessions
      where expires_at < now() - interval '24 hours';$cleanup$
  );
end
$$;
