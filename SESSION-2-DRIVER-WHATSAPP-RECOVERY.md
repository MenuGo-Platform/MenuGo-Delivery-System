# MenuGo — Session 2: Driver WhatsApp password recovery

## Implemented in driver app source
- Replaced the old recovery-secret flow with three steps: request WhatsApp OTP, verify OTP, set a new password.
- Uses `driver-whatsapp-otp` actions `send` (`password_recovery`), `verify`, and `reset_password`.
- Requires a verified proof before changing the password; requires the new password to be at least 8 characters and match its confirmation.
- Keeps normal phone/password login unchanged.
- Removes the obsolete `recover-driver-password` Edge Function source from the project bundle so it is not accidentally redeployed.

## Backend verification
- Confirmed the deployed `driver-whatsapp-otp` function is the available OTP flow (v3 previously verified active).
- Confirmed `public.lookup_auth_user_id_by_phone(text)` exists for the `reset_password` action.
- Confirmed the old `verify_driver_recovery_secret` database function still exists but is no longer called by the driver app. It was intentionally not dropped or otherwise changed in production.

## Not done / limitations
- No production database changes were made.
- No Edge Function was redeployed in this session.
- No live password reset was performed, to avoid changing a real driver's password without explicit authorization.
- App build/typecheck and real-device testing remain pending because dependencies are not installed in this workspace.
