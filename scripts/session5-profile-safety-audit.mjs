import fs from 'node:fs';
const driver = fs.readFileSync('apps/driver-app/app/index.tsx', 'utf8');
const admin = fs.readFileSync('apps/admin-web/src/DriverProfileChangeRequests.tsx', 'utf8');
const proposed = driver.match(/const proposed:\s*Record<string, string>\s*=\s*\{([\s\S]*?)\n\s*\};/);
const checks = [
  ['profile change payload excludes phone', !!proposed && !/\bphone\s*:/.test(proposed[1])],
  ['profile phone is rendered read-only', /value=\{profilePhone\} editable=\{false\}/.test(driver)],
  ['manager approval workflow remains connected', driver.includes('submit_driver_profile_change_request') && admin.includes('admin_review_driver_profile_change_request')],
  ['pending requests block duplicate submissions', /profileChangeStatus === 'pending'[\s\S]*?انتظر قرار المدير/.test(driver)],
  ['admin supports approve and reject', /decision: 'approved' \| 'rejected'/.test(admin)],
];
let failed = 0;
for (const [label, ok] of checks) { console.log(`${ok ? 'PASS' : 'FAIL'} ${label}`); if (!ok) failed++; }
console.log(`\n${checks.length - failed}/${checks.length} profile safety checks passed`);
if (failed) process.exitCode = 1;
