CREATE OR REPLACE FUNCTION public.admin_list_driver_payout_requests(p_status text DEFAULT NULL)
RETURNS TABLE (
  request_id uuid,
  driver_id uuid,
  driver_name text,
  driver_phone text,
  amount_syp bigint,
  payout_method text,
  payout_details text,
  driver_note text,
  status text,
  review_note text,
  created_at timestamptz,
  reviewed_at timestamptz,
  paid_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF auth.uid() IS NULL
     OR NOT (public.has_role('owner') OR public.has_role('admin') OR public.has_role('accountant')) THEN
    RAISE EXCEPTION 'غير مصرح بعرض طلبات سحب الأرباح' USING ERRCODE = '42501';
  END IF;

  IF p_status IS NOT NULL
     AND p_status NOT IN ('pending','approved','rejected','paid','cancelled') THEN
    RAISE EXCEPTION 'حالة طلب السحب غير صالحة' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  SELECT
    r.id,
    r.driver_id,
    COALESCE(p.full_name, a.full_name, 'سائق')::text,
    COALESCE(p.phone, a.phone)::text,
    r.amount_syp,
    r.payout_method,
    r.payout_details,
    r.driver_note,
    r.status,
    r.review_note,
    r.created_at,
    r.reviewed_at,
    r.paid_at
  FROM public.driver_payout_requests r
  JOIN public.drivers d ON d.id = r.driver_id
  LEFT JOIN public.profiles p ON p.id = d.user_id
  LEFT JOIN public.driver_applications a ON a.id = d.application_id
  WHERE p_status IS NULL OR r.status = p_status
  ORDER BY
    CASE r.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END,
    r.created_at DESC;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_list_driver_payout_requests(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_driver_payout_requests(text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_review_driver_payout_request(
  p_request_id uuid,
  p_decision text,
  p_review_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_request public.driver_payout_requests%ROWTYPE;
  v_note text := NULLIF(btrim(COALESCE(p_review_note, '')), '');
  v_ledger_result jsonb;
  v_event_id uuid;
BEGIN
  IF auth.uid() IS NULL
     OR NOT (public.has_role('owner') OR public.has_role('admin') OR public.has_role('accountant')) THEN
    RAISE EXCEPTION 'غير مصرح بمراجعة طلبات سحب الأرباح' USING ERRCODE = '42501';
  END IF;

  IF p_request_id IS NULL OR p_decision NOT IN ('approve','reject','pay') THEN
    RAISE EXCEPTION 'بيانات مراجعة طلب السحب غير صالحة' USING ERRCODE = '22023';
  END IF;

  IF v_note IS NOT NULL AND length(v_note) > 1000 THEN
    RAISE EXCEPTION 'ملاحظة المراجعة طويلة جداً' USING ERRCODE = '22023';
  END IF;

  IF p_decision = 'reject' AND (v_note IS NULL OR length(v_note) < 3) THEN
    RAISE EXCEPTION 'اكتب سبباً واضحاً للرفض' USING ERRCODE = '22023';
  END IF;

  SELECT r.*
  INTO v_request
  FROM public.driver_payout_requests r
  WHERE r.id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'طلب السحب غير موجود' USING ERRCODE = 'P0002';
  END IF;

  IF p_decision IN ('approve','reject') THEN
    IF v_request.status <> 'pending' THEN
      RAISE EXCEPTION 'لا يمكن مراجعة الطلب إلا إذا كان قيد المراجعة' USING ERRCODE = '22023';
    END IF;

    UPDATE public.driver_payout_requests
    SET status = CASE WHEN p_decision = 'approve' THEN 'approved' ELSE 'rejected' END,
        review_note = v_note,
        reviewed_by = auth.uid(),
        reviewed_at = now(),
        updated_at = now()
    WHERE id = p_request_id;

    RETURN jsonb_build_object(
      'ok', true,
      'request_id', p_request_id,
      'status', CASE WHEN p_decision = 'approve' THEN 'approved' ELSE 'rejected' END
    );
  END IF;

  IF v_request.status <> 'approved' THEN
    RAISE EXCEPTION 'لا يمكن تسجيل الدفع إلا لطلب تمت الموافقة عليه' USING ERRCODE = '22023';
  END IF;

  v_ledger_result := public.admin_record_financial_movement(
    'driver',
    v_request.driver_id,
    'driver_payment',
    v_request.amount_syp,
    NULL,
    'driver-payout:' || v_request.id::text,
    COALESCE(v_note, 'تسديد طلب سحب أرباح السائق ' || v_request.id::text)
  );

  v_event_id := (v_ledger_result ->> 'event_id')::uuid;

  UPDATE public.driver_payout_requests
  SET status = 'paid',
      review_note = COALESCE(v_note, review_note),
      paid_by = auth.uid(),
      paid_at = now(),
      financial_event_id = v_event_id,
      updated_at = now()
  WHERE id = p_request_id;

  RETURN jsonb_build_object(
    'ok', true,
    'request_id', p_request_id,
    'status', 'paid',
    'financial_event_id', v_event_id,
    'amount_syp', v_request.amount_syp
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_review_driver_payout_request(uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_driver_payout_request(uuid,text,text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_admin_driver_order_statistics(
  p_from date DEFAULT (date_trunc('month', now() AT TIME ZONE 'UTC'))::date,
  p_to date DEFAULT (now() AT TIME ZONE 'UTC')::date
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path TO ''
AS $function$
DECLARE
  v_drivers jsonb;
  v_total_today integer := 0;
  v_total_month integer := 0;
  v_total_period integer := 0;
  v_from date := least(p_from, p_to);
  v_to date := greatest(p_from, p_to);
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT (
    public.has_role('owner')
    OR public.has_role('admin')
    OR public.has_role('operations')
  ) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  SELECT COALESCE(sum(s.accepted_orders), 0)::integer INTO v_total_today
  FROM public.driver_daily_order_stats s
  WHERE s.stat_date = (now() AT TIME ZONE 'UTC')::date;

  SELECT COALESCE(sum(s.accepted_orders), 0)::integer INTO v_total_month
  FROM public.driver_daily_order_stats s
  WHERE s.stat_date >= date_trunc('month', now() AT TIME ZONE 'UTC')::date
    AND s.stat_date <= (now() AT TIME ZONE 'UTC')::date;

  SELECT COALESCE(sum(s.accepted_orders), 0)::integer INTO v_total_period
  FROM public.driver_daily_order_stats s
  WHERE s.stat_date BETWEEN v_from AND v_to;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'driver_id', d.id,
    'driver_name', COALESCE(p.full_name, a.full_name, 'سائق'),
    'phone', COALESCE(p.phone, a.phone),
    'city', a.city,
    'today_accepted_orders', COALESCE(t.accepted_orders, 0),
    'month_accepted_orders', COALESCE(m.accepted_orders, 0),
    'period_accepted_orders', COALESCE(r.accepted_orders, 0)
  ) ORDER BY COALESCE(p.full_name, a.full_name, 'سائق')), '[]'::jsonb)
  INTO v_drivers
  FROM public.drivers d
  LEFT JOIN public.profiles p ON p.id = d.user_id
  LEFT JOIN public.driver_applications a ON a.id = d.application_id
  LEFT JOIN LATERAL (
    SELECT sum(s.accepted_orders)::integer AS accepted_orders
    FROM public.driver_daily_order_stats s
    WHERE s.driver_id = d.id
      AND s.stat_date = (now() AT TIME ZONE 'UTC')::date
  ) t ON true
  LEFT JOIN LATERAL (
    SELECT sum(s.accepted_orders)::integer AS accepted_orders
    FROM public.driver_daily_order_stats s
    WHERE s.driver_id = d.id
      AND s.stat_date >= date_trunc('month', now() AT TIME ZONE 'UTC')::date
      AND s.stat_date <= (now() AT TIME ZONE 'UTC')::date
  ) m ON true
  LEFT JOIN LATERAL (
    SELECT sum(s.accepted_orders)::integer AS accepted_orders
    FROM public.driver_daily_order_stats s
    WHERE s.driver_id = d.id
      AND s.stat_date BETWEEN v_from AND v_to
  ) r ON true;

  RETURN jsonb_build_object(
    'from_date', v_from,
    'to_date', v_to,
    'today_total_accepted_orders', COALESCE(v_total_today, 0),
    'month_total_accepted_orders', COALESCE(v_total_month, 0),
    'today_accepted_orders', COALESCE(v_total_today, 0),
    'month_accepted_orders', COALESCE(v_total_month, 0),
    'period_accepted_orders', COALESCE(v_total_period, 0),
    'drivers', v_drivers
  );
END;
$function$;
