# MenuGo Driver — Session 4 changelog

## Implemented
- Added `driver_daily_order_stats`, a statistics-only table with one unique row per accepted delivery assignment.
- Added an assignment trigger that records the transition into `accepted` independently of the app/network retry.
- Added reversal handling when an accepted assignment is cancelled or its driver changes; a replacement accepted assignment is counted for the new driver.
- Completed deliveries remain counted as accepted orders.
- Backfilled accepted/completed assignments from the last 90 days without modifying original orders, assignments, or financial records.
- Added a driver RPC returning a zero-filled daily series for the authenticated approved driver only.
- Added a staff RPC returning daily rows for all drivers, restricted to owner/admin/operations through `is_company_staff()`.
- Added daily UTC cleanup scheduled at 03:15 by `pg_cron`; cleanup deletes only rows from `driver_daily_order_stats`.
- Added typed Supabase service functions for the driver app and admin web app.
- Added a source audit and a SQL verification checklist.

## Design notes
- Daily date boundaries are UTC, consistently applied in insertion, query filtering, and retention.
- The accepted-order count is based on assignment acceptance, not delivery completion.
- A reassignment removes the old driver's contribution and counts the new accepted assignment.
- The app's existing `driver_respond_to_assignment` RPC remains unchanged; the database trigger observes its state transition.

## Not included in Session 4
- No statistics UI was added; that belongs to Session 5.
- No production migration was applied.
- No existing orders, delivery assignments, financial transactions, wallet records, or historical finance were deleted or edited.
