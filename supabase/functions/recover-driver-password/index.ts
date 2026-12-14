import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
}
const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders })

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  const url = Deno.env.get('SUPABASE_URL')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !serviceKey) return json({ error: 'Recovery service is not configured' }, 500)
  try {
    const body = await req.json()
    const phone = String(body.phone ?? '').trim()
    const secret = String(body.recoverySecret ?? '')
    const newPassword = String(body.newPassword ?? '')
    if (!/^\+[1-9]\d{7,14}$/.test(phone) || secret.length < 8 || newPassword.length < 8) {
      return json({ error: 'تحقق من رقم الهاتف والرمز وكلمة المرور الجديدة.' }, 400)
    }
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
    const { data: userId, error: verifyError } = await admin.rpc('verify_driver_recovery_secret', {
      p_phone: phone, p_secret: secret,
    })
    if (verifyError) return json({ error: 'تعذر التحقق من طلب الاستعادة.' }, 500)
    if (!userId) return json({ error: 'تعذر التحقق من بيانات الاستعادة. تحقق من المعلومات أو حاول لاحقاً.' }, 400)
    const { error: updateError } = await admin.auth.admin.updateUserById(userId, { password: newPassword })
    if (updateError) return json({ error: 'تعذر تحديث كلمة المرور.' }, 500)
    return json({ ok: true, message: 'تم تحديث كلمة المرور. يمكنك تسجيل الدخول الآن.' })
  } catch {
    return json({ error: 'طلب غير صالح.' }, 400)
  }
})
