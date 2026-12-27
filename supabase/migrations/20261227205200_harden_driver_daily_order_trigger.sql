-- The existing trigger remains the only caller of this function.
-- Empty search_path prevents object shadowing in SECURITY DEFINER execution.
alter function public.record_driver_daily_accepted_order() set search_path = '';
revoke all on function public.record_driver_daily_accepted_order() from public, anon, authenticated, service_role;
