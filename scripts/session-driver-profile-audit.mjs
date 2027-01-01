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

const vehicleMigration = read('supabase/migrations/20270101161000_driver_vehicle_model_color_required.sql');
const checks = [
  ['driver profile removes manufacturer and password fields', !app.includes('الشركة المصنعة') && !app.includes('vehicleMake') && !app.includes('profilePassword')],
  ['driver registration requires vehicle model and color', /طراز المركبة \*/.test(app) && /لون المركبة \*/.test(app)
    && /vehicle_model: vehicleModel\.trim\(\)/.test(app) && /vehicle_color: vehicleColor\.trim\(\)/.test(app)],
  ['driver profile editor includes model and color fields', /طراز المركبة \*/.test(app) && /لون المركبة \*/.test(app)
    && /model: vehicleModel\.trim\(\)/.test(app) && /color: vehicleColor\.trim\(\)/.test(app)],
  ['registration and profile governorates use a collapsed picker', app.includes('setGovernoratePickerVisible') && app.includes('setProfileGovernoratePickerVisible')
    && app.includes('styles.selectButton')],
  ['profile edits are submitted as an approval request', /submit_driver_profile_change_request/.test(app)],
  ['phone is explicitly read-only until a verified Auth-phone flow exists', /Phone is immutable in profile requests/.test(app) && /value=\{profilePhone\} editable=\{false\}/.test(app) && !/phone: profilePhone\.trim\(\)/.test(app)],
  ['pending requests block duplicate submissions', /profileChangeStatus === 'pending'[\s\S]*?انتظر قرار المدير/.test(app)],
  ['admin tab is permission gated', /operationsAccess && <button className=\{tab === 'driver_profile_requests'/.test(admin)],
  ['admin tab renders the review component', /tab === 'driver_profile_requests' && operationsAccess && <DriverProfileChangeRequests \/>/.test(admin)],
  ['admin approval calls the review RPC', /admin_review_driver_profile_change_request/.test(review)],
  ['admin review supports approve and reject', /decision: 'approved' \| 'rejected'/.test(review)],
  ['admin review displays requested values and marks previous values unavailable', /القيمة السابقة غير محفوظة/.test(review) && /Object\.entries\(row\.requested_changes\)/.test(review)],
  ['live table type confirms requested_changes exists without previous_values', profileTable.includes('requested_changes') && !profileTable.includes('previous_values')],
  ['driver registration server validates and persists model and color', vehicleMigration.includes('p_vehicle_model text')
    && vehicleMigration.includes('p_vehicle_color text') && vehicleMigration.includes('vehicle_model, vehicle_color')],
  ['driver approval copies model and color to the linked vehicle', vehicleMigration.includes('v_app.vehicle_model, v_app.vehicle_color')],
  ['profile approval supports governorate, model and color without manufacturer', vehicleMigration.includes("('full_name','email','governorate','city','vehicle_type','plate_number','model','color')")
    && vehicleMigration.includes("vehicle_color = case when v_changes ? 'color'")],
  ['generated driver application types include vehicle model and color', types.includes('vehicle_model: string | null') && types.includes('vehicle_color: string | null')],
];
let failed = 0;
for (const [name, ok] of checks) { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); if (!ok) failed++; }
console.log(`\n${checks.length - failed}/${checks.length} profile workflow checks passed`);
if (failed) process.exit(1);
