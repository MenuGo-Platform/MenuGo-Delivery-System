# MenuGo Driver — Session 3 changelog

## Scope
Map, GPS permissions, and live driver tracking across the driver app, customer tracking, and management tracking.

## Existing implementation reviewed and retained
- Driver app requests foreground location permission and records an availability heartbeat for approved drivers marked available.
- For an accepted delivery assignment, the app publishes the driver's location through `driver_publish_live_location`, starts Expo background location updates when background permission is granted, and otherwise keeps foreground-only tracking active.
- The background task is registered from the root layout and publishes only for the driver's currently accepted assignment.
- Tracking stops when there is no active accepted assignment or the active assignment is removed/completed.
- Driver task map displays current position and available pickup/drop-off coordinates. The connecting line is explicitly described as approximate, not road routing.
- Driver navigation hands off to Google Maps using the pickup address before pickup and customer address after pickup.
- Customer tracking reads only the customer's own active order via `get_customer_live_driver_location`; management tracking reads through `get_staff_live_driver_locations` and is restricted to owner/admin.
- Customer and management views subscribe to Realtime changes and also poll as a fallback. Locations older than 90 seconds are treated as stale.
- The driver milestone RPC/table and driver UI actions are present. The migration is recorded in the live project's migration history.

## Live Supabase verification (read-only)
- `driver_live_locations` exists and is included in `supabase_realtime` publication.
- `delivery_milestone_events` exists with RLS enabled.
- `driver_publish_live_location`, `driver_record_dispatch_location`, `get_customer_live_driver_location`, `get_staff_live_driver_locations`, and `driver_record_delivery_milestone` are executable by `authenticated`, not `anon`.
- Location read policies scope access to the driver's own active assignment, the order's customer, or management roles (owner/admin for the all-driver map).
- At inspection time, there were zero rows in `driver_live_locations` and zero rows in `delivery_milestone_events`; no real device tracking or delivery milestone was generated during this session.
- Live migration history includes `session3_delivery_milestones`.

## Small maintenance change
- Updated an obsolete source comment that described background tracking as future work.

## Not completed / limitations
- No EAS Android APK build was run.
- No Android physical-device test was run for foreground/background permissions, battery behavior, GPS accuracy, Google Maps handoff, or Realtime display.
- No real driver account was used to perform an end-to-end tracking test.
- Google Maps handoff is external navigation, not embedded turn-by-turn routing.
- Full workspace typecheck/lint was not run because workspace dependencies are not installed in this environment.
