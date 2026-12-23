# MenuGo — Driver Session 8 Changes

## Changes made
- Restored driver phone editing in all three driver profile UI states (onboarding/pending approval, unapproved driver, and approved driver).
- Loaded the current phone from `profiles.phone` (falling back to the authenticated user's phone) and included it in the profile-change comparison and approval request payload.
- Added E.164-style validation for a non-empty phone number before submission.
- Updated the manager review screen to label `phone` as `رقم الهاتف` and removed the obsolete statement that phone numbers cannot be edited.
- Removed the local `apps/driver-app/.env` file from the deliverable archive. The safe `apps/driver-app/.env.example` remains.
- Updated the driver-profile static audit to require phone editing and manager-review support.

## Important limitations
- The app submits phone changes through the existing `submit_driver_profile_change_request` RPC. The matching database function definition/migration is not present in this uploaded source archive, so this change does not prove that the deployed RPC accepts and applies `phone`. The live database function must be inspected before any migration is applied.
- No production database was modified.
- Wallet and OTP audit scripts currently reference migration files that are absent from this archive. Those migrations were not recreated from assumptions; the live database and its migration history must be checked before rebuilding them.
- No full dependency installation, typecheck, APK build, or physical-device test was performed.
