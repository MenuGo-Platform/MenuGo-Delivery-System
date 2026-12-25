# MenuGo Session 5 — Driver statistics interfaces

## Implemented
- Added a driver-app statistics section on the approved driver's home screen.
- Displays today's accepted orders, current-month accepted orders, and the daily series returned by the driver-only RPC for the latest 90 UTC dates.
- Added loading, empty, error, retry, and manual refresh states.
- Added an administration navigation entry for driver statistics, visible only to staff with operations access.
- Added administrator date-range controls (limited by the backend to the latest 90 days), daily/monthly totals, selected-period total, and per-driver performance rows.
- Admin summaries use the complete latest-90-day dataset so today's and current-month totals remain meaningful when a historical custom period is selected.
- Kept data access in the existing Supabase RPC services; no direct client query to the statistics table was added.

## Security
- Driver screen calls `get_driver_order_statistics`, which derives the driver from the authenticated user in the database.
- Admin screen calls `get_staff_driver_order_statistics`; the database function remains responsible for checking staff authorization.
- Navigation visibility is not treated as the security boundary.

## Verification limitations
- Static session-5 audit added.
- Full TypeScript checks, web build, Expo export, device testing, and live Supabase authorization tests require dependencies and project credentials not included in this archive/environment.
- The Session 4 migration must already be applied to the target Supabase project for the screens to return live data.
