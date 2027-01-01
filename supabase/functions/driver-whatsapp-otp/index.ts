import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const SCRIWO_BASE_URL = "https://app.scriwo.com/api/otp";
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}
function b64u(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function unb64u(s: string): Uint8Array {
  const x = s.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(x + "=".repeat((4 - x.length % 4) % 4));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}
async function getKey(secret: string): Promise<CryptoKey> {
  const material = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("MenuGo:driver-whatsapp-otp:v2:" + secret));
  return crypto.subtle.importKey("raw", material, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
async function sign(payload: Record<string, unknown>, key: CryptoKey): Promise<string> {
  const body = b64u(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)));
  return body + "." + b64u(sig);
}
async function readToken(token: string, key: CryptoKey): Promise<Record<string, unknown> | null> {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  try {
    if (!await crypto.subtle.verify("HMAC", key, unb64u(parts[1]), new TextEncoder().encode(parts[0]))) return null;
    const value = JSON.parse(new TextDecoder().decode(unb64u(parts[0])));
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch { return null; }
}
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const scriwoSecret = Deno.env.get("SCRIWO_OTP_SECRET_KEY");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!scriwoSecret || !supabaseUrl || !serviceKey) {
    console.error("Missing required server configuration");
    return json({ error: "Server configuration is incomplete" }, 503);
  }

  const key = await getKey(scriwoSecret);
  const apiHeaders = { apikey: serviceKey, Authorization: "Bearer " + serviceKey, "Content-Type": "application/json" };
  async function db(path: string, init: RequestInit = {}) {
    const response = await fetch(supabaseUrl + path, { ...init, headers: { ...apiHeaders, ...(init.headers || {}) }, signal: AbortSignal.timeout(12000) });
    const text = await response.text();
    let data: any = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!response.ok) {
      const errorCode = data && typeof data === "object" && "code" in data ? data.code : "unknown";
      console.error("Supabase REST error", response.status, errorCode);
      throw new Error("Database operation failed");
    }
    return data;
  }
  async function consumeProof(payload: Record<string, unknown>) {
    if (typeof payload.session_id !== "string" || typeof payload.phone !== "string" ||
        typeof payload.purpose !== "string" || typeof payload.exp !== "number" ||
        payload.exp < Math.floor(Date.now() / 1000)) return false;
    const now = new Date().toISOString();
    const rows = await db("/rest/v1/driver_whatsapp_otp_sessions?id=eq." + encodeURIComponent(payload.session_id) +
      "&phone=eq." + encodeURIComponent(payload.phone) + "&purpose=eq." + encodeURIComponent(payload.purpose) +
      "&status=eq.verified&expires_at=gt." + encodeURIComponent(now) + "&select=id", {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ status: "consumed", consumed_at: now }),
      });
    return Array.isArray(rows) && rows.length === 1;
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return json({ error: "Invalid request" }, 400);
    body = parsed as Record<string, unknown>;
  } catch { return json({ error: "Invalid JSON body" }, 400); }

  const action = body.action;
  try {
    if (action === "send") {
      const phone = typeof body.phone === "string" ? body.phone.trim() : "";
      const purpose = body.purpose === "password_recovery" ? "password_recovery" : "driver_registration";
      if (!/^\+[1-9]\d{7,14}$/.test(phone)) return json({ error: "Phone must use international E.164 format" }, 400);

      const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for") || "").split(",")[0].trim().slice(0, 64) || null;
      const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
      const recent = await db("/rest/v1/driver_whatsapp_otp_sessions?phone=eq." + encodeURIComponent(phone) +
        "&purpose=eq." + purpose + "&created_at=gte." + encodeURIComponent(since) + "&select=id");
      if (Array.isArray(recent) && recent.length >= 3) return json({ error: "Too many codes requested. Try again later." }, 429);
      if (ip) {
        const byIp = await db("/rest/v1/driver_whatsapp_otp_sessions?request_ip=eq." + encodeURIComponent(ip) +
          "&created_at=gte." + encodeURIComponent(since) + "&select=id");
        if (Array.isArray(byIp) && byIp.length >= 15) return json({ error: "Too many requests. Try again later." }, 429);
      }

      const response = await fetch(SCRIWO_BASE_URL + "/send", {
        method: "POST",
        headers: { Authorization: "Bearer " + scriwoSecret, "Content-Type": "application/json" },
        body: JSON.stringify({ phone }),
        signal: AbortSignal.timeout(15000),
      });
      const responseText = await response.text();
      let result: any = {};
      try {
        result = responseText ? JSON.parse(responseText) : {};
      } catch {
        result = {};
      }
      const providerRequestId =
        typeof result?.id === "string" ? result.id :
        typeof result?.sent?.id === "string" ? result.sent.id : null;
      if (!response.ok || !providerRequestId) {
        const providerMessage = [result?.error, result?.message, result?.detail]
          .filter((value): value is string => typeof value === "string")
          .join(" | ") || (typeof result === "object" && Object.keys(result).length === 0 ? responseText : "");
        const safeProviderMessage = providerMessage
          .replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]")
          .replace(/((?:api[_-]?key|token|secret)[=: ]+)[^\s,;"]+/gi, "$1[REDACTED]")
          .replace(/\+?[1-9]\d{7,14}/g, "[PHONE REDACTED]")
          .replace(/\b\d{4,8}\b/g, "[CODE REDACTED]")
          .slice(0, 500);
        console.error("Scriwo send failed", response.status, safeProviderMessage || "missing_request_id");
        return json({ error: response.status === 429 ? "Scriwo rate limit reached. Wait before requesting another code." : "WhatsApp OTP could not be sent" }, response.status === 429 ? 429 : 502);
      }
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
      const rows = await db("/rest/v1/driver_whatsapp_otp_sessions", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ phone, purpose, provider_request_id: providerRequestId, request_ip: ip, expires_at: expiresAt }),
      });
      if (!Array.isArray(rows) || !rows[0]?.id) return json({ error: "Could not create verification session" }, 500);
      return json({ sent: true, session_id: rows[0].id, expires_in: 600 });
    }

    if (action === "verify") {
      const sessionId = typeof body.session_id === "string" ? body.session_id : "";
      const code = typeof body.code === "string" ? body.code.trim() : "";
      if (!sessionId || !/^\d{4,8}$/.test(code)) return json({ error: "Session and valid code are required" }, 400);
      const rows = await db("/rest/v1/driver_whatsapp_otp_sessions?id=eq." + encodeURIComponent(sessionId) + "&select=id,phone,purpose,provider_request_id,status,attempts,expires_at");
      const session = Array.isArray(rows) ? rows[0] : null;
      if (!session || session.status !== "pending" || new Date(session.expires_at).getTime() <= Date.now() || session.attempts >= 5) {
        return json({ error: "Verification session is invalid or expired. Request a new code." }, 400);
      }
      await db("/rest/v1/driver_whatsapp_otp_sessions?id=eq." + encodeURIComponent(sessionId) + "&status=eq.pending", {
        method: "PATCH", body: JSON.stringify({ attempts: session.attempts + 1 }),
      });
      const response = await fetch(SCRIWO_BASE_URL + "/verify", {
        method: "POST",
        headers: { Authorization: "Bearer " + scriwoSecret, "Content-Type": "application/json" },
        body: JSON.stringify({ id: session.provider_request_id, code }),
        signal: AbortSignal.timeout(15000),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) return json({ error: "WhatsApp verification service failed" }, 502);
      if (result?.valid !== true) return json({ verified: false, reason: typeof result?.reason === "string" ? result.reason : "invalid_code" }, 400);

      const now = new Date().toISOString();
      const updated = await db("/rest/v1/driver_whatsapp_otp_sessions?id=eq." + encodeURIComponent(sessionId) + "&status=eq.pending&expires_at=gt." + encodeURIComponent(now), {
        method: "PATCH", headers: { Prefer: "return=representation" },
        body: JSON.stringify({ status: "verified", verified_at: now }),
      });
      if (!Array.isArray(updated) || updated.length !== 1) return json({ error: "Verification session already used or expired" }, 409);
      const proof = await sign({ purpose: session.purpose, phone: session.phone, session_id: session.id, exp: Math.floor(Date.now() / 1000) + 10 * 60 }, key);
      return json({ verified: true, phone: session.phone, proof, proof_expires_in: 600 });
    }

    if (action === "register") {
      const proof = typeof body.proof === "string" ? body.proof : "";
      const payload = await readToken(proof, key);
      const phone = typeof body.phone === "string" ? body.phone.trim() : "";
      const fullName = typeof body.full_name === "string" ? body.full_name.trim() : "";
      const governorate = typeof body.governorate === "string" ? body.governorate.trim() : "";
      const city = typeof body.city === "string" ? body.city.trim() : "";
      const vehicleType = typeof body.vehicle_type === "string" ? body.vehicle_type.trim() : "";
      const vehiclePlateNumber = typeof body.vehicle_plate_number === "string" ? body.vehicle_plate_number.trim() : "";
// Versioned deployment marker: driver applications require vehicle model and color.
      const vehicleModel = typeof body.vehicle_model === "string" ? body.vehicle_model.trim() : "";
      const vehicleColor = typeof body.vehicle_color === "string" ? body.vehicle_color.trim() : "";
      const password = typeof body.password === "string" ? body.password : "";
      const validVehicleTypes = new Set(["bicycle", "motorcycle", "car", "van", "other"]);
      if (!payload || payload.purpose !== "driver_registration" || payload.phone !== phone ||
          !/^\+[1-9]\d{7,14}$/.test(phone) || fullName.length < 2 || fullName.length > 120 ||
          governorate.length < 2 || governorate.length > 100 || city.length < 2 || city.length > 100 || password.length < 8 ||
          !validVehicleTypes.has(vehicleType) || vehiclePlateNumber.length < 1 || vehiclePlateNumber.length > 40 ||
          vehicleModel.length < 1 || vehicleModel.length > 100 || vehicleColor.length < 1 || vehicleColor.length > 60) {
        return json({ error: "Verified phone, personal details, vehicle type, plate, model and color are required" }, 400);
      }
      const governorateRows = await db("/rest/v1/governorates?select=name_ar&name_ar=eq." + encodeURIComponent(governorate) + "&is_active=eq.true", { method: "GET" });
      if (!Array.isArray(governorateRows) || governorateRows.length !== 1) {
        return json({ error: "Please choose an active governorate from the list" }, 400);
      }
      if (!await consumeProof(payload)) return json({ error: "Phone verification proof has already been used or expired" }, 409);

      const email = typeof body.email === "string" && body.email.trim() ? body.email.trim().toLowerCase() : undefined;
      const createResponse = await fetch(supabaseUrl + "/auth/v1/admin/users", {
        method: "POST", headers: apiHeaders,
        body: JSON.stringify({ phone, phone_confirm: true, password, ...(email ? { email } : {}), user_metadata: { full_name: fullName, account_type: "driver" } }),
        signal: AbortSignal.timeout(15000),
      });
      const created = await createResponse.json().catch(() => ({}));
      if (!createResponse.ok || !created?.id) {
        console.error("Auth driver registration failed", createResponse.status);
        return json({ error: createResponse.status === 422 ? "This phone number is already registered" : "Could not create driver account" }, createResponse.status === 422 ? 409 : 502);
      }
      const application = {
        user_id: created.id, full_name: fullName, phone, governorate, city,
        ...(email ? { email } : {}),
        ...(typeof body.experience_notes === "string" ? { experience_notes: body.experience_notes.slice(0, 2000) } : {}),
        vehicle_type: vehicleType,
        vehicle_plate_number: vehiclePlateNumber,
        vehicle_model: vehicleModel,
        vehicle_color: vehicleColor,
      };
      try {
        await db("/rest/v1/driver_applications", {
          method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify(application),
        });
      } catch {
        await fetch(supabaseUrl + "/auth/v1/admin/users/" + created.id, { method: "DELETE", headers: apiHeaders, signal: AbortSignal.timeout(10000) }).catch(() => null);
        return json({ error: "Could not save driver application. Please request a new verification code and try again." }, 500);
      }
      return json({ registered: true, user_id: created.id, application_status: "pending" }, 201);
    }

    if (action === "reset_password") {
      const proof = typeof body.proof === "string" ? body.proof : "";
      const newPassword = typeof body.new_password === "string" ? body.new_password : "";
      const payload = await readToken(proof, key);
      if (!payload || payload.purpose !== "password_recovery" || newPassword.length < 8) {
        return json({ error: "A valid phone verification and password of at least 8 characters are required" }, 400);
      }
      if (!await consumeProof(payload)) return json({ error: "Phone verification proof has already been used or expired" }, 409);
      const matches = await db("/rest/v1/rpc/lookup_auth_user_id_by_phone", {
        method: "POST", body: JSON.stringify({ p_phone: payload.phone }),
      });
      if (typeof matches !== "string" || !matches) return json({ reset: true, message: "If the account exists, the password has been updated." });
      const updateResponse = await fetch(supabaseUrl + "/auth/v1/admin/users/" + matches, {
        method: "PUT", headers: apiHeaders, body: JSON.stringify({ password: newPassword }),
        signal: AbortSignal.timeout(15000),
      });
      if (!updateResponse.ok) {
        console.error("Password update failed", updateResponse.status);
        return json({ error: "Could not update password. Please try again." }, 502);
      }
      return json({ reset: true });
    }

    return json({ error: "Unsupported action. Use send, verify, register or reset_password." }, 400);
  } catch (error) {
    console.error("driver-whatsapp-otp failed");
    return json({ error: "Unexpected server error" }, 500);
  }
});