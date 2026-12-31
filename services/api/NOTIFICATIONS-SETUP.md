# إعداد عامل الإشعارات — Session 37

The Worker processes the external notification queue on the existing one-minute Cron Trigger. In-app notifications do not depend on this Worker.

## Required Worker bindings/secrets

Existing bindings:
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

Session 37:
- `NOTIFICATION_WORKER_SECRET` — protects the optional manual endpoint `POST /internal/notifications/run`.
- Expo Push: `EXPO_ACCESS_TOKEN` is optional; the driver app must be built with `EXPO_PUBLIC_EAS_PROJECT_ID` and valid EAS push credentials.
- Twilio SMS: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM`.
- SendGrid: `SENDGRID_API_KEY`, `EMAIL_FROM`.
- Meta WhatsApp: `META_WHATSAPP_PHONE_NUMBER_ID`, `META_WHATSAPP_ACCESS_TOKEN`, `META_WHATSAPP_TEMPLATE_NAME`, `META_WHATSAPP_TEMPLATE_LANGUAGE`, `META_GRAPH_API_VERSION`.

Set values with `wrangler secret put SECRET_NAME` from this directory. Do not commit secrets or put them in a frontend `VITE_` / `EXPO_PUBLIC_` variable.

## Processing

- Cron: `* * * * *` from `wrangler.toml`.
- Batch size: 25 jobs per invocation.
- Attempts: at most five, with exponential retry delay.
- Claims use Postgres row locks and a five-minute lease.
- Provider error logs contain HTTP/provider error codes, not raw provider response bodies.
- The channel remains disabled until an administrator queues a test to their own verified destination, observes a successful provider acceptance, then marks the channel verified and enables it. For Push testing, register a company-controlled Expo test-device token to the administrator account first; test tokens are held in a separate test-device registry and do not reassign a driver/customer token.

`sent` means accepted by the provider API, not confirmed user-visible delivery. For Expo Push, tickets should be followed by receipt checks for production operations; a ticket alone is not proof that the device displayed the notification.


## Session 39 — advertising Push

The same scheduled Worker now expands due advertising campaigns and processes a separate advertising Push queue. The manager may also invoke `POST /internal/advertising/run` with `x-notification-secret` for a protected manual run.

Browser/PWA Web Push uses these additional Worker secrets:
- `WEB_PUSH_VAPID_PUBLIC_KEY` — paired public key; the client build receives the same public key as `VITE_WEB_PUSH_PUBLIC_KEY`.
- `WEB_PUSH_VAPID_PRIVATE_KEY` — private P-256 key; Worker secret only.
- `WEB_PUSH_VAPID_SUBJECT` — VAPID contact subject, usually a `mailto:` URI.

The Worker accepts only known push service endpoint hosts (Google FCM, Mozilla Push, Apple Push, and Windows Push). Marketing campaigns create in-app notifications for their selected customer audience. Website banners are exposed publicly only for campaigns whose audience is `all_customers` and whose owner/admin has enabled the public website option. Marketing campaigns do not use the operational SMS/email/WhatsApp delivery queue. Advertising Push is capped at three campaigns per customer in a rolling 24-hour period and requires explicit Push preference plus an active subscription.

A Push provider acceptance is not proof of display or read. The actual provider keys, database migration, scheduled Worker and device/browser delivery are not included as completed deployment tasks in the Session 39 source handoff.


## Session 40 — Driver background Push delivery

- Driver app uses the dedicated Android channel `driver-tasks` with high importance, default sound, and vibration.
- Incoming notifications are explicitly presented while the app is foregrounded; remote notification payloads carry the matching Android `channelId`, high priority, and a 24-hour TTL.
- Scheduled notification delivery is controlled independently by `SCHEDULED_NOTIFICATIONS_ENABLED`. It does not enable restaurant dispatch. Keep `SCHEDULED_JOBS_ENABLED=false` unless dispatch is separately approved.
- Do not enable the Push channel until an administrator-owned test device receives a real notification. Provider ticket acceptance alone is not proof of device display.
- The production Worker currently has no `EXPO_ACCESS_TOKEN` secret. Expo Push access tokens are optional for projects that do not enforce authenticated push sending; if the Expo project requires one, add it as a Worker secret, never as a client variable.
- A physical-device release APK and valid Android FCM credentials are required for real background delivery; Expo Go is not a valid Android remote-push test.
