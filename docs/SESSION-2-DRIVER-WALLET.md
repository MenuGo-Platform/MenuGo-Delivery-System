# Driver Wallet — Current Live-Schema Contract

The driver app currently provides a **read-only wallet summary** backed by the live `driver_get_wallet()` RPC.

## What the driver sees

- Earnings balance (`earnings_balance_syp`).
- Cash custody owed to the company (`cash_due_syp`).
- The latest 50 financial ledger entries for the driver's earnings and cash-due accounts.

The RPC only returns data for an authenticated, approved, active driver. It does not expose a mutation endpoint.

## Payout requests

The live database currently has a `driver_payout_requests` history table and admin review RPCs, but no driver-side payout-request RPC and no driver insert policy. Therefore:

- The driver app does not show a withdrawal/request form.
- Existing payout requests are visible in the finance-gated admin panel.
- Admin review is restricted in the database to owner/admin/accountant roles.
- Historical payout and financial ledger records are retained.

Do not add a driver withdrawal form until a reviewed database RPC and corresponding RLS/grant policy are deployed.

## Verification

The source audit is `scripts/session-wallet-audit.mjs`. The generated live database types are in `packages/shared/src/database.types.ts`.
