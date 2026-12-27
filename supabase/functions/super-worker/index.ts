
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const OWNER_ID = Deno.env.get("OWNER_ID") ?? "";
const OWNER_EMAIL = Deno.env.get("OWNER_EMAIL") ?? "";
const OWNER_PHONE = Deno.env.get("OWNER_PHONE") ?? "";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers":
        "authorization, x-client-info, apikey, content-type, x-owner-setup-secret",
          "Access-Control-Allow-Methods": "POST, OPTIONS",
          };

          Deno.serve(async (req) => {
            if (req.method === "OPTIONS") {
                return new Response("ok", { headers: corsHeaders });
                  }

                    const respond = (data: object, status = 200) =>
                        new Response(JSON.stringify(data), {
                              status,
                                    headers: { ...corsHeaders, "Content-Type": "application/json" },
                                        });

                                          if (req.method !== "POST") {
                                              return respond({ error: "Method not allowed" }, 405);
                                                }

                                                  const setupSecret = Deno.env.get("OWNER_SETUP_SECRET");
                                                    const suppliedSecret = req.headers.get("x-owner-setup-secret");

                                                      if (!setupSecret || !suppliedSecret || suppliedSecret !== setupSecret) {
                                                          return respond({ error: "Unauthorized" }, 401);
                                                            }

                                                              const supabaseUrl = Deno.env.get("SUPABASE_URL");
                                                                const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

                                                                  if (!OWNER_ID || !OWNER_EMAIL || !OWNER_PHONE) {
  return respond({ error: "Owner setup is not configured" }, 500);
}

if (!supabaseUrl || !serviceKey) {
                                                                      return respond({ error: "Server configuration missing" }, 500);
                                                                        }

                                                                          const admin = createClient(supabaseUrl, serviceKey, {
                                                                              auth: {
                                                                                    autoRefreshToken: false,
                                                                                          persistSession: false,
                                                                                              },
                                                                                                });

                                                                                                  try {
                                                                                                      const { data: existing, error: getError } =
                                                                                                            await admin.auth.admin.getUserById(OWNER_ID);

                                                                                                                if (getError || !existing.user) {
                                                                                                                      return respond({ error: "Owner account not found" }, 404);
                                                                                                                          }

                                                                                                                              if (existing.user.email !== OWNER_EMAIL) {
                                                                                                                                    return respond({ error: "Owner email mismatch" }, 403);
                                                                                                                                        }

                                                                                                                                            const { data: updated, error: updateError } =
                                                                                                                                                  await admin.auth.admin.updateUserById(OWNER_ID, {
                                                                                                                                                          phone: OWNER_PHONE,
                                                                                                                                                                  phone_confirm: true,
                                                                                                                                                                        });

                                                                                                                                                                            if (updateError) {
                                                                                                                                                                                  return respond({ error: updateError.message }, 400);
                                                                                                                                                                                      }

                                                                                                                                                                                          const { error: profileError } = await admin
                                                                                                                                                                                                .from("profiles")
                                                                                                                                                                                                      .update({ phone: OWNER_PHONE })
                                                                                                                                                                                                            .eq("id", OWNER_ID);

                                                                                                                                                                                                                if (profileError) {
                                                                                                                                                                                                                      return respond({
                                                                                                                                                                                                                              success: true,
                                                                                                                                                                                                                                      auth_phone_updated: true,
                                                                                                                                                                                                                                              profile_updated: false,
                                                                                                                                                                                                                                                      warning: profileError.message,
                                                                                                                                                                                                                                                            });
                                                                                                                                                                                                                                                                }

                                                                                                                                                                                                                                                                    return respond({
                                                                                                                                                                                                                                                                          success: true,
                                                                                                                                                                                                                                                                                message: "Owner phone configured",
                                                                                                                                                                                                                                                                                      email: updated.user.email,
                                                                                                                                                                                                                                                                                            phone: updated.user.phone,
                                                                                                                                                                                                                                                                                                  phone_confirmed: updated.user.phone_confirmed_at !== null,
                                                                                                                                                                                                                                                                                                      });
                                                                                                                                                                                                                                                                                                        } catch {
                                                                                                                                                                                                                                                                                                            return respond({ error: "Unexpected server error" }, 500);
                                                                                                                                                                                                                                                                                                              }
                                                                                                                                                                                                                                                                                                              });