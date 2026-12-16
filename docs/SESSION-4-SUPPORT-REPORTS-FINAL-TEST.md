# Session 4 — Support, Reports and Final Verification

## Source work

The source already contains the support and reporting foundations; this session consolidates and audits those workflows rather than duplicating them.

### Support and ratings
- Customer ticket creation is scoped to the authenticated customer and derives order, restaurant and driver links from the owned order.
- Customers can reply to their own tickets.
- Support staff can triage, assign, prioritize, reply, add internal notes and manage ticket status. Manager-only actions include final closure and intervention.
- Ticket events are append-only. Internal notes are excluded from customer reads.
- Restaurant, driver and delivery-experience ratings are limited to one rating per customer/order and only submitted against delivered orders.
- Admin support desk displays ticket queue, assignment, event history and rating overview.

### Reports and expenses
- Daily, weekly, monthly, restaurant, driver, service-channel, revenue, cancellation, settlement, performance, preparation-time and expense reports.
- Period boundaries use `Asia/Damascus`; maximum period is 731 inclusive days.
- Realized operational revenue uses delivered orders only. Area surcharge is displayed separately and not double-counted.
- Company expense ledger is append-only; corrections require a reason and are represented as signed entries.
- Admin UI supports Excel XML export and print-to-PDF.

## Source verification performed

- `node scripts/session-support-reports-audit.mjs`: 35/35.
- `node scripts/security-audit.mjs`: 7/7, zero warnings.
- `node scripts/session-wallet-audit.mjs`: 12/12.
- `node scripts/session-dispatch-audit.mjs`: 10/10.
- `node scripts/session-otp-audit.mjs`: 13/13.
- `node scripts/lockfile-preflight.mjs`: structural check passed only.
- Focused Node tests for Sessions 46, 53 and 54: 12/12.

These are source/static tests. They do not replace a dependency-installed workspace typecheck, full build, browser tests, or end-to-end tests with real user accounts.

## Live Supabase read-only inspection

Project `megrugtuidopwbuckpoo` was healthy when inspected. The support tables, rating tables and company expense ledger exist with RLS enabled. The support queue, agent list, rating overview, ticket create/reply, and management report RPCs also exist.

**Detected production schema drift:** the live `public.support_update_ticket` currently exposes the older seven-argument contract (`p_ticket_id, p_status, p_assigned_to, p_priority, p_message, p_is_internal, p_resolution_summary`). The source migration `20261203003300_support_complaints_and_ratings.sql` and current support UI use the six-argument action contract (`p_ticket_id, p_action, p_message, p_status, p_assigned_to, p_priority`). The support UI actions will not work reliably against the inspected live function until a reviewed migration updates that RPC contract. No migration was applied in this session.

The live migration history contains only the later driver migrations and the recent profile/notification migrations; it does not record the original support/report migration versions. The tables/functions exist, but migration-history drift needs reconciliation before future deployments.

## Not completed / release blockers

- No SQL migration was applied to live Supabase.
- No production support-ticket mutation was performed.
- No role-based RLS/RPC test matrix was run against disposable Supabase.
- No full frozen dependency install, workspace typecheck or complete web/mobile build was run.
- No real customer/support/finance account end-to-end tests were run.
- No APK was built, no Cloudflare Worker was deployed, and no GitHub push was performed.

## Release recommendation

Do not mark production release-ready until the `support_update_ticket` live contract is reconciled safely, migration history is reviewed, disposable-project tests pass, and all workspace builds and real-account flows pass.

## Additional live security-advisor findings

The Supabase security advisor currently reports project-wide warnings: 47 `SECURITY DEFINER` functions callable by `anon`, 151 callable by `authenticated`, and leaked-password protection disabled. These are project-wide findings, not introduced by this session; some functions may intentionally be callable with their own authorization checks, but each exposed function should be reviewed against its body and grants. No permission changes were made during this session to avoid breaking production flows without a complete function-by-function review.
