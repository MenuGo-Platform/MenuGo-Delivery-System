import fs from 'node:fs';
import assert from 'node:assert/strict';

const read = (file) => fs.readFileSync(file, 'utf8');
const driver = read('apps/driver-app/app/index.tsx');
const wallet = read('apps/driver-app/components/DriverWallet.tsx');
const admin = read('apps/admin-web/src/App.tsx');
const payoutBase = read('supabase/migrations/20261226181000_driver_payout_requests_base.sql');
const payoutAdmin = read('supabase/migrations/20261226181743_repair_driver_payout_admin_rpcs_and_statistics_contract.sql');
const types = read('packages/shared/src/database.types.ts');

const checks = [
  ['driver home renders a read-only wallet panel', driver.includes('<DriverWallet />') && wallet.includes("supabase.rpc('driver_get_wallet')")],
  ['wallet shows earnings, cash custody and ledger history', wallet.includes('earnings_balance_syp') && wallet.includes('cash_due_syp') && wallet.includes('history')],
  ['driver app has no payout request action', !/driver_request_payout|submitPayoutRequest|payoutMethod|payoutDetails|إرسال طلب السحب/.test(driver + wallet)],
  ['wallet clearly states that driver withdrawals are not available in-app', wallet.includes('طلب السحب غير متاح من تطبيق السائق حالياً')],
  ['admin payout queue is intentionally absent from the current UI', !admin.includes('DriverPayoutRequests') && !admin.includes("tab === 'driver_payouts'") && !admin.includes("setTab('driver_payouts')")],
  ['historical payout table is RLS-protected with direct client table access revoked', payoutBase.includes('enable row level security') && /revoke all on table public\.driver_payout_requests from public, anon, authenticated/i.test(payoutBase)],
  ['retained payout review RPCs are restricted to authenticated finance roles and validate decisions', payoutAdmin.includes('admin_list_driver_payout_requests') && payoutAdmin.includes('admin_review_driver_payout_request') && payoutAdmin.includes("public.has_role('accountant')") && payoutAdmin.includes("public.has_role('owner')") && payoutAdmin.includes("public.has_role('admin')") && payoutAdmin.includes('REVOKE ALL ON FUNCTION public.admin_list_driver_payout_requests(text) FROM PUBLIC, anon') && payoutAdmin.includes('REVOKE ALL ON FUNCTION public.admin_review_driver_payout_request(uuid,text,text) FROM PUBLIC, anon') && payoutAdmin.includes("p_decision NOT IN ('approve','reject','pay')")],
  ['live schema contains wallet, payout history and financial ledger', types.includes('driver_get_wallet:') && types.includes('driver_payout_requests:') && types.includes('financial_account_entries:')],
  ['driver payout request creation RPC is absent from live types', !types.includes('driver_request_payout:')],
];
for (const [label, pass] of checks) {
  console.log(`${pass ? 'PASS' : 'FAIL'} ${label}`);
  assert.ok(pass, label);
}
console.log(`${checks.length}/${checks.length} wallet policy checks passed`);
