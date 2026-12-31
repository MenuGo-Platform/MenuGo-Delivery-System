import fs from 'node:fs';
import assert from 'node:assert/strict';

const read = (file) => fs.readFileSync(file, 'utf8');
const driver = read('apps/driver-app/app/index.tsx');
const adminProfile = read('apps/admin-web/src/DriverProfileChangeRequests.tsx');
const adminNav = read('apps/admin-web/src/App.tsx');
const payoutBase = read('supabase/migrations/20261226181000_driver_payout_requests_base.sql');
const payoutAdmin = read('supabase/migrations/20261226181743_repair_driver_payout_admin_rpcs_and_statistics_contract.sql');
const dbTypes = read('packages/shared/src/database.types.ts');
const wallet = read('apps/driver-app/components/DriverWallet.tsx');
const profileTableStart = dbTypes.indexOf('driver_profile_change_requests:');
const profileTableEnd = dbTypes.indexOf('driver_documents:', profileTableStart);
const profileTable = dbTypes.slice(profileTableStart, profileTableEnd);

const checks = [
  ['driver phone remains read-only until verified Auth-phone change flow exists', /Phone is immutable in profile requests/.test(driver) && /value=\{profilePhone\} editable=\{false\}/.test(driver) && !/phone: profilePhone\.trim\(\)/.test(driver)],
  ['driver pending status is concise', /بانتظار موافقة المدير/.test(driver) && !/طلب تعديل بياناتك قيد مراجعة الإدارة/.test(driver)],
  ['admin shows requested profile values and explains previous values are not stored', /القيمة السابقة غير محفوظة/.test(adminProfile) && /الجديد:/.test(adminProfile)],
  ['live profile request schema has no previous_values column', profileTable.includes('requested_changes') && !profileTable.includes('previous_values')],
  ['delivery completion goes through OTP and GPS RPC', driver.includes("driver_confirm_delivery") && driver.includes('p_latitude: position.coords.latitude') && !/\.update\(\{\s*status:\s*'delivered'/.test(driver)],
  ['delivery OTP functions are present in generated live types', dbTypes.includes('customer_issue_delivery_otp:') && dbTypes.includes('driver_confirm_delivery:')],
  ['payout request creation is not exposed to drivers', !dbTypes.includes('driver_request_payout:') && !/driver_request_payout|submitPayoutRequest/.test(driver)],
  ['admin payout queue is intentionally absent from the current UI', !adminNav.includes('DriverPayoutRequests') && !adminNav.includes("tab === 'driver_payouts'") && !adminNav.includes("setTab('driver_payouts')")],
  ['historical payout table is RLS-protected with direct client table access revoked', payoutBase.includes('enable row level security') && /revoke all on table public\.driver_payout_requests from public, anon, authenticated/i.test(payoutBase)],
  ['retained payout review RPCs are restricted to authenticated finance roles and validate decisions', dbTypes.includes('admin_review_driver_payout_request:') && payoutAdmin.includes('admin_list_driver_payout_requests') && payoutAdmin.includes('admin_review_driver_payout_request') && payoutAdmin.includes("public.has_role('accountant')") && payoutAdmin.includes("public.has_role('owner')") && payoutAdmin.includes("public.has_role('admin')") && payoutAdmin.includes('REVOKE ALL ON FUNCTION public.admin_list_driver_payout_requests(text) FROM PUBLIC, anon') && payoutAdmin.includes('REVOKE ALL ON FUNCTION public.admin_review_driver_payout_request(uuid,text,text) FROM PUBLIC, anon') && payoutAdmin.includes("p_decision NOT IN ('approve','reject','pay')")],
  ['financial history and payout history tables remain in live schema types', dbTypes.includes('financial_account_entries:') && dbTypes.includes('driver_payout_requests:')],
  ['driver wallet is read-only', wallet.includes("supabase.rpc('driver_get_wallet')") && wallet.includes('طلب السحب غير متاح')],
];
for (const [label, ok] of checks) { console.log(`${ok ? 'PASS' : 'FAIL'} ${label}`); assert.ok(ok, label); }
console.log(`${checks.length}/${checks.length} Session 8 checks passed`);
