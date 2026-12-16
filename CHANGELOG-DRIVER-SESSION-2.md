# Driver Session 2 — Admin announcements

- Added an admin-only RPC to list approved, active drivers for message targeting.
- Added an admin-only RPC to publish in-app notifications to all approved, active drivers or one selected driver.
- Added an announcement composer to the admin Notification Center with audience selection, title/body validation, and confirmation before sending.
- Disabled SMS and WhatsApp notification channels; email remains available but is not configured, and Expo Push remains unconfigured pending device token and provider testing.
- No driver, order, or notification records were deleted or modified by the migration; only channel settings for SMS/WhatsApp were set to disabled.

## Verification

- Supabase migration application returned success.
- Verified the send RPC is executable by `authenticated` and not by `anon`.
- Verified SMS and WhatsApp are disabled.
- Active Expo push tokens currently: 0. Therefore immediate system push delivery has not been tested or enabled.
- Admin web typecheck/build was not run because dependencies (`node_modules`) are not installed in this environment.
