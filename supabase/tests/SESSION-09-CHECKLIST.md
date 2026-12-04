# Session 09 — Dispatch test checklist

Run against a disposable Supabase test project after applying migrations 001–009.

## Database and security

- [ ] `delivery_dispatches` is created and RLS is enabled.
- [ ] A company staff user can read dispatch queue rows.
- [ ] A customer, restaurant user, or driver cannot read the dispatch queue.
- [ ] `anon` and `authenticated` cannot execute the service-role dispatch RPCs.
- [ ] An approved available driver can record a foreground dispatch location.
- [ ] A pending, rejected, suspended, paused, busy, or offline driver cannot publish an eligible dispatch location.
- [ ] Invalid latitude/longitude values are rejected.

## Candidate eligibility

- [ ] Unapproved drivers are excluded.
- [ ] Inactive user profiles are excluded.
- [ ] Offline, paused, or busy drivers are excluded.
- [ ] Drivers outside the order's active service zone are excluded.
- [ ] Drivers with no location or a location older than 180 seconds are excluded.
- [ ] Drivers with an active offered/accepted assignment are excluded.
- [ ] A driver already offered the same order in the current dispatch cycle is not offered it again in that cycle.

## Offer and retry workflow

- [ ] Moving an order to `ready` creates one pending dispatch row.
- [ ] The Worker ranks candidates by road ETA returned from the routing matrix.
- [ ] Exactly one driver receives the first offer.
- [ ] The offer receives a 45-second response deadline.
- [ ] Rejecting an offer queues the next attempt.
- [ ] An expired offer is closed and queued for the next attempt.
- [ ] The next eligible driver receives the offer on the next Worker run.
- [ ] Accepting an offer marks the dispatch assigned and the order assigned through Session 08.
- [ ] Concurrent Worker runs cannot create two active offers for one order.
- [ ] A driver cannot accept two active assignments.
- [ ] No eligible driver leaves the order visible in the operations screen and schedules a retry.
- [ ] Routing failure leaves the order queued and never falls back to straight-line distance.
- [ ] Cancelling/failing an order cancels an outstanding offer and closes its dispatch queue entry.

## Admin operations UI

- [ ] Authorized staff can view pending, offered, and exhausted dispatches.
- [ ] Order number, restaurant, attempt count, next retry, and last error are displayed.
- [ ] Unauthorized users receive an RLS denial rather than dispatch data.

## External integration

- [ ] Configure `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` as Cloudflare Worker secrets.
- [ ] Configure `ROUTING_BASE_URL` for an OSRM-compatible production routing provider.
- [ ] Configure `ROUTING_API_KEY` if the provider requires it.
- [ ] Configure `DISPATCH_SECRET` before enabling the protected manual run endpoint.
- [ ] Confirm the Cloudflare cron runs once per minute.
- [ ] Test route coverage in the actual operating city and inspect ETA/distance quality.
- [ ] Confirm Android foreground location permission and GPS heartbeat on a real device.
