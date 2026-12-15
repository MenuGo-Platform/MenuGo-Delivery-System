# MenuGo Driver — Session 2 changelog

## Base archive
- Based on `MenuGo-Delivery-System-Session1-Updated.zip` supplied as the previous session's output.
- The full monorepo, existing app features, EAS configuration, Supabase migrations, and workflows were retained.

## Implemented in the driver app
- Added a profile/settings panel reachable from the signed-in states: no driver record, awaiting approval, and approved driver dashboard.
- Added profile name editing, saved to the signed-in user's own `public.profiles` row.
- Added email change through Supabase Auth's email confirmation flow; the UI explains that the new address is not active until confirmed.
- Added optional password change through the authenticated Supabase session, with an eight-character minimum.
- Added editing for an already-linked vehicle's type, plate number, make, model, and color.
- Vehicle writes are scoped to both the linked vehicle ID and the current user's `owner_user_id`.
- Kept phone number read-only in this panel because changing an Auth phone number requires the configured phone verification flow.
- Preserved the existing login/register/recovery screens, keyboard avoidance and scrolling, application submission, offers, delivery milestones, map, location publishing, and notification code.

## Database and deployment
- No Supabase migration was added or applied.
- No live Supabase data, policies, functions, or settings were modified.
- Vehicle editing depends on an existing vehicle linked to the driver's record. If there is no linked vehicle, the app explains that management must link/create it; it does not create an orphan vehicle or bypass RLS.

## Known limitations
- Full TypeScript typecheck, Expo export, EAS Android build, and physical-device testing were not run because workspace dependencies are not installed and `pnpm` is unavailable in this environment.
- Auth email/password updates and profile/vehicle writes still require runtime verification against the actual Supabase Auth settings and RLS policies.
- The registration flow still depends on Supabase phone confirmation being configured as intended; if Supabase returns no session after sign-up, the app reports that phone confirmation must be disabled for the no-SMS registration flow.
