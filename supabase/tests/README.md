# Supabase database checks

Run these checks against a disposable local Supabase database before applying migrations to any shared or production project.

```bash
supabase start
supabase db reset
supabase test db
```

The initial schema and RLS policies are foundational. Before production, add automated SQL tests for:

- anonymous users can read only active restaurant catalogue data;
- customers can read only their own addresses and orders;
- restaurant users can access only restaurants assigned to them;
- drivers can submit only their own locations and see only their own assignments;
- customers can see a driver's location only during their active delivery;
- non-accounting users cannot read financial settlements or ledger entries;
- client roles cannot modify audit logs or financial ledger entries.

Do not run destructive tests against production data.

- `SESSION-22-CHECKLIST.md` — cart and checkout integrity checks.

- `SESSION-23-CHECKLIST.md` — separate general, restaurant, and driver notes plus append-only note history.
- `SESSION-25-CHECKLIST.md` — revenue controls, commission settings, and revenue-source checks.
- `SESSION-25-AREA-SURCHARGE-TESTS.sql` — read-only diagnostics for zone surcharge configuration and delivered-order accounting.

- `SESSION-26-CHECKLIST.md` — driver and restaurant account, cash custody, payout, pickup commission remittance, settlement and immutable correction tests.
- `SESSION-26-DIAGNOSTICS.sql` — read-only checks for posted orders, commission totals, account balances and paired cash-to-restaurant entries.

- `SESSION-27-CHECKLIST.md` — cash and future payment-method controls, customer payments due, collection tracking, pickup collection, immutable payment history and electronic-provider readiness.
- `SESSION-27-DIAGNOSTICS.sql` — read-only comparisons of cash receipts, customer paid/remaining balances, over-collection and provider activation state.

- `SESSION-28-CHECKLIST.md` — main admin dashboard KPIs, Syria-local day boundaries, service breakdown, revenue, balances, refresh, and role access.
- `SESSION-28-DIAGNOSTICS.sql` — read-only diagnostics for the dashboard function, current financial balances, service grouping, and function grants.

- `SESSION-29-CHECKLIST.md` — unified operations center, channel visibility, driver map freshness, manual assignment/reassignment, intervention logging, and role access.
- `SESSION-29-DIAGNOSTICS.sql` — read-only checks for operations events, RPC security posture, grants, active queue, unassigned orders, driver workload, and recent interventions.
- `SESSION-30-CHECKLIST.md` — restaurant onboarding review, profile and status changes, per-restaurant order channels, portal access, member roles, schedules, commission, and stable QR tests.
- `SESSION-30-DIAGNOSTICS.sql` — read-only checks for restaurant channels, missing/duplicate QR codes, private-note RLS, function/trigger presence, membership roles and scan totals.

- `SESSION-31-CHECKLIST.md` — customer account administration, address archival, historical order visibility, and controlled reorder checks.
- `SESSION-31-DIAGNOSTICS.sql` — read-only checks for customer records, addresses, history RPC permissions, and audit events.
- `SESSION-32-CHECKLIST.md` — customer ratings, complaint lifecycle, support role access, support processing, immutable history, and notifications.
- `SESSION-32-DIAGNOSTICS.sql` — read-only checks for support role, ticket queue, ticket associations, event history/RLS, rating aggregates, RPC security settings, and notifications.

- `SESSION-36-CHECKLIST.md` — platform QR, customer consent and website analytics, nearby restaurant discovery, restaurant location map, and analytics retention/purge tests.
- `SESSION-36-DIAGNOSTICS.sql` — read-only checks for Session 36 RLS, QR counts, analytics events, retention settings, function grants, restaurant coordinate coverage, and delivery-zone pricing coverage.

- `SESSION-40-CHECKLIST.md` — database integrity, RLS role isolation, queue boundary validation, and append-only ledger/history checks.
- `SESSION-40-DIAGNOSTICS.sql` — read-only PostgreSQL catalog checks for the Session 39 Push completion regression, SECURITY DEFINER search paths, RLS coverage, client write grants, and append-only triggers.


- `docs/SESSION-44-CHECKLIST.md` — production release acceptance gates, including staging, deployment, backup restoration, Worker secrets, EAS and device tests. The ordered release runbook is `supabase/operations/PRODUCTION-DEPLOYMENT.md`.
