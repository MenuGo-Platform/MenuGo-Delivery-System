# Driver Session 6 — Earnings and Wallet

Built on the latest Session 5 source archive.

- Added an append-only payout request workflow over the existing financial ledger.
- Added driver wallet summary/history and payout request RPCs.
- Added staff list/review RPCs with owner/admin/accountant authorization.
- Added driver app wallet summary, available balance, payout request form, and recent history.
- Added admin portal payout request review with approve/reject/pay actions.
- Actual payment creates a negative `driver_earnings_due` ledger entry; approving a request only reserves funds and does not mark it paid.
- Added static wallet audit and source documentation.

No live database migration was applied and no existing financial data was modified.
