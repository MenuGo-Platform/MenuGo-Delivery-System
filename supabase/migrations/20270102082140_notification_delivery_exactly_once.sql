CREATE OR REPLACE FUNCTION public.complete_notification_delivery(
  p_notification_id uuid,
  p_outcome text,
  p_provider text DEFAULT NULL::text,
  p_provider_message_id text DEFAULT NULL::text,
  p_error_code text DEFAULT NULL::text,
  p_retry_seconds integer DEFAULT 60
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_row public.notifications%rowtype;
  v_status text;
  v_next timestamptz;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Service role required' USING errcode = '42501';
  END IF;

  IF p_outcome IS NULL OR p_outcome NOT IN ('sent', 'failed', 'skipped')
    OR p_retry_seconds IS NULL OR p_retry_seconds NOT BETWEEN 10 AND 3600 THEN
    RAISE EXCEPTION 'Delivery result is invalid' USING errcode = '22023';
  END IF;

  SELECT * INTO v_row
  FROM public.notifications
  WHERE id = p_notification_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Notification not found' USING errcode = 'P0002';
  END IF;

  -- A confirmed delivery is terminal. A late retry/error handler must never
  -- downgrade it back to queued/failed and cause the same push to be sent again.
  IF v_row.delivery_status = 'sent' THEN
    RETURN;
  END IF;

  IF p_outcome = 'sent' THEN
    v_status := 'sent';
    v_next := NULL;
  ELSIF p_outcome = 'skipped' THEN
    v_status := 'skipped';
    v_next := NULL;
  ELSIF v_row.attempts >= 5 THEN
    v_status := 'failed';
    v_next := NULL;
  ELSE
    v_status := 'queued';
    v_next := now() + make_interval(secs => p_retry_seconds);
  END IF;

  UPDATE public.notifications
  SET delivery_status = v_status,
      provider = coalesce(p_provider, provider),
      provider_message_id = CASE WHEN p_outcome = 'sent' THEN p_provider_message_id ELSE provider_message_id END,
      sent_at = CASE WHEN p_outcome = 'sent' THEN now() ELSE sent_at END,
      last_error = CASE WHEN p_outcome IN ('failed', 'skipped') THEN left(coalesce(p_error_code, 'provider_delivery_failed'), 250) ELSE NULL END,
      failed_at = CASE WHEN v_status = 'failed' THEN now() ELSE NULL END,
      next_attempt_at = v_next,
      locked_at = NULL
  WHERE id = p_notification_id;

  INSERT INTO public.notification_delivery_attempts(
    notification_id, attempt_number, outcome, provider, provider_message_id, error_code
  )
  VALUES (
    p_notification_id, greatest(v_row.attempts, 1), p_outcome, p_provider, p_provider_message_id,
    CASE WHEN p_outcome = 'failed' THEN left(coalesce(p_error_code, 'provider_delivery_failed'), 120) ELSE NULL END
  )
  ON CONFLICT (notification_id, attempt_number) DO NOTHING;
END;
$function$;
