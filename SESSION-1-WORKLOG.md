# MenuGo Driver — Session 1 working copy

## Base
This working copy is based on `MenuGo-Delivery-System-Session-5-Updated.zip`.
Existing Supabase configuration, migrations, functions, and project identifiers were preserved.

## Session 1 changes
- Removed the explicit `newArchEnabled` override from `apps/driver-app/app.json` so Expo/React Native can use the SDK's default architecture setting.
- Kept the base project's Expo / React Native dependency versions and matching lockfile.
- Kept `expo-notifications`, `expo-task-manager`, and the background-location task because the base runtime imports and uses them.
- Kept the original Supabase files and migrations unchanged.

## Important
This is a conservative compatibility pass, not a confirmed crash fix.
No APK build or physical-device runtime test has been performed in this environment.
Do not deploy database migrations or overwrite the live Supabase project based only on this archive.
The next session should run Expo config, dependency checks, TypeScript checks, and an Android build, then inspect any runtime crash evidence.
