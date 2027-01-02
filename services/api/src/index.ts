import { sendBrowserWebPush, type BrowserPushSubscription } from './web-push';

export interface Env {
  APP_ENV: string;
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  SUPABASE_ANON_KEY: string;
  ROUTING_BASE_URL: string;
  /** Comma-separated exact browser origins; wildcard origins are not supported. */
  CORS_ORIGIN?: string;
  ROUTING_API_KEY?: string;
  /** Keep scheduled queue processing paused until production safety checks are approved. */
  SCHEDULED_JOBS_ENABLED?: string;
  /** Enable notification delivery without enabling dispatch or advertising jobs. */
  SCHEDULED_NOTIFICATIONS_ENABLED?: string;
  DISPATCH_SECRET?: string;
  NOTIFICATION_WORKER_SECRET?: string;
  EXPO_ACCESS_TOKEN?: string;
  TWILIO_ACCOUNT_SID?: string;
  TWILIO_AUTH_TOKEN?: string;
  TWILIO_FROM?: string;
  TEXTBEE_API_KEY?: string;
  SENDGRID_API_KEY?: string;
  EMAIL_FROM?: string;
  META_WHATSAPP_PHONE_NUMBER_ID?: string;
  META_WHATSAPP_ACCESS_TOKEN?: string;
  META_WHATSAPP_TEMPLATE_NAME?: string;
  META_WHATSAPP_TEMPLATE_LANGUAGE?: string;
  META_GRAPH_API_VERSION?: string;
  WEB_PUSH_VAPID_PUBLIC_KEY?: string;
  WEB_PUSH_VAPID_PRIVATE_KEY?: string;
  WEB_PUSH_VAPID_SUBJECT?: string;
}

type DueOrder = {
  order_id: string;
  order_number: number;
  restaurant_id: string;
  restaurant_name: string;
  pickup_latitude: number | null;
  pickup_longitude: number | null;
  delivery_latitude: number | null;
  delivery_longitude: number | null;
  dispatch_cycle: number;
  attempt_count: number;
};

type Candidate = {
  driver_id: string;
  latitude: number;
  longitude: number;
  location_received_at: string;
  service_zone_id: string;
};

type RouteMatrix = { durations: (number | null)[][]; distances: (number | null)[][] };

const json = (data: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(data), {
    ...init,
    headers: { "content-type": "application/json; charset=utf-8", ...init.headers },
  });

async function rpc<T>(env: Env, name: string, args: Record<string, unknown>): Promise<T> {
  const response = await fetch(`${env.SUPABASE_URL.replace(/\/$/, "")}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Supabase RPC ${name} failed (${response.status}): ${detail.slice(0, 400)}`);
  }
  // Void PostgREST RPCs commonly return HTTP 204 with an empty body.
  // Treat that as a successful completion instead of throwing JSON parse errors
  // after the database has already committed the delivery state.
  const payload = await response.text();
  if (!payload.trim()) return undefined as T;
  try {
    return JSON.parse(payload) as T;
  } catch {
    throw new Error(`Supabase RPC ${name} returned invalid JSON`);
  }
}

