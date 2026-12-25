# Driver App — Session 1: WhatsApp OTP registration

## Implemented in source
- Replaced the driver app's direct `supabase.auth.signUp` registration path with the deployed `driver-whatsapp-otp` Edge Function flow.
- Registration now requests a WhatsApp code with purpose `driver_registration`, stores the returned session ID in screen state, verifies the entered code, and submits the returned proof to the Edge Function `register` action.
- Registration form now asks for full name, town, phone, vehicle type, vehicle plate, password, and password confirmation.
- Removed email and the legacy recovery-secret field from the new-registration form.
- Added OTP entry, clear WhatsApp delivery instructions, and a resend action. The phone field is locked while the OTP step is active so the verified phone cannot be changed between verification and account creation.
- After successful registration, the app attempts normal phone/password sign-in and reports the pending manager approval state.
- Normal phone/password login remains unchanged.

## Existing backend used
- Supabase Edge Function: `driver-whatsapp-otp`, deployed version 3, ACTIVE.
- Actions used: `send`, `verify`, `register`.
- Existing `driver_applications_phone_unique` unique index was confirmed in the live database. No production database changes were made in this session.

## Not included in this session
- Forgot-password migration to WhatsApp OTP (planned for Session 2).
- UI/device runtime test, APK build, or production account creation.

## Verification
- TypeScript TSX transpile syntax check: passed.
- Full typecheck and source-lint could not run because workspace dependencies (`expo`, `react`, `typescript` package dependency, etc.) are not installed in this extracted workspace. Global `tsc` reported missing modules/config dependencies, not a complete application typecheck.
- No real registration was submitted; no user account was created.
