# Session 1 — Remove driver withdrawals and inspect GPS/Supabase wiring

## Scope
- Removed cash and bank withdrawal request UI from the driver app.
- Removed the admin payout-request tab and component.
- Kept the driver earnings wallet, earnings history, and cash-custody balance display.
- Added a Supabase migration that drops the three payout request/review RPCs. Existing payout request rows, if present, are retained for audit; the earnings ledger is untouched.
- Improved driver GPS startup: shift start now checks that Android location services are enabled and foreground permission is granted; dispatch heartbeat now reports Supabase RPC errors instead of silently ignoring them; active tracking reports when device GPS is disabled.
- Removed the local driver `.env` file from the distributable source and retained a safe `.env.example`.

## Supabase connection inspection
- Driver client reads `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` from environment variables.
- The supplied local URL was checked against the configured project reference `megrugtuidopwbuckpoo`; they match.
- A publishable key was present in the supplied local environment. Its value is intentionally not copied into this report or archive.
- The local key value was removed from the distributable archive; it is not printed in this report. The archive cannot prove that the key is active or that EAS preview/production environments contain it. Configure the publishable key in EAS environments before cloud builds.
- No Google Maps Android SDK key was present in the supplied app configuration. Added build-time wiring through `GOOGLE_MAPS_API_KEY` and a blank safe example; actual map tiles on Android still require a valid Google Maps key with Maps SDK for Android enabled and restrictions for package `com.delivery.driver` plus the signing certificate.

## GPS path inspection
- Dispatch availability heartbeat uses `driver_record_dispatch_location(double precision,double precision,real,real,real)` and writes dispatch locations.
- Accepted delivery live tracking uses `driver_publish_live_location(uuid,double precision,double precision,real,real,real,timestamptz)` and writes `driver_live_locations`.
- The user independently verified in Supabase SQL Editor that `driver_publish_live_location` exists and `authenticated` can execute it.
- This is static/source inspection plus the user's database result; no physical Android GPS/background test was performed.

## Safety
- No production database migration was run.
- No production data was deleted or changed.
- The payout disable migration is included for review/application. Historical payout rows are preserved.
- No APK was built and no GitHub push was made.
