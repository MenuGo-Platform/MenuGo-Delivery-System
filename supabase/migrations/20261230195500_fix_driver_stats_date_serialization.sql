-- Driver statistics return date-only strings expected by the mobile client.
-- generate_series(timestamp, timestamp, interval) yields timestamps; explicitly cast
-- the JSON date field to DATE to avoid values such as 2026-12-30T00:00:00.
CREATE OR REPLACE FUNCTION public.get_my_driver_order_statistics(
  p_from date DEFAULT (((now() AT TIME ZONE 'UTC')::date) - 89),
  p_to date DEFAULT ((now() AT TIME ZONE 'UTC')::date)
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path TO ''
AS $function$
DECLARE
  v_driver_id uuid;
  v_today integer := 0;
  v_month integer := 0;
  v_daily jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT d.id INTO v_driver_id
  FROM public.drivers d
  WHERE d.user_id = auth.uid()
  LIMIT 1;

  IF v_driver_id IS NULL THEN
    RAISE EXCEPTION 'Driver profile not found';
  END IF;

  SELECT COALESCE(s.accepted_orders, 0) INTO v_today
  FROM public.driver_daily_order_stats s
  WHERE s.driver_id = v_driver_id
    AND s.stat_date = (now() AT TIME ZONE 'UTC')::date;

  SELECT COALESCE(sum(s.accepted_orders), 0)::integer INTO v_month
  FROM public.driver_daily_order_stats s
  WHERE s.driver_id = v_driver_id
    AND s.stat_date >= date_trunc('month', now() AT TIME ZONE 'UTC')::date
    AND s.stat_date <= (now() AT TIME ZONE 'UTC')::date;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'date', days.stat_date::date,
    'accepted_orders', COALESCE(s.accepted_orders, 0)
  ) ORDER BY days.stat_date DESC), '[]'::jsonb)
  INTO v_daily
  FROM generate_series(
    greatest(p_from, p_to - 89)::timestamp,
    p_to::timestamp,
    interval '1 day'
  ) AS days(stat_date)
  LEFT JOIN public.driver_daily_order_stats s
    ON s.driver_id = v_driver_id AND s.stat_date = days.stat_date::date;

  RETURN jsonb_build_object(
    'driver_id', v_driver_id,
    'today_accepted_orders', COALESCE(v_today, 0),
    'month_accepted_orders', COALESCE(v_month, 0),
    'daily_history', v_daily
  );
END;
$function$;
