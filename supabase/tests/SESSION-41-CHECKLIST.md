# Session 41 — API and Cloudflare Worker integration checklist

## Customer build configuration
- [ ] Set `VITE_RESTAURANT_DELIVERY_API_URL` to the deployed `services/api` Worker base URL.
- [ ] Set `VITE_DIRECT_DELIVERY_API_URL` to the deployed `workers/delivery-api` Worker base URL.
- [ ] Rebuild and publish the customer web app after changing Vite variables.
- [ ] Confirm no legacy `VITE_DELIVERY_API_URL` value is being relied upon.

## Worker configuration and deployment
- [ ] Replace the placeholder `CORS_ORIGIN` with the exact customer-site origin(s) in both Wrangler configs.
- [ ] Replace the placeholder `ROUTING_BASE_URL` with the production HTTPS routing-provider URL in both Wrangler configs.
- [ ] Set each Worker's Supabase URL, anon key and service-role key as encrypted Cloudflare secrets.
- [ ] Set `ROUTING_API_KEY` as an encrypted secret only if the routing provider requires it.
- [ ] Configure optional notification provider secrets only for channels that have been tested and approved.
- [ ] Deploy `services/api` and `workers/delivery-api` independently using their own Wrangler configs.
- [ ] Confirm each Worker's `GET /health` response and environment label.

## Routing and CORS
- [ ] From the production customer origin, preflight `POST /delivery/quote` and confirm success.
- [ ] From the production customer origin, preflight `POST /delivery/direct-quote` and confirm success.
- [ ] From an unapproved origin, confirm both Workers reject preflight and do not emit an allow-origin header for that origin.
- [ ] Confirm `POST /delivery/quote` reaches only `services/api`.
- [ ] Confirm `POST /delivery/direct-quote` reaches only `workers/delivery-api`.
- [ ] Confirm each route rejects missing/expired customer sessions.
- [ ] Confirm direct quote rejects latitude outside -90..90 and longitude outside -180..180.
- [ ] Confirm both routes reject invalid/no road route and never fall back to straight-line distance.
- [ ] Confirm quote responses are not cached by browsers or intermediate caches.

## Cron and dispatch
- [ ] Confirm `services/api` Cron runs restaurant dispatch, operational notification queue, advertising campaign distribution and advertising Push.
- [ ] Confirm direct-delivery Worker Cron runs direct-order dispatch.
- [ ] Verify the two Cron tasks do not create duplicate offers for the same order/driver.
- [ ] Test direct dispatch with a test customer and test driver having a fresh location in the applicable service zone.
- [ ] Test no-eligible-driver and invalid-route cases; verify the direct order is deferred according to the configured retry behavior.
- [ ] Confirm scheduled task failures appear in Cloudflare Worker logs without exposing secret values or provider credentials.

## Release acceptance
- [ ] Complete the above checks in staging before production.
- [ ] Retain the deployed Worker version IDs and the tested customer-web build identifier.
- [ ] Do not mark the integration production-ready until Supabase RPC, road routing, CORS, both quote routes and both Cron flows pass live staging tests.
