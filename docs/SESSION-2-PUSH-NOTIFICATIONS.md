# Session 2 — Driver Push Notifications

## Source changes
- Driver Push preference switch now invokes the device permission/token registration flow when enabled.
- The existing explicit “enable notifications on this device” action remains available.
- The existing registration RPC `register_my_push_token` stores the Expo token for the authenticated driver and opts the user into Push.
- Existing in-app notification inbox and realtime refresh are preserved.

## Existing delivery architecture verified in source
- Expo Notifications plugin and dependency are configured for the driver app.
- Driver app obtains an Expo Push token using the EAS project ID and registers it through Supabase.
- Notification queue is processed by the API Worker Cron every minute.
- Push channel starts disabled and requires an administrator self-test to succeed before the channel can be verified/enabled.
- Expo access token is optional; provider acceptance is not proof of device display.

## Required deployment steps (not performed)
1. Ensure migration `20261204003700_notification_center_and_integrations.sql` and subsequent notification migrations are applied to the intended Supabase project.
2. Build and install a native Android APK/AAB with the EAS project ID and valid Expo/EAS push credentials. Push delivery must be tested on a physical device; Expo Go is not a production verification.
3. Set `EXPO_ACCESS_TOKEN` on the API Worker if required by the Expo project configuration, and ensure the Worker has its existing Supabase service-role binding.
4. Register an administrator-owned test device, send a test notification, verify provider acceptance, then enable/verify the Push channel in the admin notification center.
5. Sign in as a driver, grant notification permission, enable Push, and verify an active token appears for that driver. Then send a real test to that driver.

## Verification
- `node scripts/notification-audit.mjs`: 18/18 passed.
- `node scripts/security-audit.mjs`: 7/7 passed, 0 warnings.
- Driver TSX transpile syntax check: passed.
- No Supabase migration, Worker secret, deployment, or APK build was performed in this session.
