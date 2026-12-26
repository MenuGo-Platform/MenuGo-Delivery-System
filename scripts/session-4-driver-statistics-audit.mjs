import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const migration = read('supabase/migrations/20261225000100_driver_daily_order_statistics.sql');
const driverService = read('apps/driver-app/lib/driver-statistics.ts');
const adminService = read('apps/admin-web/src/lib/driver-statistics.ts');
const checks = [
  ['daily stats table exists', /create table if not exists public\.driver_daily_order_stats/i.test(migration)],
  ['assignment idempotency unique key', /assignment_id uuid not null unique/i.test(migration)],
  ['assignment transition trigger', /after insert or update of status, driver_id/i.test(migration)],
  ['reassignment reversal is deferred until replacement exists', /create constraint trigger delivery_assignments_reverse_reassigned_driver_stats[\s\S]*deferrable initially deferred/i.test(migration) && /replacement\.status = 'accepted'/i.test(migration)],
  ['new accepted assignment is counted', /if new\.status = 'accepted' then/i.test(migration)],
  ['driver self-only RPC checks auth user', /where d\.user_id = auth\.uid\(\)/i.test(migration)],
  ['staff RPC checks staff role', /if not public\.is_company_staff\(\)/i.test(migration)],
  ['90-day date range enforced', /v_today - 89/i.test(migration)],
  ['cleanup deletes only statistics rows', /delete from public\.driver_daily_order_stats[\s\S]*accepted_at < now\(\) - interval '90 days'/i.test(migration)],
  ['cron job scheduled daily', /'15 3 \* \* \*'/i.test(migration)],
  ['driver app service calls driver RPC', /get_my_driver_order_statistics/i.test(driverService) && /p_from: fromDate/.test(driverService) && /p_to: toDate/.test(driverService)],
  ['admin service calls staff RPC', /get_admin_driver_order_statistics/i.test(adminService) && /p_from: fromDate/.test(adminService) && /p_to: toDate/.test(adminService)],
];
let failed = 0;
for (const [name, ok] of checks) {
  process.stdout.write(`${ok ? 'PASS' : 'FAIL'} ${name}\n`);
  if (!ok) failed++;
}
process.stdout.write(`\n${checks.length - failed}/${checks.length} checks passed\n`);
if (failed) process.exitCode = 1;
