import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { runSession43Audit } from '../session-43-audit.mjs';

const read = (file) => fs.readFileSync(file, 'utf8');
const result = runSession43Audit();
const types = read('packages/shared/src/database.types.ts');
const admin = read('apps/admin-web/src/App.tsx');
const restaurant = read('apps/restaurant-web/src/App.tsx');
const customer = read('apps/customer-web/src/App.tsx');
const driver = read('apps/driver-app/app/index.tsx');

test('all cross-application RPCs exist in live generated types and have matching named arguments', () => {
  assert.equal(result.missingRpcCalls.length, 0, JSON.stringify(result.missingRpcCalls, null, 2));
  assert.equal(result.mismatchedRpcCalls.length, 0, JSON.stringify(result.mismatchedRpcCalls, null, 2));
  assert.ok(result.rpcCallCount >= 100);
});

test('core order lifecycle and both dispatch paths match the live schema', () => {
  assert.ok(types.includes('orders: {'));
  assert.ok(types.includes('delivery_assignments: {'));
  assert.ok(types.includes('restaurant_update_order_status:'));
  assert.ok(types.includes('driver_update_delivery_status:'));
  assert.ok(types.includes('admin_assign_driver_to_order:'));
  assert.ok(types.includes('driver_respond_to_assignment:'));
  assert.ok(restaurant.includes('restaurant_update_order_status'));
  assert.ok(admin.includes('admin_assign_driver_to_order'));
  assert.ok(driver.includes('driver_respond_to_assignment'));
});

test('delivery financial and cash collection paths preserve ledger tables and RPCs', () => {
  assert.ok(types.includes('financial_account_entries:'));
  assert.ok(types.includes('admin_record_order_cash_collection:'));
  assert.ok(types.includes('admin_post_delivered_order_financials:'));
  assert.ok(types.includes('driver_get_wallet:'));
});

test('direct and phone-assisted purchase paths match the live RPC contract', () => {
  assert.ok(types.includes('phone_order_details:'));
  assert.ok(types.includes('create_customer_order_with_fulfillment_session23:'));
  assert.ok(types.includes('create_customer_whatsapp_order_session23:'));
  assert.ok(customer.includes('create_customer_order_with_fulfillment_session23'));
  assert.ok(customer.includes('create_customer_whatsapp_order_session23'));
});

test('all session 43 live-schema source audits pass', () => {
  assert.ok(result.checks.length >= 5);
  for (const check of result.checks) assert.equal(check.ok, true, check.label);
});
