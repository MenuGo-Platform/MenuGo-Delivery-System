import fs from 'node:fs';
import assert from 'node:assert/strict';

const read = (file) => fs.readFileSync(file, 'utf8');
const driver = read('apps/driver-app/app/index.tsx');
const adminProfile = read('apps/admin-web/src/DriverProfileChangeRequests.tsx');
const adminNav = read('apps/admin-web/src/App.tsx');
const adminPayout = read('apps/admin-web/src/DriverPayoutRequests.tsx');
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
  ['disabled admin payout queue stays hidden and its legacy component remains finance-guarded', !/<button className=\{tab === 'driver_payouts'/.test(adminNav) && /tab === 'driver_payouts' && financeAccess && <DriverPayoutRequests \/>/.test(adminNav)],
  ['admin payout review RPC exists and UI uses it', dbTypes.includes('admin_review_driver_payout_request:') && adminPayout.includes('admin_review_driver_payout_request')],
  ['financial history and payout history tables remain in live schema types', dbTypes.includes('financial_account_entries:') && dbTypes.includes('driver_payout_requests:')],
  ['driver wallet is read-only', wallet.includes("supabase.rpc('driver_get_wallet')") && wallet.includes('طلب السحب غير متاح')],
];
for (const [label, ok] of checks) { console.log(`${ok ? 'PASS' : 'FAIL'} ${label}`); assert.ok(ok, label); }
console.log(`${checks.length}/${checks.length} Session 8 checks passed`);
