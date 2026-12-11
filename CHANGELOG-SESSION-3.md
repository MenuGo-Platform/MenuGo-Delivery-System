# Session 3 — delivery milestone recording

- Added `delivery_milestone_events` to preserve a detailed, timestamped event trail without expanding or weakening the existing `orders.status` constraint.
- Added `driver_record_delivery_milestone`, a security-definer RPC that only the authenticated, approved driver assigned to the active delivery can call. It validates milestone names and requires a reason for `delivery_failed`.
- Updated the driver app's existing status-transition handler to append milestone events for pickup, heading to customer, and delivery completion after the established status RPC succeeds.
- Preserved the existing core delivery workflow and its stop-tracking behavior when an assignment is completed.

## Not completed in this session
- The embedded native driver map and road-routing display remain outstanding.
- The additional pre-pickup / arrival milestones and driver-facing failed-delivery reason UI are not yet wired into the app.
- The new migration has not been applied to the live Supabase project.
- No APK build or device test was performed.
