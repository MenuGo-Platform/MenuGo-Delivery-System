# MenuGo — Session 2 changelog

## Implemented
- Restricted the all-drivers live tracking tab in the admin portal to the existing owner/admin management access flag; operations and support roles no longer see the tab or its panel.
- Added a Supabase migration that replaces the broad company-staff read policy for `driver_live_locations` with an owner/admin-only policy.
- Replaced `get_staff_live_driver_locations()` with a management-guarded implementation. It returns only drivers with accepted assignments on active orders (`assigned`, `picked_up`, `on_the_way`).
- Kept customer tracking order-scoped through the existing `get_customer_live_driver_location()` function and preserved the driver's own active-assignment tracking policy.

## Preserved
- Existing live location table and data.
- Existing location publishing RPC and rate limit.
- Existing customer tracking map and order-scoped RPC.
- Existing driver location collection and background task.
- No migration was applied to the live Supabase project.

## Deployment
Apply `supabase/migrations/20261211004200_session2_manager_only_live_tracking.sql` after the existing migrations. It changes read permissions only; it does not delete location rows or alter order records.
