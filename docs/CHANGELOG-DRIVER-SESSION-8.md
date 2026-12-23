# MenuGo — Session 8 change log

## Driver profile and manager approval
- Added `phone` to the server-side allowlist for driver profile change requests.
- Added international phone-format validation in the request RPC.
- Manager approval now updates the profile phone and the driver application phone.
- Added `previous_values` JSONB snapshots to profile change requests.
- Admin review displays the previous and requested values for each changed field.
- Driver pending state is reduced to the concise Arabic text: «بانتظار موافقة المدير».

## Delivery safety
- Corrected OTP issuance to order accepted assignments by `assigned_at` / `created_at`; the live schema has no `accepted_at` column.
- Blocked the legacy direct transition to `delivered` in `driver_update_delivery_status`.
- Delivery completion remains in `driver_confirm_delivery`, which validates the customer OTP and GPS data.

## Wallet and payouts
- Driver wallet remains read-only and continues to show earnings, cash custody, and ledger history.
- Removed the obsolete admin payout-request processing component from the shipped source.
- Added a migration that disables payout request/processing RPCs and revokes direct DML on the historical payout-request table when present.
- No payout table, ledger, financial transaction, or historical row is dropped or deleted.

## Release and source maintenance
- Added a forward-only Supabase migration newer than the latest migration currently recorded in production.
- Added/updated focused source audits for profile approval, OTP, payout disablement, and cross-app RPC coverage.
- Restored CI and lockfile GitHub workflows.
- Changed website deployment to use the frozen lockfile and build customer, admin, and restaurant portals.
- Added EAS project ID environment override and documented Google Maps key in the driver `.env.example`.
- Ensured no local `.env` secret file is included in the release archive.

## Important
The migration is prepared in source only. It has not been applied to Supabase production. No production database schema or data was changed in this session.
