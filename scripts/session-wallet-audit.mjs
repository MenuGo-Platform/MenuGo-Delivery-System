import fs from 'node:fs';
import assert from 'node:assert/strict';

const read = (file) => fs.readFileSync(file, 'utf8');
const driver = read('apps/driver-app/app/index.tsx');
const wallet = read('apps/driver-app/components/DriverWallet.tsx');
const admin = read('apps/admin-web/src/App.tsx');
const adminPayout = read('apps/admin-web/src/DriverPayoutRequests.tsx');
const types = read('packages/shared/src/database.types.ts');

const statistics = read('apps/driver-app/components/DriverStatistics.tsx');

const checks = [
  ['driver home shows daily order statistics instead of the removed wallet panel', driver.includes('<DriverStatistics />') && !driver.includes('<DriverWallet />')],
  ['daily history displays order counts, per-order delivery fees and expandable days', statistics.includes('تفاصيل أجور الطلبات') && statistics.includes('driver_fee_syp') && statistics.includes('setExpanded')],
  ['daily earnings history is limited to the last 30 days in the UI contract', statistics.includes('آخر 30 يوماً') && statistics.includes('get_my_driver_daily_earnings_history')],
  ['driver app has no payout request action', !/driver_request_payout|submitPayoutRequest|payoutMethod|payoutDetails|إرسال طلب السحب/.test(driver + wallet)],
  ['admin payout requests are available only to finance access', /financeAccess && <button className=\{tab === 'driver_payouts'/.test(admin) && /tab === 'driver_payouts' && financeAccess && <DriverPayoutRequests \/>/.test(admin)],
  ['admin payout component lists and reviews requests through protected RPCs', adminPayout.includes('admin_list_driver_payout_requests') && adminPayout.includes('admin_review_driver_payout_request')],
  ['live schema contains wallet, payout history and financial ledger', types.includes('driver_get_wallet:') && types.includes('driver_payout_requests:') && types.includes('financial_account_entries:')],
  ['driver payout request creation RPC is absent from live types', !types.includes('driver_request_payout:')],
];
for (const [label, pass] of checks) {
  console.log(`${pass ? 'PASS' : 'FAIL'} ${label}`);
  assert.ok(pass, label);
}
console.log(`${checks.length}/${checks.length} wallet policy checks passed`);
