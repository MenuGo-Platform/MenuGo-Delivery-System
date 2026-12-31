export interface Env {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  ROUTING_BASE_URL: string;
  ROUTING_API_KEY?: string;
  /** Comma-separated exact customer web origins. Wildcards are not supported. */
  CORS_ORIGIN: string;
  APP_ENV?: string;
  /** Keep dispatch paused until this Worker is explicitly enabled in production. */
  SCHEDULED_JOBS_ENABLED?: string;
}

type QuoteInputs = {
  customer_id: string;
  zone_id: string;
  pricing_rule_id: string;
  rule_name: string;
  base_fee_syp: number;
  per_km_fee_syp: number;
  minimum_fee_syp: number;
  service_fee_syp: number;
  area_fee_syp: number;
};

type Point = { latitude: number; longitude: number };
type DirectOrder = {
  order_id: string;
  order_number: number;
  pickup_latitude: number;
  pickup_longitude: number;
  dropoff_latitude: number;
  dropoff_longitude: number;
  zone_id: string;
  dispatch_cycle: number;
  attempt_count: number;
};
type StandardOrder = {
  order_id: string; order_number: number; restaurant_id: string; restaurant_name: string;
  pickup_latitude: number; pickup_longitude: number; delivery_latitude: number; delivery_longitude: number;
  dispatch_cycle: number; attempt_count: number;
};

type DriverCandidate = {
  driver_id: string;
  latitude: number;
  longitude: number;
  location_received_at: string;
};

const json = (body: unknown, status = 200, headers: HeadersInit = {}) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
});

function allowedOrigins(env: Env): string[] {
  return (env.CORS_ORIGIN || '').split(',').map((value) => value.trim()).filter(Boolean);
}

function corsHeaders(origin: string): Record<string, string> {
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-headers': 'authorization,content-type',
    'access-control-allow-methods': 'POST,OPTIONS',
    'access-control-max-age': '86400',
    'vary': 'Origin',
  };
}

async function supabaseRpc<T>(env: Env, fn: string, args: Record<string, unknown>, token: string, service = false): Promise<T> {
  const key = service ? env.SUPABASE_SERVICE_ROLE_KEY : env.SUPABASE_ANON_KEY;
  const response = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: {
      apikey: key,
      authorization: `Bearer ${service ? env.SUPABASE_SERVICE_ROLE_KEY : token}`,
      'content-type': 'application/json',
      accept: 'application/json',
    },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) {
    // Do not forward database details (or internal SQL messages) to the browser.
    throw new Error(`supabase_rpc_${fn}_failed_${response.status}`);
  }
  const payload = await response.text();
  if (!payload.trim()) return null as T; // PostgREST can return an empty body for void RPCs.
  try {
    return JSON.parse(payload) as T;
  } catch {
    throw new Error(`supabase_rpc_${fn}_invalid_json`);
  }
}

function validPoint(value: unknown): value is Point {
  if (!value || typeof value !== 'object') return false;
  const point = value as Record<string, unknown>;
  return typeof point.latitude === 'number' && Number.isFinite(point.latitude)
    && Math.abs(point.latitude) <= 90
    && typeof point.longitude === 'number' && Number.isFinite(point.longitude)
    && Math.abs(point.longitude) <= 180;
}

function validateRoutingBaseUrl(value: string): URL {
  const url = new URL(value);
  if (url.protocol !== 'https:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
    throw new Error('routing_base_url_must_use_https');
  }
  return url;
}

