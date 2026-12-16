import fs from 'node:fs';
import assert from 'node:assert/strict';

const migration = fs.readFileSync('supabase/migrations/20261216000700_driver_wallet_payouts.sql','utf8');
const driver = fs.readFileSync('apps/driver-app/app/index.tsx','utf8');
const admin = fs.readFileSync('apps/admin-web/src/DriverPayoutRequests.tsx','utf8');
const app = fs.readFileSync('apps/admin-web/src/App.tsx','utf8');
const checks = [
  ['payout requests are append-only in workflow states', /status text not null default 'pending'.*pending.*approved.*rejected.*paid.*cancelled/s.test(migration)],
  ['wallet balance derives from financial ledger', /sum\(e\.balance_delta_syp\).*driver_earnings_due/s.test(migration)],
  ['pending and approved requests reserve available funds', /status in \('pending','approved'\)/.test(migration)],
  ['driver request RPC authenticates and scopes by auth.uid', /driver_request_payout[\s\S]*?d\.user_id=auth\.uid\(\)/.test(migration)],
  ['driver payout amount validated against available balance', /p_amount_syp>greatest\(v_balance-v_reserved,0\)/.test(migration)],
  ['admin payout review is role restricted', /admin_review_driver_payout_request[\s\S]*?public\.has_role\('owner'\).*public\.has_role\('admin'\).*public\.has_role\('accountant'\)/.test(migration)],
  ['payment creates immutable negative ledger entry', /'driver_earnings_due','driver_payment',v_req\.amount_syp,-v_req\.amount_syp/.test(migration)],
  ['driver app loads wallet and requests payout through RPCs', driver.includes("rpc('driver_get_wallet')") && driver.includes("rpc('driver_request_payout'")],
  ['driver app shows available wallet balance and history', driver.includes('available_for_payout_syp') && driver.includes('wallet.history')],
  ['admin UI can approve reject and pay requests', admin.includes("review(row,'approve')") && admin.includes("review(row,'reject')") && admin.includes("review(row,'pay')")],
  ['admin UI is gated behind finance permission', app.includes("tab === 'payouts' && financeAccess")],
  ['RPC execute privileges are restricted to authenticated', (migration.match(/revoke all on function public\.(driver_get_wallet|driver_request_payout|admin_list_driver_payout_requests|admin_review_driver_payout_request)[^;]*from public,anon/gi)||[]).length===4],
];
for (const [label, pass] of checks) {
  console.log(`${pass ? 'PASS' : 'FAIL'} ${label}`);
  assert.ok(pass, label);
}
console.log(`${checks.length}/${checks.length} wallet source checks passed`);
