import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const types = read('packages/shared/src/database.types.ts');
const driverService = read('apps/driver-app/lib/driver-statistics.ts');
const adminService = read('apps/admin-web/src/lib/driver-statistics.ts');
const audit = read('docs/SUPABASE-AUDIT.md');
const tableStart = types.indexOf('driver_daily_order_stats:');
const tableEnd = types.indexOf('driver_documents:', tableStart);
const table = types.slice(tableStart, tableEnd);
const checks = [
  ['live database types include daily driver statistics table', table.includes('accepted_orders: number') && table.includes('stat_date: string') && table.includes('driver_id: string')],
  ['live database types include driver and staff statistics RPCs', types.includes('get_my_driver_order_statistics:') && types.includes('get_admin_driver_order_statistics:')],
  ['driver app service calls the self-only RPC with a date range', /get_my_driver_order_statistics/.test(driverService) && /p_from: fromDate/.test(driverService) && /p_to: toDate/.test(driverService)],
  ['admin service calls the staff RPC with a date range', /get_admin_driver_order_statistics/.test(adminService) && /p_from: fromDate/.test(adminService) && /p_to: toDate/.test(adminService)],
  ['live audit records the daily 03:15 UTC cleanup schedule', audit.includes('15 3 * * *') && audit.includes('driver_daily_order_stats')],
];
let failed = 0;
for (const [name, ok] of checks) {
  process.stdout.write(`${ok ? 'PASS' : 'FAIL'} ${name}\n`);
  if (!ok) failed++;
}
process.stdout.write(`\n${checks.length - failed}/${checks.length} checks passed\n`);
if (failed) process.exitCode = 1;
