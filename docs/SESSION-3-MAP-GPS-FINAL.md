# MenuGo Driver — Session 3: Map and GPS

## Source changes
- Added a dedicated current-location button on the active-task map, including the no-coordinate fallback.
- The action checks device GPS and foreground permission, requests a fresh high-accuracy fix, updates the driver marker, and recenters the map.
- Set the Google Maps provider explicitly and wired the `react-native-maps` Expo plugin to `GOOGLE_MAPS_API_KEY` at build time.
- Removed the controlled map region so drivers can pan and zoom normally.
- Improved status reporting for live-location RPC errors and rate limiting.
- Driver app Supabase URL template points to `https://megrugtuidopwbuckpoo.supabase.co`. The public anon/publishable key must be supplied separately through a local `.env` or EAS environment; no key is committed.

## Live Supabase read-only findings
- `driver_publish_live_location`, `driver_record_dispatch_location`, `get_customer_live_driver_location`, `get_staff_live_driver_locations`, and `driver_set_availability` exist.
- All five functions are executable by `authenticated` and not executable by `anon`.
- `driver_live_locations` is part of `supabase_realtime` and has driver/customer/management read policies.
- Counts at the time of inspection: `driver_locations` = 4, `driver_live_locations` = 0, `delivery_milestone_events` = 0.
- This confirms at least some prior dispatch-location writes, but does not prove a current accepted-assignment tracking session. A real accepted assignment and device session are needed to verify the live table and customer/management display.

## Checks
- `node scripts/session-map-gps-audit.mjs`: 14/14.
- `node scripts/session-dispatch-audit.mjs`: 10/10.
- `node scripts/security-audit.mjs`: 7/7, zero warnings.
- `node scripts/notification-audit.mjs`: 18/18.
- `node scripts/lockfile-preflight.mjs`: structural lockfile check passed only.
- Driver TSX transpile syntax check passed.
- Expo config tested with a placeholder Maps key to confirm environment injection; no real key was used.

## Not verified
- No valid Google Maps key was available in the archive; map tiles require a restricted key and a new native build.
- No local/EAS Supabase publishable key was included, so runtime app authentication/configuration was not verified from this archive.
- No frozen dependency install, complete workspace typecheck, EAS build, APK, physical Android test, or real customer/driver/admin E2E was run.
- No production Supabase changes or deployments were made.
