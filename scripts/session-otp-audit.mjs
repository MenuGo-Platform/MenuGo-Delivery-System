import fs from 'node:fs';
const read = (file) => fs.readFileSync(file, 'utf8');
const types = read('packages/shared/src/database.types.ts');
const driver = read('apps/driver-app/app/index.tsx');
const customer = read('apps/customer-web/src/App.tsx');
const admin = read('apps/admin-web/src/DeliveryProofReview.tsx');
const adminApp = read('apps/admin-web/src/App.tsx');
const audit = read('docs/SUPABASE-AUDIT.md');
const checks = [
  ['live schema includes hashed delivery confirmation records', types.includes('delivery_confirmations:') && types.includes('code_hash: string') && types.includes('expires_at: string') && types.includes('attempts: number')],
  ['customer and driver OTP RPCs exist in generated live types', types.includes('customer_issue_delivery_otp:') && types.includes('driver_confirm_delivery:')],
  ['customer UI can issue and display a delivery code', customer.includes('customer_issue_delivery_otp') && customer.includes('delivery-otp-code')],
  ['driver completion submits the OTP and GPS accuracy', driver.includes('driver_confirm_delivery') && driver.includes('p_latitude: position.coords.latitude') && driver.includes('p_accuracy_meters: position.coords.accuracy')],
  ['driver can capture and preview optional delivery proof', driver.includes('launchCameraAsync') && driver.includes('requestCameraPermissionsAsync') && driver.includes('proofImage')],
  ['delivery proof uploads use the private delivery-proofs bucket', driver.includes("from('delivery-proofs').upload(path, blob") && driver.includes('p_proof_storage_path: proofPath') && audit.includes('delivery-proofs') && audit.includes('private')],
  ['admin proof listing RPC exists and is used by the panel', types.includes('admin_list_delivery_proofs:') && admin.includes('admin_list_delivery_proofs')],
  ['admin proof images use temporary signed URLs', admin.includes('createSignedUrl(row.proof_storage_path, 300)')],
  ['admin panel is integrated into the management navigation', adminApp.includes("tab === 'delivery_proofs'") && adminApp.includes('<DeliveryProofReview />')],
  ['live audit confirms customer ownership, OTP expiry and GPS accuracy controls', audit.includes('20 minutes') && audit.includes('250 meters') && audit.includes('customer_id = auth.uid()')],
];
for (const [name, ok] of checks) console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`);
const failed = checks.filter(([,ok])=>!ok).length;
console.log(`\nSession OTP audit: ${checks.length-failed}/${checks.length} passed.`);
if (failed) process.exitCode=1;
