# MenuGo Driver App — Session 4 Worklog

## Scope
Database and service layer for accepted-order statistics, with a 90-day retention window.

## Files added
- `supabase/migrations/20261225000100_driver_daily_order_statistics.sql`
- `apps/driver-app/lib/driver-statistics.ts`
- `apps/admin-web/src/lib/driver-statistics.ts`
- `supabase/tests/SESSION-04-DRIVER-STATISTICS-CHECKS.sql`
- `scripts/session-4-driver-statistics-audit.mjs`
- `CHANGELOG-DRIVER-SESSION-4.md`

## Database behavior
- One unique statistics row per accepted delivery assignment.
- Assignment acceptance is detected by a database trigger.
- Retries cannot create duplicate rows because `assignment_id` is unique.
- When an accepted assignment is reassigned, a deferred database trigger reverses the previous driver's row only after a replacement accepted assignment for the same order exists. A plain cancellation does not erase the fact that the driver accepted it.
- A new accepted assignment is attributed to the new driver.
- Completed assignments remain included in accepted-order totals.
- Existing accepted/completed assignments from the previous 90 days are backfilled once.
- Daily series include zero-count dates.
- Driver RPC is scoped to the authenticated approved driver.
- Staff RPC is limited to owner/admin/operations via `public.is_company_staff()`.
- Dates use UTC. Requested periods are limited to the retained 90-day window.
- `pg_cron` is scheduled to prune rows older than 90 days once daily. The prune function deletes only from `public.driver_daily_order_stats`.

## Data safety
- No `orders` rows are deleted or updated by this migration.
- No `financial_transactions`, payout, wallet, or accounting tables are touched.
- No delivery assignment rows are deleted or rewritten by the statistics trigger.
- Reversal is represented only within the new statistics table.

## Verification status
- Source audit script added and passed 12/12 checks; run later with `pnpm audit:session-driver-stats`.
- Both new TypeScript service files passed TypeScript transpilation.
- SQL verification checklist added for Supabase SQL Editor.
- No live Supabase migration was deployed from this environment.
- No production rows were changed.
- Full workspace typecheck/build depends on installing workspace dependencies and is not claimed here.
- Cron scheduling requires the hosted Supabase project to support/allow the `pg_cron` extension.
