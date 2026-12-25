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


## Session 3 follow-up fixes (source)
- Added an explicit **تحديد موقعي على الخريطة** action. It checks GPS services and foreground permission, gets a fresh high-accuracy coordinate, updates the driver marker, and animates the map to the driver's position. It is also available in the no-saved-coordinates fallback.
- Made Google Maps provider explicit for Android and wired `GOOGLE_MAPS_API_KEY` from the build environment into the `react-native-maps` Expo config plugin. The key is intentionally not included; it must be supplied as an EAS/local environment variable and restricted to package `com.delivery.driver` plus the signing SHA-1.
- Removed the controlled `region` prop from the map so the map can be panned/zoomed by the driver; the dedicated focus button recenters it.
- Improved live-location status messages to distinguish successful RPC writes, rate limiting, and Supabase RPC errors.
- Confirmed the driver app environment template points to `https://megrugtuidopwbuckpoo.supabase.co`; the publishable/anon key remains a local/EAS secret and is not embedded in this source archive.

## Verification update
- Source audit `scripts/session-map-gps-audit.mjs`: 14/14 checks.
- Supabase read-only check: tracking RPCs exist and execute for `authenticated`, not `anon`; `driver_live_locations` is in `supabase_realtime` and has RLS read policies.
- At verification time `driver_locations` contained 4 rows, while `driver_live_locations` and `delivery_milestone_events` contained 0 rows. The latter requires a currently accepted assignment and an actual driver-device session to populate; no real delivery was simulated.
- No production database changes, deployment, APK build, or physical-device test was performed.
- Android map tiles will remain blank until a valid restricted `GOOGLE_MAPS_API_KEY` is provided and a new native APK is built.
