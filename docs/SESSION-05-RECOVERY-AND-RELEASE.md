# Session 5 — account recovery and release readiness

## Implemented in source
- Added a driver password-recovery screen using the required phone number, the recovery secret created at registration, and a new password.
- Added `recover-driver-password` Edge Function. It verifies the recovery secret through a service-role-only SQL RPC and updates the password through Supabase Auth Admin API.
- Added per-phone throttling: five failed recovery attempts lock that phone's recovery flow for 30 minutes. No shared-IP-wide block is used.
- Added migration `20261211004400_driver_password_recovery.sql`. Recovery secrets remain one-way bcrypt hashes; the verification RPC is executable only by `service_role`.
- Kept the driver's notification preference contract limited to Push and email, as introduced in Session 1. Existing SMS/WhatsApp preference rows are not deleted.

## Required deployment steps
1. Review and apply migrations `20261211004100`, `20261211004200`, `20261211004300`, and `20261211004400` to the intended Supabase project in order.
2. Deploy `supabase/functions/recover-driver-password` with the project's normal Supabase Edge Function deployment process. The platform-provided `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` must be available to the function; never expose the service-role key in the app.
3. Configure Android/iOS push credentials in the Expo/EAS project. This source uses Expo Push Tokens; no fabricated `google-services.json` was added. Native push delivery cannot be confirmed until real provider credentials are configured and tested on-device.
4. Regenerate `pnpm-lock.yaml` using the repository's pinned pnpm version because `react-native-maps` was added in Session 4.

## Verification status
- Static source checks: performed for presence of recovery UI, edge function, SQL hash verification, service-role-only grant, and per-phone lockout.
- ZIP integrity: verified after packaging.
- Full typecheck, app export, EAS APK build, live Supabase migration, real push delivery, and physical-device recovery tests: not run in this environment.

## Security limitations
- Recovery requires the phone number and secret. A lost secret needs a separately authenticated manual support process; no phone-only bypass was added.
- Per-phone lockout prevents repeated guesses against one account without blocking all users behind a shared IP. Additional device fingerprinting is not implemented.
