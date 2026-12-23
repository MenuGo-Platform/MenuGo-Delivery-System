import fs from 'node:fs';

const driver = fs.readFileSync('apps/driver-app/app/index.tsx', 'utf8');
const admin = fs.readFileSync('apps/admin-web/src/App.tsx', 'utf8');
const supabase = fs.readFileSync('apps/driver-app/lib/supabase.ts', 'utf8');
const envExample = fs.readFileSync('apps/driver-app/.env.example', 'utf8');
const appConfig = fs.readFileSync('apps/driver-app/app.config.js', 'utf8');
const migration = fs.readFileSync('supabase/migrations/20261223190000_session8_driver_profile_delivery_wallet_hardening.sql', 'utf8');
const failures = [];
const checks = [
  ['Driver app has no payout request RPC or withdrawal form', !/driver_request_payout|submitPayoutRequest|payoutMethod|payoutDetails|طلب سحب الأرباح|إرسال طلب السحب/.test(driver)],
  ['Driver wallet keeps earnings and cash custody summary', /earnings_balance_syp/.test(driver) && /cash_due_syp/.test(driver)],
  ['Driver wallet hides legacy payout request and payment history rows', /kind !== 'payout_request'/.test(driver) && /entry_type !== 'driver_payment'/.test(driver)],
  ['Admin no longer imports or displays payout request management', !/DriverPayoutRequests|tab === 'payouts'|طلبات سحب أرباح السائقين/.test(admin)],
  ['Admin payout request component is removed', !fs.existsSync('apps/admin-web/src/DriverPayoutRequests.tsx')],
  ['Database migration disables withdrawal RPCs by name', /driver_request_payout/.test(migration) && /admin_list_driver_payout_requests/.test(migration) && /admin_review_driver_payout_request/.test(migration) && /drop function %s/.test(migration)],
  ['Database migration preserves historical payout rows and ledger', /retained for audit only/.test(migration) && !/drop table|truncate|delete from/i.test(migration) && /revoke insert, update, delete/.test(migration)],
  ['Driver Supabase client reads Expo public URL and publishable key from environment', /EXPO_PUBLIC_SUPABASE_URL/.test(supabase) && /EXPO_PUBLIC_SUPABASE_ANON_KEY/.test(supabase)],
  ['Driver env template targets the expected Supabase project without embedding a key', /https:\/\/megrugtuidopwbuckpoo\.supabase\.co/.test(envExample) && /^EXPO_PUBLIC_SUPABASE_ANON_KEY=$/m.test(envExample)],
  ['Android Google Maps key is wired through build-time configuration', /GOOGLE_MAPS_API_KEY/.test(appConfig) && /^GOOGLE_MAPS_API_KEY=$/m.test(envExample)],
  ['Start shift checks Android location services and foreground permission', /hasServicesEnabledAsync/.test(driver) && /requestForegroundPermissionsAsync/.test(driver)],
  ['Dispatch GPS heartbeat reports Supabase RPC errors instead of swallowing them', /تعذر حفظ موقعك في قاعدة البيانات/.test(driver)],
  ['Active delivery tracking checks that device GPS services are enabled', /خدمة GPS مغلقة في الهاتف/.test(driver)],
];
for (const [label, passed] of checks) {
  console.log(`${passed ? 'PASS' : 'FAIL'} ${label}`);
  if (!passed) failures.push(label);
}
console.log(`\n${checks.length - failures.length}/${checks.length} checks passed`);
if (failures.length) process.exitCode = 1;