async function routeBetween(env: Env, from: Point, to: Point) {
  validateRoutingBaseUrl(env.ROUTING_BASE_URL);
  if (!env.ROUTING_API_KEY) throw new Error("geoapify_api_key_not_configured");
  const url = new URL(`${env.ROUTING_BASE_URL.replace(/\/$/, "")}/routing`);
  url.searchParams.set("waypoints", `${from.latitude},${from.longitude}|${to.latitude},${to.longitude}`);
  url.searchParams.set("mode", "drive");
  url.searchParams.set("format", "json");
  url.searchParams.set("apiKey", env.ROUTING_API_KEY);
  const response = await fetch(url.toString(), {
    headers: { accept: "application/json" }, signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`geoapify_routing_http_${response.status}`);
  const data = await response.json() as { results?: Array<{ distance: number; time: number }> };
  const route = data.results?.[0];
  if (!route || !Number.isFinite(route.distance) || !Number.isFinite(route.time)
    || route.distance < 0 || route.time < 0) throw new Error("geoapify_no_valid_road_route");
  return { distance: Math.ceil(route.distance), duration: Math.ceil(route.time) };
}

async function rankCandidatesByRoadEta(env: Env, candidates: DriverCandidate[], pickup: Point) {
  const ranked: Array<{ driver: DriverCandidate; distance: number; duration: number }> = [];
  for (const driver of candidates ?? []) {
    try {
      const route = await routeBetween(env,
        { latitude: driver.latitude, longitude: driver.longitude }, pickup);
      ranked.push({ driver, distance: route.distance, duration: route.duration });
    } catch (error) {
      console.warn('dispatch_route_candidate_failed', driver.driver_id,
        error instanceof Error ? error.message : 'unknown_error');
    }
  }
  return ranked.sort((a, b) => a.duration - b.duration || a.distance - b.distance);
}

async function runRestaurantDispatch(env: Env): Promise<Record<string, number>> {
  const serviceToken = env.SUPABASE_SERVICE_ROLE_KEY;
  const result = { ordersChecked: 0, offersSent: 0, deferred: 0, errors: 0 };
  const due = await supabaseRpc<StandardOrder[]>(env, 'dispatch_get_due_orders', { p_limit: 25 }, serviceToken, true);
  for (const order of due ?? []) {
    result.ordersChecked += 1;
    try {
      const candidates = await supabaseRpc<DriverCandidate[]>(env, 'dispatch_get_candidates', {
        p_order_id: order.order_id, p_max_location_age_seconds: 180, p_limit: 50, p_exclude_tried: true,
      }, serviceToken, true);
      const ranked = await rankCandidatesByRoadEta(env, candidates ?? [], {
        latitude: order.pickup_latitude, longitude: order.pickup_longitude,
      });
      let offered = false;
      for (const candidate of ranked) {
        const offer = await supabaseRpc<{ ok: boolean; reason?: string }>(env, 'dispatch_offer_driver', {
          p_order_id: order.order_id, p_driver_id: candidate.driver.driver_id,
          p_eta_seconds: candidate.duration, p_route_distance_meters: candidate.distance,
          p_response_window_seconds: 45, p_location_max_age_seconds: 180,
        }, serviceToken, true);
        if (offer?.ok) { offered = true; result.offersSent += 1; break; }
      }
      if (!offered) {
        await supabaseRpc(env, 'dispatch_defer_order', {
          p_order_id: order.order_id,
          p_reason: ranked.length ? 'no_valid_driver_offer' : ((candidates?.length ?? 0) ? 'no_valid_road_route' : 'no_eligible_driver'),
          p_retry_seconds: 60, p_cycle_exhausted: (candidates?.length ?? 0) > 0 && ranked.length === 0,
        }, serviceToken, true);
        result.deferred += 1;
      }
    } catch (error) {
      result.errors += 1;
      console.error('restaurant_dispatch_order_failed', order.order_id,
        error instanceof Error ? error.message : 'unknown_error');
    }
  }
  return result;
}

async function runDirectDispatch(env: Env): Promise<Record<string, number>> {
  if (!env.SUPABASE_SERVICE_ROLE_KEY || !env.SUPABASE_URL || !env.ROUTING_BASE_URL) {
    throw new Error('direct_dispatch_worker_configuration_missing');
  }
  const serviceToken = env.SUPABASE_SERVICE_ROLE_KEY;
  const result = { expiredOffers: 0, ordersChecked: 0, offersSent: 0, deferred: 0, errors: 0 };

  const due = await supabaseRpc<DirectOrder[]>(env, 'dispatch_get_due_direct_orders', { p_limit: 25 }, serviceToken, true);

  for (const order of due ?? []) {
    result.ordersChecked += 1;
    try {
      const candidates = await supabaseRpc<DriverCandidate[]>(env, 'dispatch_get_direct_driver_candidates', {
        p_order_id: order.order_id,
        p_limit: 20,
      }, serviceToken, true);

      let offered = false;
      const ranked = await rankCandidatesByRoadEta(env, candidates ?? [], {
        latitude: order.pickup_latitude, longitude: order.pickup_longitude,
      });
      for (const candidate of ranked) {
        const offer = await supabaseRpc<{ ok: boolean; reason?: string }>(env, 'dispatch_offer_direct_driver', {
          p_order_id: order.order_id,
          p_driver_id: candidate.driver.driver_id,
          p_eta_seconds: candidate.duration,
          p_route_distance_meters: candidate.distance,
          p_response_window_seconds: 45,
          p_location_max_age_seconds: 180,
        }, serviceToken, true);
        if (offer?.ok) {
          offered = true;
          result.offersSent += 1;
          break;
        }
      }

      if (!offered) {
        await supabaseRpc(env, 'dispatch_defer_direct_order', {
          p_order_id: order.order_id,
          p_reason: (candidates?.length ?? 0) ? 'no_valid_driver_route_or_offer' : 'no_eligible_driver',
        }, serviceToken, true);
        result.deferred += 1;
      }
    } catch (error) {
      result.errors += 1;
      console.error('direct_dispatch_order_failed', order.order_id,
        error instanceof Error ? error.message : 'unknown_error');
      // Leave the database queue state untouched if its read/offer/defer operation failed.
      // The job can be picked up on the next Cron cycle without inventing a state change.
    }
  }
  return result;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get('origin') || '';
    const origins = allowedOrigins(env);
    if (origin && !origins.includes(origin)) return json({ error: 'Origin not allowed' }, 403);
    const cors = origin ? corsHeaders(origin) : {};

    if (request.method === 'OPTIONS') {
      if (!origin || !origins.includes(origin)) return json({ error: 'Origin not allowed' }, 403);
      return new Response(null, { status: 204, headers: cors });
    }

    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/health') {
      return json({
        ok: true,
        service: 'menugo-delivery-dispatch',
        environment: env.APP_ENV || 'unspecified',
        configured: {
          supabase: Boolean(env.SUPABASE_URL && env.SUPABASE_ANON_KEY && env.SUPABASE_SERVICE_ROLE_KEY),
          routing: Boolean(env.ROUTING_BASE_URL),
          cors: origins.length > 0,
        },
      }, 200, cors);
    }

    if (request.method !== 'POST' || url.pathname !== '/delivery/direct-quote') {
      return json({ error: 'Not found' }, 404, cors);
    }

    if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY || !env.SUPABASE_SERVICE_ROLE_KEY || !env.ROUTING_BASE_URL) {
      return json({ error: 'Direct delivery service is not configured' }, 503, cors);
    }

    const authorization = request.headers.get('authorization') || '';
    const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
    const token = tokenMatch?.[1]?.trim();
    if (!token) return json({ error: 'Authentication required' }, 401, cors);

    try {
      const userResponse = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/auth/v1/user`, {
        headers: { apikey: env.SUPABASE_ANON_KEY, authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(12_000),
      });
      if (!userResponse.ok) return json({ error: 'Invalid session' }, 401, cors);
      const user = await userResponse.json() as { id?: string };
      if (!user.id) return json({ error: 'Invalid session' }, 401, cors);

      const body = await request.json().catch(() => null) as Record<string, unknown> | null;
      if (!body || !validPoint(body.pickup) || !validPoint(body.dropoff)) {
        return json({ error: 'حدد موقعي الاستلام والتسليم بإحداثيات صحيحة على الخريطة.' }, 400, cors);
      }
      const pickup = body.pickup;
      const dropoff = body.dropoff;

      const inputs = await supabaseRpc<QuoteInputs[]>(env, 'get_customer_direct_delivery_quote_inputs', {
        p_pickup_latitude: pickup.latitude,
        p_pickup_longitude: pickup.longitude,
        p_dropoff_latitude: dropoff.latitude,
        p_dropoff_longitude: dropoff.longitude,
      }, token);
      const pricing = inputs?.[0];
      if (!pricing || pricing.customer_id !== user.id) {
        return json({ error: 'لا توجد منطقة تسعير مفعّلة تغطي موقعي الاستلام والتسليم.' }, 422, cors);
      }

      const route = await routeBetween(env, pickup, dropoff);
      const baseUrl = validateRoutingBaseUrl(env.ROUTING_BASE_URL);
      const saved = await supabaseRpc<Array<{
        quote_id: string;
        distance_meters: number;
        duration_seconds: number;
        delivery_fee_syp: number;
        service_fee_syp: number;
        provider: string;
        expires_at: string;
      }>>(env, 'save_direct_delivery_route_quote', {
        p_customer_id: user.id,
        p_zone_id: pricing.zone_id,
        p_pricing_rule_id: pricing.pricing_rule_id,
        p_distance_meters: route.distance,
        p_duration_seconds: route.duration,
        p_provider: baseUrl.hostname,
        p_pickup_latitude: pickup.latitude,
        p_pickup_longitude: pickup.longitude,
        p_dropoff_latitude: dropoff.latitude,
        p_dropoff_longitude: dropoff.longitude,
      }, token, true);

      const quote = saved?.[0];
      if (!quote) return json({ error: 'تعذر حفظ عرض أجرة التوصيل.' }, 502, cors);
      const baseDeliveryFee = Number(quote.delivery_fee_syp);
      const serviceFee = Number(quote.service_fee_syp);
      const areaFee = Number(pricing.area_fee_syp ?? 0);
      const deliveryFee = baseDeliveryFee + areaFee;
      const total = deliveryFee + serviceFee;
      if (![baseDeliveryFee, serviceFee, areaFee, deliveryFee, total].every(Number.isSafeInteger)
        || [baseDeliveryFee, serviceFee, areaFee, deliveryFee, total].some(value => value < 0)) {
        return json({ error: 'تعذر التحقق من قيم أجرة التوصيل.' }, 422, cors);
      }

      return json({
        ...quote,
        distance_meters: route.distance,
        duration_seconds: route.duration,
        delivery_fee_syp: deliveryFee,
        area_fee_syp: areaFee,
        service_fee_syp: serviceFee,
        total_delivery_charges_syp: total,
        currency: 'SYP',
      }, 200, { ...cors, 'cache-control': 'no-store' });
    } catch (error) {
      console.error('direct_delivery_quote_failed', error instanceof Error ? error.message : 'unknown_error');
      return json({ error: 'تعذر حساب أجرة الدليفري المباشر حالياً. حاول مجدداً.' }, 502, cors);
    }
  },

  scheduled(_controller: unknown, env: Env, context: { waitUntil: (promise: Promise<unknown>) => void }) {
    if (env.SCHEDULED_JOBS_ENABLED !== 'true') {
      console.log('scheduled_jobs_paused');
      return;
    }
    context.waitUntil((async () => {
      const expiredOffers = await supabaseRpc<number>(env, 'dispatch_expire_offers', {}, env.SUPABASE_SERVICE_ROLE_KEY, true);
      const [restaurant, direct] = await Promise.all([runRestaurantDispatch(env), runDirectDispatch(env)]);
      console.log('delivery_dispatch_cycle_completed', JSON.stringify({ expiredOffers, restaurant, direct }));
    })().catch((error) => {
      console.error('delivery_dispatch_cycle_failed', error instanceof Error ? error.message : 'unknown_error');
    }));
  },
};
