import fs from 'node:fs';
import assert from 'node:assert/strict';

const driver = fs.readFileSync('apps/driver-app/app/index.tsx', 'utf8');
const admin = fs.readFileSync('apps/admin-web/src/App.tsx', 'utf8');
const migration = fs.readFileSync('supabase/migrations/20261223190000_session8_driver_profile_delivery_wallet_hardening.sql', 'utf8');
const checks = [
  ['driver wallet is read-only and shows earnings and cash custody', driver.includes("rpc('driver_get_wallet')") && driver.includes('earnings_balance_syp') && driver.includes('cash_due_syp')],
  ['driver app contains no payout request action or withdrawal form', !/driver_request_payout|submitPayoutRequest|payoutMethod|payoutDetails|طلب سحب الأرباح|إرسال طلب السحب/.test(driver)],
  ['legacy payout/payment entries are excluded from the driver wallet view', /entry_type !== 'driver_payment'/.test(driver) && /kind !== 'payout_request'/.test(driver)],
  ['admin navigation does not expose payout request processing', !/DriverPayoutRequests|tab === 'payouts'|طلبات سحب أرباح السائقين/.test(admin)],
  ['payout request RPCs are disabled without dropping their history table', /drop function %s/.test(migration) && /driver_request_payout/.test(migration) && /admin_review_driver_payout_request/.test(migration)],
  ['historical payout records and financial ledger are retained', /Historical payout requests retained for audit only/.test(migration) && !/drop table|truncate|delete from/i.test(migration)],
];
for (const [label, pass] of checks) {
  console.log(`${pass ? 'PASS' : 'FAIL'} ${label}`);
  assert.ok(pass, label);
}
console.log(`${checks.length}/${checks.length} wallet policy checks passed`);
