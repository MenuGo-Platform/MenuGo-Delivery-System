# Delivery Management API Worker

This Worker owns restaurant delivery quotes, restaurant-order dispatch, operational notifications, advertising campaigns, and the advertising Push queue.

## Routes and scheduled work

- `GET /health`: basic Worker health.
- `POST /delivery/quote`: authenticated restaurant-order delivery quote using the road-routing provider.
- `POST /internal/notifications/run`: protected manual notification queue trigger.
- `POST /internal/advertising/run`: protected manual advertising/Push queue trigger.
- `POST /internal/dispatch/run`: protected manual restaurant dispatch trigger.
- Cron every minute: restaurant dispatch, operational notifications, advertising campaigns, and advertising Push run independently. Failed scheduled tasks are logged by task name.

Direct-delivery quote/dispatch is served by the separate `workers/delivery-api` Worker.

## Configuration

Edit `wrangler.toml`:

- `CORS_ORIGIN`: exact browser origin(s), comma-separated, no wildcard.
- `ROUTING_BASE_URL`: HTTPS OSRM-compatible routing service base URL.
- `APP_ENV`: environment label.

Configure the following encrypted secrets as required by the application:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `ROUTING_API_KEY` (if the routing provider requires it)
- `DISPATCH_SECRET`
- `NOTIFICATION_WORKER_SECRET`
- Provider credentials for only the external notification channels actually enabled (Expo, Twilio, SendGrid, Meta WhatsApp, and Web Push VAPID keys).

Never place service-role keys, provider credentials, or VAPID private keys in `VITE_` or `EXPO_PUBLIC_` variables.

## Deploy

From the repository root:

```bash
pnpm --filter @delivery/api exec wrangler deploy
```

Set each secret with:

```bash
pnpm --filter @delivery/api exec wrangler secret put SUPABASE_URL
pnpm --filter @delivery/api exec wrangler secret put SUPABASE_ANON_KEY
pnpm --filter @delivery/api exec wrangler secret put SUPABASE_SERVICE_ROLE_KEY
pnpm --filter @delivery/api exec wrangler secret put DISPATCH_SECRET
pnpm --filter @delivery/api exec wrangler secret put NOTIFICATION_WORKER_SECRET
```

Add optional routing and provider secrets only when the corresponding integration is configured and verified.

## Customer web environment

Set `VITE_RESTAURANT_DELIVERY_API_URL` to this Worker's base URL. Set `VITE_DIRECT_DELIVERY_API_URL` to the separate direct-delivery Worker's base URL. Both values are public routing addresses; no secret belongs in the customer build.
