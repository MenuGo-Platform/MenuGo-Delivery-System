-- Restrict direct API execution of SECURITY DEFINER trigger/event-trigger functions.
-- The daily accepted-order function exists in the connected project but is absent
-- from the repository's historical migration chain, so harden it conditionally.
do $$
declare
  v_daily_function regprocedure := to_regprocedure('public.record_driver_daily_accepted_order()');
  v_function regprocedure;
begin
  if v_daily_function is not null then
    execute format('alter function %s set search_path = %L', v_daily_function, '');
  end if;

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
