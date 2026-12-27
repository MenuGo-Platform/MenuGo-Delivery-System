
import { Webhook } from 'https://esm.sh/standardwebhooks@1.0.0'

const corsHeaders = {
  'content-type': 'application/json',
}

const TEXTBEE_DEVICE_ID = '6b1b00f2fe7f17dbc81e1b6f'

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response(
      JSON.stringify({ error: { message: 'Method not allowed' } }),
      {
        status: 405,
        headers: corsHeaders,
      },
    )
  }

  const hookSecret = Deno.env.get('SEND_SMS_HOOK_SECRET')
  const textbeeApiKey = Deno.env.get('TEXTBEE_API_KEY')

  if (!hookSecret || !textbeeApiKey) {
    return new Response(
      JSON.stringify({
        error: { message: 'SMS provider is not configured' },
      }),
      {
        status: 500,
        headers: corsHeaders,
      },
    )
  }

  try {
    const payload = await req.text()
    const secret = hookSecret.replace(/^v1,whsec_/, '')
    const webhook = new Webhook(secret)

    const event = webhook.verify(
      payload,
      Object.fromEntries(req.headers),
    ) as {
      user?: { phone?: string }
      sms?: { otp?: string; [key: string]: unknown }
    }

    const phone = event.user?.phone
    const otp = event.sms?.otp

    if (!phone || !otp) {
      return new Response(
        JSON.stringify({
          error: { message: 'Phone number or OTP is missing' },
        }),
        {
          status: 400,
          headers: corsHeaders,
        },
      )
    }

    const smsResponse = await fetch(
      'https://api.textbee.dev/api/v1/gateway/send-sms',
      {
        method: 'POST',
        headers: {
          'x-api-key': textbeeApiKey,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          deviceId: TEXTBEE_DEVICE_ID,
          recipients: [phone],
          message: `رمز التحقق الخاص بك في MenuGo هو: ${otp}`,
        }),
        signal: AbortSignal.timeout(12000),
      },
    )

    const responseText = await smsResponse.text()

    if (!smsResponse.ok) {
      console.error(
        'TextBee rejected SMS:',
        smsResponse.status,
        responseText,
      )

      return new Response(
        JSON.stringify({
          error: {
            message: `SMS provider failed with status ${smsResponse.status}`,
          },
        }),
        {
          status: 502,
          headers: corsHeaders,
        },
      )
    }

    return new Response('{}', {
      status: 200,
      headers: corsHeaders,
    })
  } catch (error) {
    console.error('Send SMS hook failed:', error)

    return new Response(
      JSON.stringify({
        error: {
          message:
            error instanceof Error
              ? error.message
              : 'Unable to send SMS',
        },
      }),
      {
        status: 500,
        headers: corsHeaders,
      },
    )
  }
})
