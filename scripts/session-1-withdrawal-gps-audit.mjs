import fs from 'node:fs';

const read = (file) => fs.readFileSync(file, 'utf8');
const driver = read('apps/driver-app/app/index.tsx');
const wallet = read('apps/driver-app/components/DriverWallet.tsx');
const admin = read('apps/admin-web/src/App.tsx');
const adminPayout = read('apps/admin-web/src/DriverPayoutRequests.tsx');
const supabase = read('apps/driver-app/lib/supabase.ts');
const envExample = read('apps/driver-app/.env.example');
const appConfig = read('apps/driver-app/app.config.js');
const types = read('packages/shared/src/database.types.ts');
const liveLocationTask = read('apps/driver-app/tasks/live-location.ts');
const failures = [];
const checks = [
  ['Driver app has no payout request RPC or withdrawal form', !/driver_request_payout|submitPayoutRequest|payoutMethod|payoutDetails|إرسال طلب السحب/.test(driver + wallet) && !types.includes('driver_request_payout:')],
  ['Driver wallet reads earnings and cash custody through the authenticated wallet RPC', wallet.includes("supabase.rpc('driver_get_wallet')") && wallet.includes('earnings_balance_syp') && wallet.includes('cash_due_syp')],
  ['Driver wallet displays ledger history without enabling withdrawals', wallet.includes('history') && wallet.includes('طلب السحب غير متاح من تطبيق السائق حالياً')],
  ['Disabled admin payout queue stays out of navigation and its legacy component remains finance-guarded', !/<button className=\\{tab === 'driver_payouts'/.test(admin) && /tab === 'driver_payouts' && financeAccess && <DriverPayoutRequests \\/>/.test(admin)],
  ['Admin payout queue uses protected list/review RPCs', adminPayout.includes('admin_list_driver_payout_requests') && adminPayout.includes('admin_review_driver_payout_request') && types.includes('admin_review_driver_payout_request:')],
  ['Driver Supabase client reads Expo public URL and publishable key from environment', /EXPO_PUBLIC_SUPABASE_URL/.test(supabase) && /EXPO_PUBLIC_SUPABASE_ANON_KEY/.test(supabase)],
  ['Driver env template targets the expected Supabase project without embedding a key', /https:\/\/megrugtuidopwbuckpoo\.supabase\.co/.test(envExample) && /^EXPO_PUBLIC_SUPABASE_ANON_KEY=$/m.test(envExample)],
  ['Android Google Maps key is wired through build-time configuration', /GOOGLE_MAPS_API_KEY/.test(appConfig) && /^GOOGLE_MAPS_API_KEY=$/m.test(envExample)],
  ['Start shift checks Android location services and foreground permission', /hasServicesEnabledAsync/.test(driver) && /requestForegroundPermissionsAsync/.test(driver)],
  ['Dispatch GPS heartbeat reports Supabase RPC errors instead of swallowing them', driver.includes('تعذر مشاركة موقع الدوام مع الإدارة:') && liveLocationTask.includes('Dispatch GPS heartbeat failed:') && liveLocationTask.includes('Assignment location publish failed:')],
  ['Active delivery tracking checks that device GPS services are enabled', /خدمة GPS مغلقة في الهاتف/.test(driver)],
  ['Driver delivery confirmation uses OTP and GPS accuracy', driver.includes('driver_confirm_delivery') && driver.includes('p_accuracy_meters: position.coords.accuracy') && types.includes('driver_confirm_delivery:')],
];
for (const [label, passed] of checks) {
  console.log(`${passed ? 'PASS' : 'FAIL'} ${label}`);
  if (!passed) failures.push(label);
}
console.log(`\n${checks.length - failures.length}/${checks.length} checks passed`);
if (failures.length) process.exitCode = 1;
