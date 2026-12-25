# MenuGo Driver — Clean Android Rebuild (Phase 1)

This archive is based on the complete MenuGo source uploaded in this conversation.

## Changes
- Preserves the existing driver workflows and Supabase integration.
- Aligns the Expo / React Native versions with the versions reported by Expo Doctor in the latest build log.
- Removes the unsupported `newArchEnabled` field from app.json.
- Temporarily removes `expo-notifications` and `expo-task-manager` from the driver app's native dependency tree.
- Disables background location task registration and background GPS service during the stability phase.
- Keeps foreground location permission, active-delivery location publishing, driver map, offer acceptance, delivery progress, in-app notifications, and email preferences.
- Clearly marks Push as unavailable until Firebase is configured.
- Does not alter Supabase migrations, credentials, customer app, restaurant app, admin app, or API services.

## Important
This is a stability/diagnostic rebuild. It has not yet been proven to fix the WorkManager crash because no new EAS build or device test has been run. If this APK launches reliably, background location and Push can be reintroduced separately.
