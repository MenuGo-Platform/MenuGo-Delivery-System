import fs from 'node:fs';
import path from 'node:path';
const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const app = read('apps/driver-app/app/index.tsx');
const admin = read('apps/admin-web/src/App.tsx');
const review = read('apps/admin-web/src/DriverProfileChangeRequests.tsx');
const types = read('packages/shared/src/database.types.ts');
const profileStart = types.indexOf('driver_profile_change_requests:');
const profileEnd = types.indexOf('driver_documents:', profileStart);
const profileTable = types.slice(profileStart, profileEnd);
const checks = [
  ['driver profile form exposes vehicle type and plate', /نوع المركبة[\s\S]*?vehicleChoices[\s\S]*?رقم المركبة \/ اللوحة/.test(app)],
  ['driver profile form exposes make/model/color when vehicle is linked', /!!driver\?\.vehicle_id && <>[\s\S]*?الشركة المصنعة[\s\S]*?الطراز[\s\S]*?اللون/.test(app)],
  ['profile edits are submitted as an approval request', /submit_driver_profile_change_request/.test(app)],
  ['phone is explicitly read-only until a verified Auth-phone flow exists', /Phone is immutable in profile requests/.test(app) && /value=\{profilePhone\} editable=\{false\}/.test(app) && !/phone: profilePhone\.trim\(\)/.test(app)],
  ['pending requests block duplicate submissions', /profileChangeStatus === 'pending'[\s\S]*?انتظر قرار المدير/.test(app)],
  ['admin tab is permission gated', /operationsAccess && <button className=\{tab === 'driver_profile_requests'/.test(admin)],
  ['admin tab renders the review component', /tab === 'driver_profile_requests' && operationsAccess && <DriverProfileChangeRequests \/>/.test(admin)],
  ['admin approval calls the review RPC', /admin_review_driver_profile_change_request/.test(review)],
  ['admin review supports approve and reject', /decision: 'approved' \| 'rejected'/.test(review)],
  ['admin review displays requested values and marks previous values unavailable', /القيمة السابقة غير محفوظة/.test(review) && /Object\.entries\(row\.requested_changes\)/.test(review)],
  ['live table type confirms requested_changes exists without previous_values', profileTable.includes('requested_changes') && !profileTable.includes('previous_values')],
];
let failed = 0;
for (const [name, ok] of checks) { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); if (!ok) failed++; }
console.log(`\n${checks.length - failed}/${checks.length} profile workflow checks passed`);
if (failed) process.exit(1);
