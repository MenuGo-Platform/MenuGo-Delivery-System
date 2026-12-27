create or replace function public.get_my_driver_order_statistics(
  p_from date default ((now() at time zone 'UTC')::date - 89),
  p_to date default (now() at time zone 'UTC')::date
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_driver_id uuid;
  v_today integer := 0;
  v_month integer := 0;
  v_daily jsonb := '[]'::jsonb;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select d.id into v_driver_id
  from public.drivers d
  where d.user_id = auth.uid()
  limit 1;

  if v_driver_id is null then
    raise exception 'Driver profile not found';
  end if;

  select coalesce(s.accepted_orders, 0) into v_today
  from public.driver_daily_order_stats s
  where s.driver_id = v_driver_id
    and s.stat_date = (now() at time zone 'UTC')::date;

  select coalesce(sum(s.accepted_orders), 0)::integer into v_month
  from public.driver_daily_order_stats s
  where s.driver_id = v_driver_id
    and s.stat_date >= date_trunc('month', now() at time zone 'UTC')::date
    and s.stat_date <= (now() at time zone 'UTC')::date;

  select coalesce(jsonb_agg(jsonb_build_object(
    'date', days.stat_date,
    'accepted_orders', coalesce(s.accepted_orders, 0)
  ) order by days.stat_date desc), '[]'::jsonb)
  into v_daily
  from generate_series(greatest(p_from, p_to - 89)::timestamp, p_to::timestamp, interval '1 day') as days(stat_date)
  left join public.driver_daily_order_stats s
    on s.driver_id = v_driver_id and s.stat_date = days.stat_date::date;

  return jsonb_build_object(
    'driver_id', v_driver_id,
    'today_accepted_orders', coalesce(v_today, 0),
    'month_accepted_orders', coalesce(v_month, 0),
    'daily_history', v_daily
  );
end;
$$;

create or replace function public.get_admin_driver_order_statistics(
  p_from date default date_trunc('month', now() at time zone 'UTC')::date,
  p_to date default (now() at time zone 'UTC')::date
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_drivers jsonb;
  v_total_today integer := 0;
  v_total_month integer := 0;
  v_from date := least(p_from, p_to);
  v_to date := greatest(p_from, p_to);
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if not (
    public.has_role('owner')
    or public.has_role('admin')
    or public.has_role('operations')
  ) then
    raise exception 'Not authorized';
  end if;

  select coalesce(sum(s.accepted_orders), 0)::integer into v_total_today
  from public.driver_daily_order_stats s
  where s.stat_date = (now() at time zone 'UTC')::date;

  select coalesce(sum(s.accepted_orders), 0)::integer into v_total_month
  from public.driver_daily_order_stats s
  where s.stat_date >= date_trunc('month', now() at time zone 'UTC')::date
    and s.stat_date <= (now() at time zone 'UTC')::date;

  select coalesce(jsonb_agg(jsonb_build_object(
    'driver_id', d.id,
    'driver_name', coalesce(p.full_name, a.full_name, 'سائق'),
    'phone', coalesce(p.phone, a.phone),
    'city', a.city,
    'today_accepted_orders', coalesce(t.accepted_orders, 0),
    'month_accepted_orders', coalesce(m.accepted_orders, 0),
    'period_accepted_orders', coalesce(r.accepted_orders, 0)
  ) order by coalesce(p.full_name, a.full_name, 'سائق')), '[]'::jsonb)
  into v_drivers
  from public.drivers d
  left join public.profiles p on p.id = d.user_id
  left join public.driver_applications a on a.id = d.application_id
  left join lateral (
    select sum(s.accepted_orders)::integer as accepted_orders
    from public.driver_daily_order_stats s
    where s.driver_id = d.id
      and s.stat_date = (now() at time zone 'UTC')::date
  ) t on true
  left join lateral (
    select sum(s.accepted_orders)::integer as accepted_orders
    from public.driver_daily_order_stats s
    where s.driver_id = d.id
      and s.stat_date >= date_trunc('month', now() at time zone 'UTC')::date
      and s.stat_date <= (now() at time zone 'UTC')::date
  ) m on true
  left join lateral (
    select sum(s.accepted_orders)::integer as accepted_orders
    from public.driver_daily_order_stats s
    where s.driver_id = d.id
      and s.stat_date between v_from and v_to
  ) r on true;

  return jsonb_build_object(
    'from_date', v_from,
    'to_date', v_to,
    'today_total_accepted_orders', coalesce(v_total_today, 0),
    'month_total_accepted_orders', coalesce(v_total_month, 0),
    'drivers', v_drivers
  );
end;
$$;

revoke all on function public.get_my_driver_order_statistics(date,date) from public, anon;
revoke all on function public.get_admin_driver_order_statistics(date,date) from public, anon;
grant execute on function public.get_my_driver_order_statistics(date,date) to authenticated;
grant execute on function public.get_admin_driver_order_statistics(date,date) to authenticated;
