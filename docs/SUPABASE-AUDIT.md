# Supabase Production Audit

Audit date: 2026-12-27  
Project: `megrugtuidopwbuckpoo`  
Region: `eu-west-1`  
Database: PostgreSQL 17.12  
Scope: read-only inspection of the connected Supabase project plus source alignment on the GitHub review branch.

> No production database migrations were applied, no Edge Functions were deployed, and no financial operations were performed during this audit.

## Repository and CLI alignment

- Supabase CLI is pinned to `3.8.0`.
- `supabase/config.toml` now identifies the connected project and uses PostgreSQL major version 17.
- `supabase config validate` passes in GitHub Actions.
- `pnpm lockfile:generate` now runs inside the verification workflow before the frozen dependency install; the generated lockfile was committed by the workflow.
- `packages/shared/src/database.types.ts` was generated from the live public schema. The four application Supabase clients now use this `Database` type.
- `pnpm supabase:types` regenerates the type file from the linked remote project.

## Migration history drift — database deployment blocker

The repository contains 62 local migration files; the connected project records 24 applied versions. All 24 remote versions now have matching local files. The remaining 38 local-only versions are the foundational schema migrations dated 2026-12-01 through 2026-12-04.

The 74 public tables declared by those foundational migrations are present in the live database, and all 81 live public tables have RLS enabled. This confirms the table layer exists, but it does not prove every historical constraint, function body, trigger, index, grant, and policy is identical to the local replay.

Do not run `supabase db push` or replay the 38 foundational migrations against production. The supported next step is a reviewed `supabase migration repair --status applied` reconciliation after a complete object-level schema comparison. This remains a database-deployment blocker; it does not block the independent static website build.

Required before any database deployment:

1. Complete object-level comparison of the 38 foundational migrations against the live schema.
2. Use the supported Supabase CLI migration-repair workflow to align history without re-running DDL.
3. Verify the resulting local/remote migration list and repeat the clean PostgreSQL 17 replay.

## Live database and RLS

- 81 public tables were found, and RLS is enabled on all of them.
- 23 RLS-enabled tables have no client policies. These are currently service-role/server-only tables; this is intentional for records such as delivery confirmations and WhatsApp OTP sessions.
- The live `driver_profile_change_requests` table has `requested_changes`, but no `previous_values` column. The admin screen now states that previous values are not stored rather than selecting a nonexistent column.
- The live `driver_payout_requests` table allows drivers to read their own records and staff to read the queue. It has no driver insert policy and no driver request RPC.
- `admin_review_driver_payout_request` checks the authenticated user and owner/admin/accountant role before approve, reject, or pay operations. The admin UI is gated by finance access.
- The driver profile phone field remains read-only until a verified Auth-phone change flow exists.

## Delivery OTP and proof storage

The live delivery OTP flow has these controls:

- The customer must be authenticated and own the order (`customer_id = auth.uid()`).
- The OTP is stored as a hash, expires after 20 minutes, and allows at most five attempts.
- The driver confirmation RPC requires a six-digit code and GPS accuracy no worse than 250 meters.
- The active assignment lookup uses `coalesce(accepted_at, assigned_at, created_at)`.
- The delivery proof bucket (`delivery-proofs`) is private, limited to 5 MB, and accepts JPEG, PNG, and WebP. Upload is restricted to the approved driver on the accepted assignment; staff read access is limited to owner/admin/operations.
- The `driver-documents` bucket is private. `restaurant-menu-images` is public by design.

The `delivery_confirmations` table had zero rows at the time of this audit.

## Edge Functions

All four deployed function names are now represented in the repository and in `supabase/config.toml`:

| Function | JWT gateway | Source status |
|---|---:|---|
| `driver-whatsapp-otp` | off | Tracked; local source fixes broken provider-log redaction and returns generic server errors. The deployed version remains unchanged until a controlled redeploy. |
| `send-sms` | off | Tracked; local source includes the deployed TextBee device ID and timeout, and no longer logs provider response bodies. The deployed version still logs provider response bodies until redeployed. |
| `super-worker` | on | Tracked with owner identifiers moved to environment variables; the deployed version still contains hardcoded owner identifiers until safely redeployed. |
| `smooth-processor` | on | Tracked as the deployed sample function. |

The local `supabase/functions/.env.example` lists required secret names only; it contains no secret values. Required function secrets include `SCRIWO_OTP_SECRET_KEY`, `SEND_SMS_HOOK_SECRET`, `TEXTBEE_API_KEY`, `OWNER_SETUP_SECRET`, `OWNER_ID`, `OWNER_EMAIL`, and `OWNER_PHONE`. The Supabase runtime provides `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.

The owner setup function was not disabled: the live Auth phone and profile phone are not aligned, so this endpoint may still be needed. Its local refactor must not be deployed until the required secrets are confirmed and the owner identity is verified.

## Driver wallet and payout status

- The live `driver_get_wallet()` RPC is authenticated and returns earnings balance, cash due, and up to 50 ledger entries for approved active drivers.
- A read-only wallet panel is now present in the driver app.
- There is no live driver payout-request RPC, so the driver app deliberately has no withdrawal request form.
- Existing payout requests can be reviewed in the finance-gated admin panel. Historical payout and financial ledger tables remain present.

## Advisor findings and recommended hardening

No critical advisor findings were returned. The following warnings need targeted review; they should not be “fixed” by blanket grants or indiscriminate index deletion:

- 49 SECURITY DEFINER functions are executable by `anon`; this includes trigger functions and intentionally public APIs, but also auth-only RPCs that should have narrower grants.
- 168 SECURITY DEFINER functions are executable by `authenticated`; many are expected and perform their own user/role checks.
- The trigger function `record_driver_daily_accepted_order()` uses `search_path=public` and is executable by anon. It should use an empty search path and have direct EXECUTE grants revoked; existing triggers can continue to invoke it.
- `is_non_customer_service_profile` and several auth-only RPCs are anon-executable even though their intended callers are authenticated.
- Supabase Auth leaked-password protection is disabled; enable it in the Auth security settings.
- 43 RLS policies have auth-function init-plan opportunities; 97 multiple-permissive-policy findings.
- Three duplicate-index groups were found. Remove duplicates only after confirming the chosen index and workload.
- 70 foreign keys lack a matching leading index; most affected tables are currently small.
- 69 indexes are reported unused. Do not drop them without workload history.
- Six expired rows remain in `driver_whatsapp_otp_sessions`; no OTP cleanup job is scheduled. The only active cron job is the daily driver-statistics cleanup at `15 3 * * *` for `driver_daily_order_stats`.

## Next safe steps

1. Validate all local migrations from scratch on an isolated local PostgreSQL 17 instance.
2. Reconcile migration history without changing the live schema.
3. Prepare a reviewed security migration for function grants, the trigger search path, and RLS policy performance.
4. Add an OTP-session cleanup schedule and review the non-atomic OTP rate-limit path.
5. Enable leaked-password protection in Supabase Auth.
6. Confirm the Edge Function secrets and owner identity, then request explicit approval before deploying any function or applying any production migration.
