# MenuGo — Session 1 Initial Audit and Driver UI Fix

## Source
- Based on the uploaded `MenuGo-Delivery-System-main (17).zip`.
- Full repository extracted and reviewed; original archive is preserved separately.
- No production credentials or service-role keys were added to the archive.

## Changes made in this pass
- Driver sign-in / registration / password-recovery screen now uses `KeyboardAvoidingView`.
- The authentication form is scrollable and keeps taps working while the keyboard is open.
- Added a clear `العودة إلى تسجيل الدخول` action from password recovery.
- Kept the existing Expo project identity, Android package, ProGuard rules, Supabase client, map, delivery workflows, notification code, and GitHub Actions workflows unchanged.

## Driver app findings
- Driver application currently has a single main route (`app/index.tsx`) containing authentication, dashboard, assignment actions, delivery milestones, map, notifications, and location tracking.
- There is no separate profile/settings screen in the driver app at this point.
- Driver registration collects full name, city, optional email, recovery secret, vehicle type, and plate number.
- Registration currently depends on `signUp()` returning an active session. If Supabase phone confirmation is enabled, the app stops and tells the user to disable confirmation; this needs a deliberate auth-flow correction, not a bypass.
- Push token registration uses Expo Notifications. The repository does not include a Firebase `google-services.json`; do not fabricate one. Android push availability must be validated against real EAS/Firebase credentials.
- Foreground and background location publishing code exists; actual Android permission behavior and background tracking remain device-test items.
- The current milestone UI mixes order status transitions and milestone event recording; this requires a server-side contract review before changing the workflow.

## Supabase live read-only audit
Project: `megrugtuidopwbuckpoo` (`eu-west-1`, PostgreSQL 17.12), status `ACTIVE_HEALTHY`.

Observed live counts:
- 76 public tables
- 2 auth users
- 1 driver
- 1 driver application
- 0 vehicles
- 0 driver live-location rows
- 1 driver status-history row

The live migration history currently lists four versions:
- `20261211173102` — `driver_registration_session1`
- `20261211173114` — `session2_manager_only_live_tracking`
- `20261211173116` — `session3_delivery_milestones`
- `20261211173118` — `driver_password_recovery`

The uploaded source contains 42 SQL migration files. This is a material source/database history mismatch. No migration was applied and no live data/schema/policies/functions were changed in this pass. The 42 local files must be reconciled against the actual live schema before any migration is run.

Published Edge Functions observed:
- `smooth-processor` ACTIVE v9, JWT verification enabled
- `send-sms` ACTIVE v3, JWT verification disabled
- `super-worker` ACTIVE v10, JWT verification enabled

Supabase issue scan surfaced:
- SECURITY DEFINER functions executable by `authenticated` (must be individually reviewed for internal authorization before any grant changes)
- Two duplicate-index pairs on `public.orders`
- Multiple permissive RLS policy warnings (performance/maintainability review; do not remove policies without checking intended access)

## Verification performed
- Session 53 static tests: PASS
- Session 54 static tests: PASS
- Combined: 4/4 tests passed
- Full source lint / TypeScript / Expo build: BLOCKED because dependencies are not installed in this environment. `pnpm` is not available here, and `node scripts/source-lint.mjs` cannot resolve the `typescript` package.
- No Android APK or physical-device test was run.

## Next work
1. Reconcile all 42 local migration files with the four live migration-history entries and inspect actual driver table/function definitions.
2. Review driver auth and profile data flow, including vehicle creation and pending approval.
3. Add a dedicated profile/settings screen without removing existing delivery features.
4. Test map, location, notifications, and delivery milestone transitions against the real backend and an Android device.
