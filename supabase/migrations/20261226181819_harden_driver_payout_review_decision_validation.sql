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

  IF p_request_id IS NULL OR p_decision IS NULL
     OR p_decision NOT IN ('approve','reject','pay') THEN
    RAISE EXCEPTION 'بيانات مراجعة طلب السحب غير صالحة' USING ERRCODE = '22023';
  END IF;

  IF v_note IS NOT NULL AND length(v_note) > 1000 THEN
    RAISE EXCEPTION 'ملاحظة المراجعة طويلة جداً' USING ERRCODE = '22023';
  END IF;

  IF p_decision = 'reject' AND (v_note IS NULL OR length(v_note) < 3) THEN
    RAISE EXCEPTION 'اكتب سبباً واضحاً للرفض' USING ERRCODE = '22023';
  END IF;

  SELECT r.* INTO v_request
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
