# Session 2 — Driver earnings and wallet

## Delivered in source
- Reuses the existing append-only `financial_account_entries` ledger; wallet balance is derived from posted driver earnings and payment entries, not a mutable balance column.
- Adds `driver_payout_requests` with pending, approved, rejected, paid, and cancelled states.
- Driver RPCs return the driver's own earnings balance, cash custody balance, reserved payout amount, available payout amount, and recent ledger/request history; drivers can request cash pickup or bank transfer.
- Pending and approved requests reserve funds so duplicate requests cannot exceed available earnings.
- Staff with owner/admin/accountant roles can list, approve, reject (reason required), and record actual payment. The payment action creates a negative immutable `driver_earnings_due` ledger entry and links it to the payout request.
- Driver app includes a wallet panel, earnings summary, payout request form, and recent history. Admin portal includes payout request review controls.
- All amounts use whole SYP values; unsafe integers, fractions, negative requests, and amounts exceeding available earnings are rejected.

## Important boundaries
- This migration is source-only and has not been applied to the live Supabase project.
- No balances or existing financial ledger rows were changed.
- Existing admin financial order posting remains a staff action; the wallet reflects earnings only after a delivered order is posted to the financial ledger.
- No real payout provider or bank integration is configured. Bank transfer is an instruction/details field for staff, not an automated transfer.
- No customer or driver end-to-end test, device test, TypeScript typecheck, web build, or APK build was run because workspace dependencies are not installed in this environment.
