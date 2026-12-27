-- Restrict direct API execution of SECURITY DEFINER trigger/event-trigger functions.
-- Existing triggers continue to invoke these functions as their owner.
alter function public.record_driver_daily_accepted_order() set search_path = '';

do $$
declare
  v_function regprocedure;
begin
  for v_function in
    select p.oid::regprocedure
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prorettype in ('trigger'::regtype, 'event_trigger'::regtype)
      and p.prosecdef
  loop
    execute format(
      'revoke execute on function %s from public, anon, authenticated, service_role',
      v_function
    );
  end loop;
end
$$;
