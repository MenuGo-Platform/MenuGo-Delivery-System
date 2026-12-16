# Direct-delivery Cloudflare Worker

This Worker is intentionally separate from `services/api` because it owns the direct-delivery quote route and the direct-order dispatch Cron. Its Wrangler configuration is at this project root (`workers/delivery-api/wrangler.toml`); keeping it beside `src/` ensures `main = "src/index.ts"` resolves correctly.

## Routes and scheduled work

- `GET /health`: non-secret deployment/configuration status.
- `POST /delivery/direct-quote`: authenticates the customer, validates pickup/drop-off coordinates and service-zone pricing, obtains a road route, and persists a short-lived quote.
- Cron every minute: expires outstanding offers and processes both restaurant delivery and direct-delivery dispatch queues. For each order it obtains road-route ETAs for eligible drivers, ranks candidates by shortest driving ETA (then route distance), and offers the task to one driver at a time. If no valid route/offer is available, it defers the order for a bounded retry; it never substitutes straight-line distance.

The restaurant quote route `POST /delivery/quote` is served by `services/api`, not by this Worker. The customer app therefore requires two separate base URLs:

- `VITE_RESTAURANT_DELIVERY_API_URL` → the `services/api` Worker URL.
- `VITE_DIRECT_DELIVERY_API_URL` → this direct-delivery Worker URL.

Do not point both variables at this Worker or at `services/api` unless Cloudflare routing rules explicitly route each path to its correct Worker.

## Configuration

Edit `wrangler.toml` before deployment:

- `CORS_ORIGIN`: exact customer-app origin(s), separated by commas. Wildcards are rejected.
- `ROUTING_BASE_URL`: HTTPS base URL of the OSRM-compatible routing provider.
- `APP_ENV`: descriptive environment label.

Store these as encrypted Worker secrets, never in Vite/Expo variables or source control:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `ROUTING_API_KEY` (only if the routing provider requires it)

The service-role key is used only by this server-side Worker. It is never returned to the browser. The quote route authenticates the user's access token and uses customer-scoped RPC context before persisting the quote.

## Deploy

From the repository root, use the Wrangler executable supplied by the API service package:

```bash
pnpm --filter @delivery/api exec wrangler deploy --config ../../workers/delivery-api/wrangler.toml
```

Set secrets against the same config:

```bash
pnpm --filter @delivery/api exec wrangler secret put SUPABASE_URL --config ../../workers/delivery-api/wrangler.toml
pnpm --filter @delivery/api exec wrangler secret put SUPABASE_ANON_KEY --config ../../workers/delivery-api/wrangler.toml
pnpm --filter @delivery/api exec wrangler secret put SUPABASE_SERVICE_ROLE_KEY --config ../../workers/delivery-api/wrangler.toml
# Only when required by your routing provider:
pnpm --filter @delivery/api exec wrangler secret put ROUTING_API_KEY --config ../../workers/delivery-api/wrangler.toml
```

After deployment, verify `GET /health`, then test the quote route using an authenticated test customer and a route inside an enabled service zone. Verify direct-order dispatch separately using a test driver and the Cron logs.

Never treat a successful `/health` response as proof that Supabase RPC, road routing, pricing, or live driver dispatch have passed end-to-end tests.
