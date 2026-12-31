import fs from 'node:fs';
import assert from 'node:assert/strict';

const read = (file) => fs.readFileSync(file, 'utf8');
const driver = read('apps/driver-app/app/index.tsx');
const wallet = read('apps/driver-app/components/DriverWallet.tsx');
const admin = read('apps/admin-web/src/App.tsx');
const adminPayout = read('apps/admin-web/src/DriverPayoutRequests.tsx');
const types = read('packages/shared/src/database.types.ts');

const checks = [
  ['driver home renders a read-only wallet panel', driver.includes('<DriverWallet />') && wallet.includes("supabase.rpc('driver_get_wallet')")],
  ['wallet shows earnings, cash custody and ledger history', wallet.includes('earnings_balance_syp') && wallet.includes('cash_due_syp') && wallet.includes('history')],
  ['driver app has no payout request action', !/driver_request_payout|submitPayoutRequest|payoutMethod|payoutDetails|إرسال طلب السحب/.test(driver + wallet)],
  ['wallet clearly states that driver withdrawals are not available in-app', wallet.includes('طلب السحب غير متاح من تطبيق السائق حالياً')],
  ['disabled admin payout queue stays hidden and its legacy component remains finance-guarded', !/<button className=\{tab === 'driver_payouts'/.test(admin) && /tab === 'driver_payouts' && financeAccess && <DriverPayoutRequests \/>/.test(admin)],
  ['admin payout component lists and reviews requests through protected RPCs', adminPayout.includes('admin_list_driver_payout_requests') && adminPayout.includes('admin_review_driver_payout_request')],
  ['live schema contains wallet, payout history and financial ledger', types.includes('driver_get_wallet:') && types.includes('driver_payout_requests:') && types.includes('financial_account_entries:')],
  ['driver payout request creation RPC is absent from live types', !types.includes('driver_request_payout:')],
];
for (const [label, pass] of checks) {
  console.log(`${pass ? 'PASS' : 'FAIL'} ${label}`);
  assert.ok(pass, label);
}
console.log(`${checks.length}/${checks.length} wallet policy checks passed`);