async function getRoadMatrix(env: Env, candidates: Candidate[], order: DueOrder): Promise<RouteMatrix> {
  if (!env.ROUTING_API_KEY) throw new Error("geoapify_api_key_not_configured");
  const url = new URL(`${env.ROUTING_BASE_URL.replace(/\/$/, "")}/routematrix`);
  url.searchParams.set("apiKey", env.ROUTING_API_KEY);
  const response = await fetch(url.toString(), {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({
      mode: "drive",
      sources: candidates.map((candidate) => ({ location: [candidate.longitude, candidate.latitude] })),
      targets: [{ location: [order.pickup_longitude, order.pickup_latitude] }],
    }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`geoapify_matrix_http_${response.status}`);
  const payload = await response.json() as { sources_to_targets?: Array<Array<{ time: number | null; distance: number | null }>> };
  if (!Array.isArray(payload.sources_to_targets) || payload.sources_to_targets.length !== candidates.length) {
    throw new Error("geoapify_invalid_matrix");
  }
  return {
    durations: payload.sources_to_targets.map((row) => [row?.[0]?.time ?? null]),
    distances: payload.sources_to_targets.map((row) => [row?.[0]?.distance ?? null]),
  };
}


type QuoteInputs = {
  customer_id: string; restaurant_id: string; address_id: string;
  pickup_latitude: number; pickup_longitude: number;
  delivery_latitude: number; delivery_longitude: number;
  pricing_rule_id: string; rule_name: string; base_fee_syp: number;
  per_km_fee_syp: number; minimum_fee_syp: number; service_fee_syp: number; zone_id: string; area_fee_syp: number;
};

async function rpcWithUser<T>(env: Env, name: string, args: Record<string, unknown>, accessToken: string): Promise<T> {
  const response = await fetch(`${env.SUPABASE_URL.replace(/\/$/, "")}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      apikey: env.SUPABASE_ANON_KEY,
      authorization: `Bearer ${accessToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`quote_context_failed_${response.status}`);
  return (await response.json()) as T;
}

async function createDeliveryQuote(request: Request, env: Env): Promise<Response> {
  const origin = request.headers.get("origin");
  const allowedOrigins = (env.CORS_ORIGIN ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (allowedOrigins.length === 0) {
    return json({ error: "API CORS allow-list is not configured" }, { status: 503 });
  }
  if (request.method === "OPTIONS" && (!origin || !allowedOrigins.includes(origin))) {
    return json({ error: "Origin is not allowed" }, { status: 403 });
  }
  if (origin && !allowedOrigins.includes(origin)) {
    return json({ error: "Origin is not allowed" }, { status: 403 });
  }
  const cors: Record<string, string> = origin ? {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "authorization, content-type",
    "access-control-max-age": "86400",
    "vary": "Origin",
  } : {};
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  try {
    const authorization = request.headers.get("authorization") ?? "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (!token) return json({ error: "Authentication required" }, { status: 401, headers: cors });
    const authResponse = await fetch(`${env.SUPABASE_URL.replace(/\/$/, "")}/auth/v1/user`, {
      headers: { apikey: env.SUPABASE_ANON_KEY, authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(12_000),
    });
    if (!authResponse.ok) return json({ error: "Invalid session" }, { status: 401, headers: cors });
    const user = await authResponse.json() as { id?: string };
    if (!user.id) return json({ error: "Invalid session" }, { status: 401, headers: cors });
    const body = await request.json() as { restaurant_id?: string; address_id?: string };
    if (!body.restaurant_id || !body.address_id) return json({ error: "restaurant_id and address_id are required" }, { status: 400, headers: cors });

    const contextResult = await rpcWithUser<QuoteInputs[]>(env, "get_customer_delivery_quote_inputs", {
      p_restaurant_id: body.restaurant_id, p_address_id: body.address_id,
    }, token);
    const context = Array.isArray(contextResult) ? contextResult[0] : undefined;
    if (!context || context.customer_id !== user.id) return json({ error: "Delivery quote unavailable" }, { status: 422, headers: cors });

    if (!env.ROUTING_BASE_URL) return json({ error: "خدمة توجيه الطرق غير مضبوطة حالياً" }, { status: 503, headers: cors });
    if (!env.ROUTING_API_KEY) return json({ error: "خدمة توجيه الطرق غير مضبوطة حالياً" }, { status: 503, headers: cors });
    const routeUrl = new URL(`${env.ROUTING_BASE_URL.replace(/\/$/, "")}/routing`);
    routeUrl.searchParams.set("waypoints",
      `${context.pickup_latitude},${context.pickup_longitude}|${context.delivery_latitude},${context.delivery_longitude}`);
    routeUrl.searchParams.set("mode", "drive");
    routeUrl.searchParams.set("format", "json");
    routeUrl.searchParams.set("apiKey", env.ROUTING_API_KEY);
    const routeResponse = await fetch(routeUrl.toString(), {
      headers: { accept: "application/json" }, signal: AbortSignal.timeout(12_000),
    });
    if (!routeResponse.ok) throw new Error(`geoapify_routing_http_${routeResponse.status}`);
    const routeData = await routeResponse.json() as { results?: { distance?: number; time?: number }[] };
    const route = routeData.results?.[0];
    if (!route || !Number.isFinite(route.distance) || !Number.isFinite(route.time)
      || route.distance! < 0 || route.time! < 0) {
      return json({ error: "تعذر العثور على مسار طريق صالح بين الموقعين" }, { status: 422, headers: cors });
    }
    const distanceMeters = Math.round(route.distance!);
    const durationSeconds = Math.round(route.time!);
    const provider = "geoapify";
    const savedResult = await rpc<{ quote_id: string; delivery_fee_syp: number; service_fee_syp: number; expires_at: string }[]>(
      env, "save_delivery_route_quote", {
        p_customer_id: user.id, p_restaurant_id: context.restaurant_id, p_address_id: context.address_id,
        p_pricing_rule_id: context.pricing_rule_id, p_distance_meters: distanceMeters,
        p_duration_seconds: durationSeconds, p_provider: provider,
        p_pickup_latitude: context.pickup_latitude, p_pickup_longitude: context.pickup_longitude,
        p_delivery_latitude: context.delivery_latitude, p_delivery_longitude: context.delivery_longitude,
      },
    );
    const saved = Array.isArray(savedResult) ? savedResult[0] : undefined;
    if (!saved) throw new Error("delivery_quote_persistence_failed");
    const areaFee = Number(context.area_fee_syp ?? 0);
    const deliveryFeeWithArea = Number(saved.delivery_fee_syp) + areaFee;
    const totalDeliveryCharges = deliveryFeeWithArea + Number(saved.service_fee_syp);
    if (!Number.isSafeInteger(totalDeliveryCharges) || totalDeliveryCharges < 0) {
      return json({ error: "إجمالي أجور التوصيل يتجاوز مجال الأعداد الصحيحة الآمنة." }, { status: 422, headers: cors });
    }
    return json({
      quote_id: saved.quote_id, distance_meters: distanceMeters, duration_seconds: durationSeconds,
      delivery_fee_syp: deliveryFeeWithArea, area_fee_syp: areaFee, service_fee_syp: saved.service_fee_syp,
      total_delivery_charges_syp: totalDeliveryCharges,
      currency: "SYP", provider, expires_at: saved.expires_at,
    }, { headers: { ...cors, "cache-control": "no-store" } });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "delivery_quote_failed" }, { status: 500, headers: cors });
  }
}

async function processDispatch(env: Env): Promise<Record<string, number>> {
  const result = { expiredOffers: 0, ordersChecked: 0, offersSent: 0, deferred: 0, errors: 0 };
  result.expiredOffers = await rpc<number>(env, "dispatch_expire_offers", {});
  const orders = await rpc<DueOrder[]>(env, "dispatch_get_due_orders", { p_limit: 25 });

  for (const order of orders) {
    result.ordersChecked += 1;
    try {
      if (order.pickup_latitude === null || order.pickup_longitude === null
        || order.delivery_latitude === null || order.delivery_longitude === null) {
        await rpc(env, "dispatch_defer_order", {
          p_order_id: order.order_id,
          p_reason: "missing_restaurant_or_delivery_coordinates",
          p_retry_seconds: 120,
          p_cycle_exhausted: false,
        });
        result.deferred += 1;
        continue;
      }

      let candidates: Candidate[] = [];
      let ranked: Array<{ candidate: Candidate; eta: number; distance: number }> = [];
      let hadCandidatesInSearchArea = false;

      // Search progressively farther from the restaurant. The routing matrix,
      // not straight-line distance, chooses the fastest eligible driver.
      for (const radiusMeters of [5000, 10000, 20000]) {
        candidates = await rpc<Candidate[]>(env, "dispatch_get_candidates_in_radius", {
          p_order_id: order.order_id,
          p_max_location_age_seconds: 180,
          p_limit: 50,
          p_exclude_tried: true,
          p_radius_meters: radiusMeters,
        });
        if (!candidates.length) continue;
        hadCandidatesInSearchArea = true;

        const matrix = await getRoadMatrix(env, candidates, order);
        ranked = candidates
          .map((candidate, index) => ({
            candidate,
            eta: matrix.durations?.[index]?.[0],
            distance: matrix.distances?.[index]?.[0],
          }))
          .filter((entry): entry is { candidate: Candidate; eta: number; distance: number } =>
            typeof entry.eta === "number" && Number.isFinite(entry.eta) &&
            typeof entry.distance === "number" && Number.isFinite(entry.distance) &&
            entry.eta >= 0 && entry.distance >= 0,
          )
          .sort((a, b) => a.eta - b.eta || a.distance - b.distance);

        if (ranked.length) break;
      }

      if (!ranked.length) {
        const anyEligible = await rpc<Candidate[]>(env, "dispatch_get_candidates_in_radius", {
          p_order_id: order.order_id,
          p_max_location_age_seconds: 180,
          p_limit: 50,
          p_exclude_tried: false,
          p_radius_meters: 20000,
        });
        await rpc(env, "dispatch_defer_order", {
          p_order_id: order.order_id,
          p_reason: hadCandidatesInSearchArea
            ? "no_road_route_available_for_candidates"
            : anyEligible.length
              ? "all_eligible_drivers_tried_in_cycle"
              : "no_fresh_available_driver_within_20km",
          p_retry_seconds: 60,
          p_cycle_exhausted: !hadCandidatesInSearchArea && anyEligible.length > 0,
        });
        result.deferred += 1;
        continue;
      }

      let offered = false;
      for (const entry of ranked) {
        const response = await rpc<{ ok: boolean }>(env, "dispatch_offer_driver", {
          p_order_id: order.order_id,
          p_driver_id: entry.candidate.driver_id,
          p_eta_seconds: Math.round(entry.eta),
          p_route_distance_meters: Math.round(entry.distance),
          p_response_window_seconds: 45,
          p_location_max_age_seconds: 180,
        });
        if (response.ok) {
          result.offersSent += 1;
          offered = true;
          break;
        }
      }

      if (!offered) {
        await rpc(env, "dispatch_defer_order", {
          p_order_id: order.order_id,
          p_reason: "candidate_became_unavailable_before_offer",
          p_retry_seconds: 30,
          p_cycle_exhausted: false,
        });
        result.deferred += 1;
      }
    } catch (error) {
      result.errors += 1;
      const message = error instanceof Error ? error.message : "dispatch_worker_error";
      try {
        await rpc(env, "dispatch_defer_order", {
          p_order_id: order.order_id,
          p_reason: message.slice(0, 250),
          p_retry_seconds: 60,
          p_cycle_exhausted: false,
        });
        result.deferred += 1;
      } catch {
        // Leave the queue record intact for the next scheduled run.
      }
    }
  }
  return result;
}

type NotificationJob = {
  notification_id: string;
  user_id: string;
  channel: "push" | "sms" | "email" | "whatsapp";
  title: string;
  body: string;
  data: Record<string, unknown>;
  attempt_number: number;
  provider: string | null;
  phone: string | null;
  email: string | null;
  push_tokens: string[];
};

type AdvertisingPushJob = {
  delivery_id: string;
  campaign_id: string;
  user_id: string;
  transport: 'web_push' | 'expo';
  title: string;
  body: string;
  image_url: string | null;
  action_url: string | null;
  attempt_number: number;
  web_push_subscriptions: BrowserPushSubscription[];
  expo_push_tokens: string[];
};

type ProviderResult = { ok: boolean; messageId?: string; errorCode?: string };

function retryDelaySeconds(attempt: number): number {
  return Math.min(1800, 30 * (2 ** Math.max(0, attempt - 1)));
}

async function parseProviderError(response: Response, provider: string): Promise<string> {
  // Keep provider response bodies out of admin-visible logs; they can contain destination metadata.
  try { await response.body?.cancel(); } catch { /* Best-effort response cleanup. */ }
  return `${provider}_http_${response.status}`;
}

async function sendExpoPush(env: Env, job: NotificationJob): Promise<ProviderResult> {
  if (!job.push_tokens?.length) return { ok: false, errorCode: "expo_push_token_missing" };
  const results: string[] = [];
  const failed: string[] = [];
  for (const token of job.push_tokens) {
    const response = await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        ...(env.EXPO_ACCESS_TOKEN ? { authorization: `Bearer ${env.EXPO_ACCESS_TOKEN}` } : {}),
      },
      body: JSON.stringify({ to: token, title: job.title, body: job.body, data: job.data, sound: "default", priority: "high", channelId: "driver-tasks" }),
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) {
      failed.push(await parseProviderError(response, "expo"));
      continue;
    }
    // Expo may have accepted the push (2xx) even if its response body is
    // truncated or malformed. Never retry an already-accepted HTTP request
    // merely because parsing its optional ticket metadata failed.
    const responseText = await response.text();
    let payload: { data?: { status?: string; id?: string; message?: string; details?: { error?: string } } | { status?: string; id?: string; message?: string; details?: { error?: string } }[] };
    try {
      payload = JSON.parse(responseText) as typeof payload;
    } catch {
      results.push("expo_http_accepted");
      continue;
    }
    const ticket = Array.isArray(payload.data) ? payload.data[0] : payload.data;
    if (ticket?.status === "ok") results.push(ticket.id ?? "expo_ticket_ok");
    else {
      const errorCode = ticket?.details?.error ?? ticket?.message ?? "ticket_failed";
      if (errorCode === "DeviceNotRegistered") {
        try { await rpc(env, "worker_deactivate_invalid_push_token", { p_token: token }); } catch { /* A later registration will reactivate the token. */ }
      }
      failed.push(`expo_${errorCode}`);
    }
  }
  if (results.length) return { ok: true, messageId: results.join(",").slice(0, 180) };
  return { ok: false, errorCode: failed[0] ?? "expo_delivery_failed" };
}

async function sendTwilioSms(env: Env, job: NotificationJob): Promise<ProviderResult> {
  if (!env.TWILIO_ACCOUNT_SID || !env.TWILIO_AUTH_TOKEN || !env.TWILIO_FROM) {
    return { ok: false, errorCode: "twilio_credentials_missing" };
  }
  if (!job.phone) return { ok: false, errorCode: "verified_phone_missing" };
  const form = new URLSearchParams({ To: job.phone, From: env.TWILIO_FROM, Body: `${job.title}\n${job.body}` });
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(env.TWILIO_ACCOUNT_SID)}/Messages.json`, {
    method: "POST",
    headers: {
      authorization: `Basic ${btoa(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`)}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: form.toString(),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) return { ok: false, errorCode: await parseProviderError(response, "twilio") };
  const payload = await response.json() as { sid?: string; status?: string };
  if (!payload.sid) return { ok: false, errorCode: "twilio_message_id_missing" };
  return { ok: true, messageId: payload.sid };
}

async function sendTextBeeSms(env: Env, job: NotificationJob): Promise<ProviderResult> {
  if (!env.TEXTBEE_API_KEY) {
    return { ok: false, errorCode: "textbee_api_key_missing" };
  }
  if (!job.phone) {
    return { ok: false, errorCode: "verified_phone_missing" };
  }

  const response = await fetch("https://api.textbee.dev/api/v1/gateway/send-sms", {
    method: "POST",
    headers: {
      "x-api-key": env.TEXTBEE_API_KEY,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      recipients: [job.phone],
      message: `${job.title}\\n${job.body}`,
    }),
    signal: AbortSignal.timeout(12000),
  });

  if (!response.ok) {
    return {
      ok: false,
      errorCode: `textbee_http_${response.status}`,
    };
  }

  const payload = await response.json() as {
    data?: { success?: boolean; smsBatchId?: string };
  };

  if (payload.data?.success === false || !payload.data?.smsBatchId) {
    return { ok: false, errorCode: "textbee_acceptance_not_confirmed" };
  }

  return { ok: true, messageId: payload.data.smsBatchId };
}

async function sendSendGridEmail(env: Env, job: NotificationJob): Promise<ProviderResult> {
  if (!env.SENDGRID_API_KEY || !env.EMAIL_FROM) return { ok: false, errorCode: "sendgrid_credentials_missing" };
  if (!job.email) return { ok: false, errorCode: "verified_email_missing" };
  const response = await fetch("https://api.sendgrid.com/v3/mail/send", {
    method: "POST",
    headers: { authorization: `Bearer ${env.SENDGRID_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({
      personalizations: [{ to: [{ email: job.email }] }],
      from: { email: env.EMAIL_FROM },
      subject: job.title,
      content: [{ type: "text/plain", value: `${job.title}\n\n${job.body}` }],
      categories: ["delivery-management-notifications"],
    }),
    signal: AbortSignal.timeout(12000),
  });
  if (response.status !== 202 && !response.ok) return { ok: false, errorCode: await parseProviderError(response, "sendgrid") };
  return { ok: true, messageId: response.headers.get("x-message-id") ?? "sendgrid_accepted" };
}

async function sendMetaWhatsApp(env: Env, job: NotificationJob): Promise<ProviderResult> {
  if (!env.META_WHATSAPP_PHONE_NUMBER_ID || !env.META_WHATSAPP_ACCESS_TOKEN || !env.META_WHATSAPP_TEMPLATE_NAME) {
    return { ok: false, errorCode: "meta_whatsapp_approved_template_configuration_missing" };
  }
  if (!job.phone) return { ok: false, errorCode: "verified_phone_missing" };
  const version = env.META_GRAPH_API_VERSION;
  if (!version || !/^v\d+\.\d+$/.test(version)) return { ok: false, errorCode: "meta_graph_api_version_missing_or_invalid" };
  const response = await fetch(`https://graph.facebook.com/${version}/${encodeURIComponent(env.META_WHATSAPP_PHONE_NUMBER_ID)}/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${env.META_WHATSAPP_ACCESS_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: job.phone.replace(/\s+/g, "").replace(/^\+/, ""),
      type: "template",
      template: {
        name: env.META_WHATSAPP_TEMPLATE_NAME,
        language: { code: env.META_WHATSAPP_TEMPLATE_LANGUAGE ?? "ar" },
        components: [{ type: "body", parameters: [{ type: "text", text: job.title.slice(0, 60) }, { type: "text", text: job.body.slice(0, 900) }] }],
      },
    }),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) return { ok: false, errorCode: await parseProviderError(response, "meta_whatsapp") };
  const payload = await response.json() as { messages?: { id?: string }[] };
  const messageId = payload.messages?.[0]?.id;
  if (!messageId) return { ok: false, errorCode: "meta_whatsapp_message_id_missing" };
  return { ok: true, messageId };
}

async function deliverNotification(env: Env, job: NotificationJob): Promise<ProviderResult> {
  switch (job.channel) {
    case "push": return sendExpoPush(env, job);
    case "sms": return env.TEXTBEE_API_KEY
      ? sendTextBeeSms(env, job)
      : sendTwilioSms(env, job);
    case "email": return sendSendGridEmail(env, job);
    case "whatsapp": return sendMetaWhatsApp(env, job);
  }
}

function isPermanentProviderError(errorCode?: string): boolean {
  if (!errorCode) return false;
  if (/(credentials_missing|verified_(phone|email)_missing|push_token_missing|approved_template_configuration_missing|api_version_missing_or_invalid|DeviceNotRegistered)/.test(errorCode)) return true;
  const status = errorCode.match(/_http_(\d{3})/);
  if (!status) return false;
  const code = Number(status[1]);
  return code >= 400 && code < 500 && code !== 408 && code !== 429;
}

async function processNotificationQueue(env: Env): Promise<Record<string, number>> {
  const result = { claimed: 0, sent: 0, retried: 0, failed: 0, skipped: 0, errors: 0 };
  const jobs = await rpc<NotificationJob[]>(env, "claim_notification_deliveries", { p_limit: 25 });
  result.claimed = jobs.length;
  for (const job of jobs) {
    try {
      const providerResult = await deliverNotification(env, job);
      const outcome = providerResult.ok ? "sent" : isPermanentProviderError(providerResult.errorCode) ? "skipped" : "failed";
      if (outcome === "sent") result.sent += 1;
      else if (outcome === "skipped") result.skipped += 1;
      else if (job.attempt_number >= 5) result.failed += 1;
      else result.retried += 1;
      await rpc(env, "complete_notification_delivery", {
        p_notification_id: job.notification_id,
        p_outcome: outcome,
        p_provider: job.provider,
        p_provider_message_id: providerResult.messageId ?? null,
        p_error_code: providerResult.errorCode ?? null,
        p_retry_seconds: retryDelaySeconds(job.attempt_number),
      });
    } catch (error) {
      result.errors += 1;
      const message = error instanceof Error ? error.message : "notification_worker_error";
      try {
        await rpc(env, "complete_notification_delivery", {
          p_notification_id: job.notification_id,
          p_outcome: "failed",
          p_provider: job.provider,
          p_provider_message_id: null,
          p_error_code: message.replace(/\s+/g, " ").slice(0, 120),
          p_retry_seconds: retryDelaySeconds(job.attempt_number),
        });
        if (job.attempt_number >= 5) result.failed += 1;
        else result.retried += 1;
      } catch {
        // The five-minute lease expires if the result RPC cannot be reached.
      }
    }
  }
  return result;
}

async function processAdvertisingCampaigns(env: Env): Promise<Record<string, number>> {
  const result = await rpc<{ campaigns_processed?: number; recipients_added?: number }>(
    env, 'worker_expand_advertising_campaigns', { p_campaign_limit: 5, p_batch_size: 200 },
  );
  return {
    campaignsProcessed: Number(result?.campaigns_processed ?? 0),
    recipientsAdded: Number(result?.recipients_added ?? 0),
  };
}

async function sendAdvertisingWebPush(env: Env, job: AdvertisingPushJob): Promise<ProviderResult> {
  if (!env.WEB_PUSH_VAPID_PUBLIC_KEY || !env.WEB_PUSH_VAPID_PRIVATE_KEY || !env.WEB_PUSH_VAPID_SUBJECT) {
    return { ok: false, errorCode: 'web_push_vapid_configuration_missing' };
  }
  if (!Array.isArray(job.web_push_subscriptions) || job.web_push_subscriptions.length === 0) {
    return { ok: false, errorCode: 'web_push_subscription_missing' };
  }
  const vapid = {
    publicKey: env.WEB_PUSH_VAPID_PUBLIC_KEY,
    privateKey: env.WEB_PUSH_VAPID_PRIVATE_KEY,
    subject: env.WEB_PUSH_VAPID_SUBJECT,
  };
  const payload = {
    title: job.title,
    body: job.body,
    campaignId: job.campaign_id,
    imageUrl: job.image_url,
    actionUrl: job.action_url ?? '/',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
  };
  const delivered: string[] = [];
  const errors: string[] = [];
  for (const subscription of job.web_push_subscriptions) {
    try {
      const result = await sendBrowserWebPush(subscription, payload, vapid);
      if (result.ok) delivered.push(result.messageId ?? 'web_push_accepted');
      else if (result.expired) {
        await rpc(env, 'worker_deactivate_web_push_subscription', { p_endpoint: subscription.endpoint });
        errors.push(`web_push_endpoint_expired_${result.status}`);
      } else {
        errors.push(`web_push_http_${result.status}`);
      }
    } catch (error) {
      errors.push(error instanceof Error ? error.message.slice(0, 100) : 'web_push_send_failed');
    }
  }
  if (delivered.length) return { ok: true, messageId: delivered.join(',').slice(0, 180) };
  const onlyExpired = errors.length > 0 && errors.every(error => error.includes('endpoint_expired_'));
  return { ok: false, errorCode: onlyExpired ? 'web_push_all_endpoints_expired' : errors[0] ?? 'web_push_send_failed' };
}

async function processAdvertisingPushQueue(env: Env): Promise<Record<string, number>> {
  const result = { claimed: 0, sent: 0, retried: 0, failed: 0, skipped: 0, errors: 0 };
  const jobs = await rpc<AdvertisingPushJob[]>(env, 'worker_claim_advertising_push_deliveries', { p_limit: 40 });
  result.claimed = jobs.length;
  for (const job of jobs) {
    try {
      let providerResult: ProviderResult;
      if (job.transport === 'web_push') {
        providerResult = await sendAdvertisingWebPush(env, job);
      } else {
        const expoJob: NotificationJob = {
          notification_id: job.delivery_id,
          user_id: job.user_id,
          channel: 'push',
          title: job.title,
          body: job.body,
          data: { notification_type: 'marketing_campaign', campaign_id: job.campaign_id, action_url: job.action_url, image_url: job.image_url },
          attempt_number: job.attempt_number,
          provider: 'expo',
          phone: null,
          email: null,
          push_tokens: job.expo_push_tokens ?? [],
        };
        providerResult = await sendExpoPush(env, expoJob);
      }
      const outcome = providerResult.ok ? 'sent'
        : /(vapid_configuration_missing|subscription_missing|all_endpoints_expired|endpoint_host_not_allowed|credentials_missing|DeviceNotRegistered|web_push_http_4(?!08|29)\d{2})/.test(providerResult.errorCode ?? '')
          ? 'skipped' : 'failed';
      if (outcome === 'sent') result.sent += 1;
      else if (outcome === 'skipped') result.skipped += 1;
      else if (job.attempt_number >= 5) result.failed += 1;
      else result.retried += 1;
      await rpc(env, 'worker_complete_advertising_push_delivery', {
        p_delivery_id: job.delivery_id,
        p_outcome: outcome,
        p_provider_message_id: providerResult.messageId ?? null,
        p_error_code: providerResult.errorCode ?? null,
        p_retry_seconds: retryDelaySeconds(job.attempt_number),
      });
    } catch (error) {
      result.errors += 1;
      const message = error instanceof Error ? error.message : 'advertising_push_worker_error';
      try {
        await rpc(env, 'worker_complete_advertising_push_delivery', {
          p_delivery_id: job.delivery_id,
          p_outcome: 'failed',
          p_provider_message_id: null,
          p_error_code: message.replace(/\s+/g, ' ').slice(0, 120),
          p_retry_seconds: retryDelaySeconds(job.attempt_number),
        });
        if (job.attempt_number >= 5) result.failed += 1;
        else result.retried += 1;
      } catch {
        // Queue lease expires if Supabase cannot record the result.
      }
    }
  }
  return result;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health/dependencies") {
      const checks: Record<string, { ok: boolean; status?: number; latency_ms: number; error?: string }> = {};
      const check = async (name: string, run: () => Promise<Response>) => {
        const started = Date.now();
        try {
          const response = await run();
          checks[name] = { ok: response.ok, status: response.status, latency_ms: Date.now() - started };
          try { await response.body?.cancel(); } catch { /* Best-effort response cleanup. */ }
        } catch (error) {
          checks[name] = {
            ok: false,
            latency_ms: Date.now() - started,
            error: error instanceof Error && error.name === "TimeoutError" ? "timeout" : "connection_failed",
          };
        }
      };
      await Promise.all([
        check("supabase_rest", () => fetch(`${env.SUPABASE_URL.replace(/\/$/, "")}/rest/v1/`, {
          headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` },
          signal: AbortSignal.timeout(8000),
        })),
        check("geoapify_routing", async () => {
          if (!env.ROUTING_API_KEY) return new Response(null, { status: 503 });
          const url = new URL("https://api.geoapify.com/v1/routing");
          url.searchParams.set("waypoints", "33.519800376009314,36.29375008493207|33.5199256,36.2920442");
          url.searchParams.set("mode", "drive");
          url.searchParams.set("format", "json");
          url.searchParams.set("apiKey", env.ROUTING_API_KEY);
          const response = await fetch(url.toString(), {
            headers: { accept: "application/json" }, signal: AbortSignal.timeout(8000),
          });
          if (!response.ok) return response;
          const payload = await response.json() as { results?: { distance?: number; time?: number }[] };
          const route = payload.results?.[0];
          if (!route || !Number.isFinite(route.distance) || !Number.isFinite(route.time)) return new Response(null, { status: 502 });
          return new Response(null, { status: 200 });
        }),
      ]);
      const ok = Object.values(checks).every((item) => item.ok);
      return json({ ok, service: "delivery-management-api", checks }, {
        status: 200,
        headers: { "cache-control": "no-store" },
      });
    }
    if (request.method === "GET" && url.pathname === "/health") {
      return json({ ok: true, service: "delivery-management-api", environment: env.APP_ENV });
    }
    if (url.pathname === "/delivery/quote" && (request.method === "POST" || request.method === "OPTIONS")) {
      return createDeliveryQuote(request, env);
    }
    if (request.method === "POST" && url.pathname === "/internal/notifications/run") {
      if (!env.NOTIFICATION_WORKER_SECRET || request.headers.get("x-notification-secret") !== env.NOTIFICATION_WORKER_SECRET) {
        return json({ error: "Unauthorized" }, { status: 401 });
      }
      try {
        return json({ ok: true, ...(await processNotificationQueue(env)) });
      } catch (error) {
        return json({ ok: false, error: error instanceof Error ? error.message : "notification_queue_failed" }, { status: 500 });
      }
    }
    if (request.method === "POST" && url.pathname === "/internal/advertising/run") {
      if (!env.NOTIFICATION_WORKER_SECRET || request.headers.get("x-notification-secret") !== env.NOTIFICATION_WORKER_SECRET) {
        return json({ error: "Unauthorized" }, { status: 401 });
      }
      try {
        const campaigns = await processAdvertisingCampaigns(env);
        const pushes = await processAdvertisingPushQueue(env);
        return json({ ok: true, campaigns, pushes });
      } catch (error) {
        return json({ ok: false, error: error instanceof Error ? error.message : "advertising_worker_failed" }, { status: 500 });
      }
    }
    if (request.method === "POST" && url.pathname === "/internal/dispatch/run") {
      if (!env.DISPATCH_SECRET || request.headers.get("x-dispatch-secret") !== env.DISPATCH_SECRET) {
        return json({ error: "Unauthorized" }, { status: 401 });
      }
      try {
        return json({ ok: true, ...(await processDispatch(env)) });
      } catch (error) {
        return json({ ok: false, error: error instanceof Error ? error.message : "dispatch_failed" }, { status: 500 });
      }
    }
    return json({ error: "Not Found" }, { status: 404 });
  },

  async scheduled(_event: ScheduledEvent, env: Env, _ctx: ExecutionContext): Promise<void> {
    const tasks: Array<[string, Promise<unknown>]> = [];
    if (env.SCHEDULED_JOBS_ENABLED === "true") {
      tasks.push(
        ['restaurant_dispatch', processDispatch(env)],
        ['advertising_campaigns', processAdvertisingCampaigns(env)],
        ['advertising_push_queue', processAdvertisingPushQueue(env)],
      );
    }
    // Keep push/email/SMS delivery independent from dispatch and advertising.
    // Production defaults to enabled unless explicitly paused; local/dev remains opt-in.
    const notificationsEnabled = env.SCHEDULED_NOTIFICATIONS_ENABLED === "true"
      || (env.APP_ENV === "production" && env.SCHEDULED_NOTIFICATIONS_ENABLED !== "false");
    if (notificationsEnabled) {
      tasks.push(['notification_queue', processNotificationQueue(env)]);
    }
    if (tasks.length === 0) {
      console.log("scheduled_jobs_paused");
      return;
    }
    // Notification delivery is independently enabled; dispatch can remain paused.
    const results = await Promise.allSettled(tasks.map(([, task]) => task));
    results.forEach((result, index) => {
      if (result.status === 'rejected') {
        console.error('scheduled_task_failed', tasks[index][0],
          result.reason instanceof Error ? result.reason.message : 'unknown_error');
      }
    });
  },
};
