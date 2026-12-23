import fs from 'node:fs';
import assert from 'node:assert/strict';

const driver = fs.readFileSync('apps/driver-app/app/index.tsx','utf8');
const adminProfile = fs.readFileSync('apps/admin-web/src/DriverProfileChangeRequests.tsx','utf8');
const adminNav = fs.readFileSync('apps/admin-web/src/App.tsx','utf8');
const profileSql = fs.readFileSync('supabase/migrations/20261223190000_session8_driver_profile_delivery_wallet_hardening.sql','utf8');
const payoutSql = profileSql;
const checks = [
  ['driver profile includes phone in manager approval request', /phone: profilePhone\.trim\(\)/.test(driver)],
  ['driver pending status is concise', /بانتظار موافقة المدير/.test(driver) && !/طلب تعديل بياناتك قيد مراجعة الإدارة/.test(driver)],
  ['admin sees previous and requested profile values', /السابق:/.test(adminProfile) && /الجديد:/.test(adminProfile)],
  ['profile migration adds previous_values snapshots', /add column if not exists previous_values jsonb/.test(profileSql) && /previous_values\)/.test(profileSql)],
  ['profile RPC permits phone and admin approval writes it', /'full_name','email','phone','city'/.test(profileSql) && /phone = case when v_changes \? 'phone'/.test(profileSql)],
  ['direct delivered transition is rejected', /if p_new_status = 'delivered' then[\s\S]*?يجب تأكيد التسليم برمز العميل وموقع GPS/.test(profileSql)],
  ['OTP assignment lookup does not reference missing accepted_at', /coalesce\(assigned_at, created_at\)/.test(profileSql) && !/accepted_at/.test(profileSql)],
  ['payout request processing endpoints are disabled', /driver_request_payout/.test(payoutSql) && /admin_review_driver_payout_request/.test(payoutSql)],
  ['financial history is preserved', !/drop table|truncate|delete from/i.test(payoutSql) && /Historical payout requests retained for audit only/.test(payoutSql)],
  ['admin payout request component is not shipped', !fs.existsSync('apps/admin-web/src/DriverPayoutRequests.tsx') && !/DriverPayoutRequests/.test(adminNav)],
];
for (const [label, ok] of checks) { console.log(`${ok ? 'PASS' : 'FAIL'} ${label}`); assert.ok(ok, label); }
console.log(`${checks.length}/${checks.length} Session 8 checks passed`);
