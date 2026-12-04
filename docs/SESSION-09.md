# Session 09 — Automatic driver dispatch

## Implemented

- Added a dispatch queue that is created automatically when a restaurant order reaches `ready`.
- The queue is visible to company staff through the admin operations screen. It shows order number, restaurant, dispatch state, attempt count, next retry time, and the last dispatch error.
- Candidate drivers must have an active profile, `approval_status = approved`, `availability_status = available`, a matching active service zone, a recent location fix (default maximum age: 180 seconds), and no active `offered` or `accepted` assignment.
- Added a foreground GPS heartbeat in the driver app while an approved driver is marked available. It requests foreground location permission and sends a location update every 30 seconds. It stops when the driver is no longer available or the app is not active. Background tracking remains Session 13.
- The Cloudflare Worker requests a road-routing duration/distance matrix and ranks drivers by the shortest road ETA, with road distance as a tie-breaker. It does not rank by straight-line distance and does not fall back to straight-line distance if routing fails.
- Exactly one driver receives an offer at a time. The offer has a 45-second response deadline. A rejection or expiration returns the order to the dispatch queue for the next eligible driver.
- A scheduled Worker run processes expired offers and due queue items every minute. A rejected offer is queued immediately and is picked up on the next scheduled run.
- Added atomic database checks and locks to prevent concurrent workers from creating multiple active offers for one order or assigning a busy driver.
- If no driver is eligible, the order remains visible in operations and is retried. Once all currently eligible drivers have been tried in a cycle, the next cycle resets after a bounded retry delay.
- Cancelled or failed orders are removed from the pending dispatch queue; any outstanding offer is cancelled.

## Database migration

Apply after Sessions 01–08:

`supabase/migrations/20261201000900_automatic_driver_dispatch.sql`

The migration adds:
- `delivery_dispatches` and its staff-read RLS policy.
- Automatic queue creation for ready orders.
- `dispatch_get_due_orders`, `dispatch_get_candidates`, `dispatch_offer_driver`, `dispatch_defer_order`, and `dispatch_expire_offers` service-role-only RPCs.
- `driver_record_dispatch_location` for authenticated approved drivers while available.
- Assignment/dispatch synchronization triggers.

All service-role dispatch RPCs are revoked from `anon` and `authenticated`. Driver location writes go through a trusted RPC and are accepted only for an approved driver whose availability is `available`.

## Routing and Cloudflare configuration

The API Worker requires these server-side values:

- `SUPABASE_URL` — Supabase project URL.
- `SUPABASE_SERVICE_ROLE_KEY` — Cloudflare Worker secret only; never expose it to web or mobile apps.
- `ROUTING_BASE_URL` — base URL for an OSRM-compatible routing service that implements `/table/v1/driving/...` and returns `durations` and `distances`.
- `ROUTING_API_KEY` — optional routing provider credential, if required.
- `DISPATCH_SECRET` — secret for the optional protected `POST /internal/dispatch/run` endpoint.

The Worker is scheduled once per minute through `wrangler.toml`. Configure the secrets in Cloudflare before deployment. No public/demo routing endpoint is selected as a production provider by default. If routing is not configured or fails, orders stay queued; the system never pretends that straight-line distance is a road ETA.

Example Cloudflare setup commands (run from `services/api`):

```bash
wrangler secret put SUPABASE_URL
wrangler secret put SUPABASE_SERVICE_ROLE_KEY
wrangler secret put ROUTING_BASE_URL
wrangler secret put ROUTING_API_KEY
wrangler secret put DISPATCH_SECRET
```

`ROUTING_API_KEY` is optional if the routing service does not require authentication. The URL and service credentials must be supplied by the project owner before deployment.

## Important boundaries

- This session implements foreground GPS heartbeats only while the driver app is active and the driver is available. Background location, customer live-map display, and delivery tracking remain Session 13.
- Road ETA quality depends on the configured routing provider, its geographic coverage, and its traffic-data capability. The Worker uses the provider's returned route duration; it does not yet add live traffic modeling itself.
- Dispatch retries are driven by a one-minute scheduled Worker. A rejection is queued immediately in the database, and the next Worker run sends the next offer.
- The operations view lists pending, offered, and exhausted dispatch records. It does not yet provide manual driver reassignment; that is Session 10.
- Candidate matching requires `drivers.service_zone_id` to match the active zone containing both pickup and delivery points. The zone field already exists in the database, but the driver-management UI for assigning/changing service zones belongs to Session 10. Until that UI is delivered, an approved driver's service zone must be configured by an authorized database operation before the driver can receive automatic offers.
- No Supabase project, Cloudflare account, routing account, or live GPS device was configured in this environment. Therefore the migration, real route matrix, cron execution, and end-to-end offer workflow have not been integration-tested against live services.

## Verification performed

- Reviewed the new migration against the existing order, restaurant, driver, location, assignment, role, and RLS schemas from Sessions 01–08.
- Checked that offer creation is serialized with order/driver row locks and the existing unique active-assignment index.
- Checked that driver offers still use the Session 08 acceptance RPC and response deadline.
- Checked the Worker request/response flow and confirmed that route ranking uses returned road duration rather than geometric distance.
- Full package installation, TypeScript build, SQL migration execution, and live integration tests could not be run because package-manager dependencies and database tooling/services are not available in this environment.
