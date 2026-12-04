# Session 08 — Driver app and delivery acceptance

## Implemented

- Expanded the existing Expo driver app from phone OTP-only login into a driver workspace.
- After login, the app checks whether a driver record exists and whether management has approved it. A pending, rejected, suspended, or missing driver account cannot enable availability or receive offers.
- Added the approved driver's availability toggle (`available` / `paused`) through a trusted database function.
- Added a driver inbox for delivery offers, including order number, restaurant name and address, customer delivery address, delivery fee in whole Syrian pounds (SYP), driver notes, and response deadline countdown.
- Added accept and reject actions. Expired offers are rejected by the database as expired even if a client attempts to accept them.
- Added an active delivery view with order items and sequential actions: `assigned` → `picked_up` → `on_the_way` → `delivered`.
- Completing delivery closes the assignment and returns the driver to `available`.
- Added database RPCs that verify the authenticated driver, approval state, assignment ownership, response deadline, order readiness, and valid delivery-state sequence.
- Serializes offer acceptance by locking the driver's row, preventing the same driver from accepting two concurrent offers through the driver app.
- Added a 45-second default response deadline for new delivery offers. Dispatch policy and automatic progression to the next driver remain Session 09 work.

## Database migration

Apply:

`supabase/migrations/20261201000800_driver_app_and_delivery_acceptance.sql`

after migrations 001–007.

The migration adds:
- `driver_set_availability(boolean)`
- `driver_respond_to_assignment(uuid, boolean)`
- `driver_update_delivery_status(uuid, text)`
- A default response deadline for new offers and a supporting index.

All state-changing operations are performed through security-definer RPCs. The app does not directly update driver availability, delivery assignments, or order status.

## Important boundaries

- Session 08 displays offers already assigned to the driver. It does not implement automatic driver selection or sending an offer to the next driver; those belong to Session 09.
- This session does not implement driver onboarding submission or management approval screens; the app respects the existing `driver_applications` and `drivers.approval_status` records.
- Live GPS tracking, background location, maps, customer/driver phone exchange, push notifications, and route-based ETA remain in their later sessions.
- SMS delivery requires valid Supabase Auth phone-provider configuration and credentials.
- The driver app refreshes the offer inbox every 10 seconds. A production realtime/push delivery strategy is addressed in the relevant later sessions.

## Verification and limitations

- Reviewed the migration against the existing `drivers`, `delivery_assignments`, `orders`, `order_items`, and `driver_applications` schemas and the existing RLS policies.
- Static checks were performed on the changed files and RPC call names.
- This environment does not have a configured Supabase project or SMS provider, so the migration has not been applied to a live database and real OTP/driver workflows have not been integration-tested.
- The Expo app has not been built into an Android APK in this environment. Apply migrations 001–008 in order, configure the Expo public Supabase URL and anon key, then run the checklist before production use.
