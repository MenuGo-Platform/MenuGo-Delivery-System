import fs from 'node:fs';
const migration = fs.readFileSync('supabase/migrations/20261223190000_session8_driver_profile_delivery_wallet_hardening.sql','utf8');
const driver = fs.readFileSync('apps/driver-app/app/index.tsx','utf8');
const customer = fs.readFileSync('apps/customer-web/src/App.tsx','utf8');
const admin = fs.readFileSync('apps/admin-web/src/DeliveryProofReview.tsx','utf8');
const adminApp = fs.readFileSync('apps/admin-web/src/App.tsx','utf8');
const adminMigration = fs.readFileSync('supabase/migrations/20261223190000_session8_driver_profile_delivery_wallet_hardening.sql','utf8');
const checks = [
  ['OTP is stored as a hash and direct table access is revoked', migration.includes('code_hash text not null') && /revoke all on public\.delivery_confirmations from public, anon, authenticated/i.test(migration) && !/grant select on public\.delivery_confirmations/i.test(migration)],
  ['OTP is customer-owned and issued only for an active delivery', migration.includes('customer_id = auth.uid()') && migration.includes("v_order.status <> 'on_the_way'")],
  ['OTP expires and has a five-attempt limit', migration.includes("interval '20 minutes'") && migration.includes('attempts >= 5')],
  ['Driver completion validates OTP and GPS accuracy', migration.includes("p_code is null or p_code !~ '^[0-9]{6}$'") && migration.includes('p_accuracy_meters > 250')],
  ['Legacy delivered transition is blocked', /if p_new_status = 'delivered' then\s+raise exception/.test(migration)],
  ['Private proof-photo bucket is restricted to assigned drivers', migration.includes("values ('delivery-proofs', 'delivery-proofs', false") && migration.includes('delivery_proofs_driver_upload')],
  ['Customer UI can issue and display a delivery code', customer.includes("customer_issue_delivery_otp") && customer.includes('delivery-otp-code')],
  ['Driver UI submits the code and current GPS position', driver.includes("driver_confirm_delivery") && driver.includes('p_latitude: position.coords.latitude') && driver.includes('deliveryOtp')],
  ['Driver can capture and preview optional delivery proof', driver.includes('launchCameraAsync') && driver.includes('requestCameraPermissionsAsync') && driver.includes('proofImage')],
  ['Delivery proof uploads privately under the accepted assignment', driver.includes("from('delivery-proofs').upload(path, blob") && driver.includes('p_proof_storage_path: proofPath') && driver.includes("from('delivery-proofs').remove([proofPath])") && migration.includes('delivery_proofs_driver_upload') && migration.includes('delivery_proofs_driver_delete')],
  ['Admin proof listing is restricted to owner, admin and operations', adminMigration.includes('public.admin_list_delivery_proofs()') && adminMigration.includes("public.has_role('owner')") && adminMigration.includes("public.has_role('admin')") && adminMigration.includes("public.has_role('operations')") && adminMigration.includes('revoke all on function public.admin_list_delivery_proofs() from public, anon')],
  ['Admin proof images use temporary signed URLs and a staff-only storage policy', admin.includes('createSignedUrl(row.proof_storage_path, 300)') && adminMigration.includes('delivery_proofs_staff_read') && adminMigration.includes('for select to authenticated')],
  ['Admin panel is integrated into the management navigation', adminApp.includes("tab === 'delivery_proofs'") && adminApp.includes('<DeliveryProofReview />')],
];
for (const [name, ok] of checks) console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`);
const failed = checks.filter(([,ok])=>!ok).length;
console.log(`\nSession OTP audit: ${checks.length-failed}/${checks.length} passed.`);
if (failed) process.exitCode=1;
