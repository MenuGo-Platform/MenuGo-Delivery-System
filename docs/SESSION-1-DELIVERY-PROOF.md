# MenuGo — Session 1: Delivery confirmation (source implementation)

## Implemented in this source snapshot

- Customer-only RPC issues a six-digit, 20-minute delivery OTP only after the delivery reaches `on_the_way`.
- OTP is stored as a SHA-256 hash bound to the order; direct table access is revoked so the hash is not exposed through the Data API.
- Driver completion RPC validates assignment ownership, OTP expiry, a maximum of five attempts, and current GPS coordinates with reported accuracy no worse than 250 metres.
- The old driver status RPC rejects direct `delivered` transitions, so it cannot bypass the new confirmation flow.
- The customer website can request/display the OTP; the driver app prompts for the OTP and submits the current GPS fix.
- The driver app can capture and preview an optional delivery photo, then upload it to the private `delivery-proofs` bucket under the accepted assignment before passing the storage path to the completion RPC.
- The photo bucket is private, limits uploads to 5 MB and JPEG/PNG/WebP, and has driver-scoped insert/delete policies. If confirmation fails after upload, the driver app attempts to remove the uncommitted proof image.
- The admin portal includes an **إثباتات التسليم** panel. A new staff-only RPC lists verified proof metadata for owner/admin/operations roles; the Storage read policy is restricted to the same roles, and images are opened using five-minute signed URLs.

## Source-level verification

- `node scripts/session-otp-audit.mjs`: 13/13 static checks passed, including the admin review workflow.
- `node scripts/security-audit.mjs`: 7/7 static checks passed, 0 warnings.
- `node scripts/notification-audit.mjs`: 18/18 passed.
- Session 43/44/46 audits passed (13/13, 18/18, 11/11).
- `node scripts/lockfile-preflight.mjs` confirms the lockfile exists and workspace importers are present; it does not verify dependency synchronization or a frozen install.

## Not yet verified / deployment blockers

- `expo-image-picker` is declared at SDK 58-compatible version `~58.0.10`, but `pnpm-lock.yaml` has not been regenerated. The environment could not reach `registry.npmjs.org`; frozen install and build remain blocked.
- TypeScript/build checks cannot complete because React, Expo, Supabase and workspace dependencies are not installed. A global `tsc` invocation was attempted and reported missing modules/types.
- The OTP migration and the new admin review migration have **not** been applied to the live Supabase project. No production schema or data was changed in this work.
- No PostgreSQL staging migration test, real customer/driver end-to-end test, physical Android camera/GPS test, APK build, or GitHub push has been performed.

## Required before production

1. Regenerate `pnpm-lock.yaml` and run `pnpm install --frozen-lockfile`.
2. Apply both migrations to a staging database and test OTP issuance, wrong-code attempts, expiry, GPS rejection, successful completion, and staff/driver Storage boundaries.
3. Deploy the customer and driver clients and both migrations together; do not deploy the database migration ahead of the matching clients.
4. Test camera capture, image upload, signed proof viewing, and GPS on physical Android devices with real test accounts.
5. Build and verify the Android APK, then publish the source changes to GitHub.
