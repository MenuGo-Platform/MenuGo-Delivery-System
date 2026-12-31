import fs from 'node:fs';
const read = (file) => fs.readFileSync(file, 'utf8');
const driver = read('apps/driver-app/app/index.tsx');
const driverUi = read('apps/driver-app/components/DriverStatistics.tsx');
const driverStats = read('apps/driver-app/lib/driver-statistics.ts');
const admin = read('apps/admin-web/src/App.tsx');
const adminUi = read('apps/admin-web/src/DriverStatistics.tsx');
const checks = [
  ['driver statistics component is mounted in approved driver home', driver.includes('<DriverStatistics />')],
  ['driver component uses authenticated self-only statistics service', driverUi.includes('getDriverOrderStatistics')],
  ['driver displays today and current-month totals', driverUi.includes('طلبات اليوم') && driverUi.includes('طلبات هذا الشهر')],
  ['driver displays daily history', driverUi.includes('السجل اليومي') && driverUi.includes('row.date')],
  ['driver accepts date-only and timestamp-serialized dates safely', driverStats.includes('normalizeDateOnly') && driverUi.includes('normalizeDateOnly(row.date)') && driverStats.includes('toISOString().slice(0, 10)')],
  ['driver date display uses a valid YYYY-MM-DD parser', driverUi.includes(String.raw`const parts = /^(\\d{4})-(\\d{2})-(\\d{2})$/.exec(date)`)],
  ['driver wallet remains unmounted from the v24 baseline', !driver.includes('DriverWallet')],
  ['driver has loading, error, retry and refresh states', ['ActivityIndicator','role="status"','تعذر تحميل الإحصائيات','إعادة المحاولة','onRefresh'].every(x => driverUi.includes(x)) || (driverUi.includes('ActivityIndicator') && driverUi.includes('تعذر تحميل الإحصائيات') && driverUi.includes('إعادة المحاولة') && driverUi.includes('load(true)'))],
  ['admin statistics tab is restricted to operations access', admin.includes("operationsAccess && <button className={tab === 'driver_statistics'") && admin.includes("tab === 'driver_statistics' && operationsAccess")],
  ['admin component calls staff statistics service', adminUi.includes('getAdminDriverOrderStatistics')],
  ['admin supports custom date range', adminUi.includes('type="date"') && adminUi.includes('fromDate') && adminUi.includes('toDate')],
  ['admin displays daily/monthly/per-period totals', adminUi.includes('إجمالي اليوم') && adminUi.includes('إجمالي الشهر الحالي') && adminUi.includes('إجمالي الفترة المحددة')],
  ['admin shows per-driver performance rows', adminUi.includes('statistics.drivers.map') && adminUi.includes('driver.today_accepted_orders') && adminUi.includes('driver.month_accepted_orders')],
  ['admin loading, error, empty and retry states exist', adminUi.includes('جارٍ تحميل') && adminUi.includes('role="alert"') && adminUi.includes('لا توجد بيانات') && adminUi.includes('إعادة المحاولة')],
];
const triggerHardening = read('supabase/migrations/20261227214338_harden_security_definer_triggers.sql');
const triggerHardeningLower = triggerHardening.toLowerCase();
const triggerHardeningChecks = [
  ['daily accepted-order trigger is hardened when present', triggerHardeningLower.includes("to_regprocedure('public.record_driver_daily_accepted_order()')") && triggerHardeningLower.includes('alter function %s set search_path = %l')],
  ['SECURITY DEFINER trigger functions are revoked from API roles', triggerHardeningLower.includes("p.prorettype = 'trigger'::regtype") && triggerHardeningLower.includes('revoke execute on function %s from public, anon, authenticated, service_role')],
];
checks.push(...triggerHardeningChecks);
let failed=0;
for (const [name,ok] of checks) { console.log(`${ok?'PASS':'FAIL'} ${name}`); if(!ok) failed++; }
console.log(`\\n${checks.length-failed}/${checks.length} checks passed`);
if(failed) process.exitCode=1;
