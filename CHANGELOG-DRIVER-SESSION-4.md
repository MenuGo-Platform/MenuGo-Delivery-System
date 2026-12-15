# MenuGo Driver — Session 4 changelog

## Base archive
- Based on `MenuGo-Delivery-System-Session3-Updated.zip` exactly.

## Work completed
- Completed a fourth-session verification pass across the driver app and repository release configuration.
- Added the missing GitHub Actions CI workflow. It checks for the committed lockfile, installs with `pnpm install --frozen-lockfile`, then runs `pnpm verify`.
- Added the documented manual lockfile-generation workflow. It generates and validates the workspace lockfile and uploads the artifact; it does not push changes to `main`.
- Corrected the Pages deployment workflow to use the frozen lockfile, build the customer/admin/restaurant portals, and combine their outputs only after successful builds.
- Fixed SYP formatting to emit Latin digits without grouping separators, matching the shared formatting contract.
- Updated lockfile tests to validate the real lockfile present in this archive rather than asserting that no lockfile exists.
- Kept the driver app features and Room/WorkManager ProGuard rules intact. No Firebase placeholder/config was added.

## Verification
- Node test suite: 72/72 passed.
- Source lint: 44 TypeScript/TSX files passed.
- Driver app TS/TSX transpilation: 4/4 files passed with zero syntax diagnostics.
- Session 44 CI/release structural audit: 18/18 passed.
- Session 46 lockfile structural audit: 11/11 passed.
- Security source audit: 7/7 passed.
- Notification source audit: 18/18 passed.
- ZIP integrity: passed after packaging.

## Not run / release blockers
- Full `tsc --noEmit`, Expo dependency validation, Expo export, and EAS Android APK build were not run because `pnpm` and workspace dependencies are unavailable in this environment.
- No physical Android device test was run.
- No live Supabase migration, RPC, Auth, RLS, or production-data change was performed.
- Supabase currently reports 49 exposed `SECURITY DEFINER` functions executable by `anon`. A read-only check specifically confirmed anonymous EXECUTE grants on `driver_respond_to_assignment`, `driver_set_availability`, and `driver_update_delivery_status`. These functions check `auth.uid()` internally, but their anonymous grants should still be reviewed and revoked if not intentionally public. No grants were changed in this session.
- Supabase's migration history currently lists only four migrations, while the local archive contains many more. Do not deploy the local migration folder wholesale until migration drift is reconciled.

## APK status
The repository contains a manual `Build MenuGo Driver APK` workflow, but this archive has not been pushed to GitHub and the workflow has not been run against this exact source. Therefore no new APK is claimed or attached. The workflow must build the uploaded/committed Session 4 source with the configured Expo token before the APK can be called ready.
