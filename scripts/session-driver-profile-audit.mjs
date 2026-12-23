import fs from 'node:fs';
import path from 'node:path';
const root = process.cwd();
const app = fs.readFileSync(path.join(root, 'apps/driver-app/app/index.tsx'), 'utf8');
const admin = fs.readFileSync(path.join(root, 'apps/admin-web/src/App.tsx'), 'utf8');
const review = fs.readFileSync(path.join(root, 'apps/admin-web/src/DriverProfileChangeRequests.tsx'), 'utf8');
const migration = fs.readFileSync(path.join(root, 'supabase/migrations/20261223190000_session8_driver_profile_delivery_wallet_hardening.sql'), 'utf8');
const checks = [
  ['driver profile form exposes vehicle type and plate', /نوع المركبة[\s\S]*?vehicleChoices[\s\S]*?رقم المركبة \/ اللوحة/.test(app)],
  ['driver profile form exposes make/model/color when vehicle is linked', /driver\?\.vehicle_id && <>[\s\S]*?الشركة المصنعة[\s\S]*?الموديل[\s\S]*?اللون/.test(app)],
  ['profile edits are submitted as an approval request', /submit_driver_profile_change_request/.test(app)],
  ['driver can edit phone through the manager approval request', /const proposed:[\s\S]*?phone: profilePhone\.trim\(\)/.test(app) && /value=\{profilePhone\} onChangeText=\{setProfilePhone\}/.test(app) && /رقم الهاتف/.test(app)],
  ['pending requests block duplicate submissions', /profileChangeStatus === 'pending'[\s\S]*?انتظر قرار المدير/.test(app)],
  ['admin tab is permission gated', /operationsAccess && <button className=\{tab === 'driver_profile_requests'/.test(admin)],
  ['admin tab renders the review component', /tab === 'driver_profile_requests' && operationsAccess && <DriverProfileChangeRequests \/>/.test(admin)],
  ['admin approval calls the review RPC', /admin_review_driver_profile_change_request/.test(review)],
  ['admin review supports approve and reject', /decision: 'approved' \| 'rejected'/.test(review)],
  ['admin review displays phone and changed values', /phone: 'رقم الهاتف'/.test(review) && /Object\.entries\(row\.requested_changes\)/.test(review)],
];
let failed = 0;
for (const [name, ok] of checks) { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); if (!ok) failed++; }
console.log(`\n${checks.length - failed}/${checks.length} profile workflow checks passed`);
if (failed) process.exit(1);
