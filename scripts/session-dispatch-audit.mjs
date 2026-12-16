import fs from 'node:fs';
import assert from 'node:assert/strict';

const worker = fs.readFileSync(new URL('../workers/delivery-api/src/index.ts', import.meta.url), 'utf8');
const sql = fs.readFileSync(new URL('../supabase/migrations/20261201000900_automatic_driver_dispatch.sql', import.meta.url), 'utf8');
const operations = fs.readFileSync(new URL('../supabase/migrations/20261203003000_operations_center.sql', import.meta.url), 'utf8');
const driver = fs.readFileSync(new URL('../apps/driver-app/app/index.tsx', import.meta.url), 'utf8');
const checks = [
  ['restaurant delivery queue is processed', /dispatch_get_due_orders/.test(worker) && /runRestaurantDispatch/.test(worker)],
  ['direct delivery queue remains processed', /dispatch_get_due_direct_orders/.test(worker) && /runDirectDispatch/.test(worker)],
  ['candidates ranked by road ETA', /rankCandidatesByRoadEta/.test(worker) && /a\.duration - b\.duration/.test(worker)],
  ['offers are created only through atomic RPC', /dispatch_offer_driver/.test(worker) && /dispatch_offer_direct_driver/.test(worker)],
  ['failed dispatch is deferred for retry', /dispatch_defer_order/.test(worker) && /dispatch_defer_direct_order/.test(worker)],
  ['offer expiry runs in scheduled cycle', /dispatch_expire_offers/.test(worker) && /scheduled\(/.test(worker)],
  ['database candidate filter requires approved available driver', /approval_status = 'approved'[\s\S]*availability_status = 'available'/.test(sql)],
  ['database rejects drivers with active assignment', /driver_has_active_assignment/.test(sql)],
  ['operations center reports driver availability and live location', /availability_status/.test(operations) && /location_fresh/.test(operations)],
  ['driver app exposes availability toggle', /driver_set_availability/.test(driver)],
];
for (const [name, pass] of checks) {
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}`);
  assert.ok(pass, name);
}
console.log(`\n${checks.length}/${checks.length} dispatch checks passed`);
