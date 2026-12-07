import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const customer = readFileSync(new URL('../../apps/customer-web/src/App.tsx', import.meta.url), 'utf8');
const admin = readFileSync(new URL('../../apps/admin-web/src/App.tsx', import.meta.url), 'utf8');
const adminCss = readFileSync(new URL('../../apps/admin-web/src/styles.css', import.meta.url), 'utf8');

test('customer order paths require a live Supabase session and open authentication dialog when absent', () => {
  assert.match(customer, /async function requireCustomerSession\(/);
  assert.match(customer, /if \(error \|\| !data\.session\) \{[\s\S]*setAuthOpen\(true\)/);
  for (const fn of ['createDirectDeliveryOrder', 'placeOrder', 'sendWhatsAppOrder', 'createPhoneOrder']) {
    const start = customer.indexOf(`async function ${fn}()`);
    assert.notEqual(start, -1, `${fn} exists`);
    const next = customer.indexOf('\n  async function ', start + 10);
    const body = customer.slice(start, next === -1 ? customer.length : next);
    assert.match(body, /requireCustomerSession\(/, `${fn} calls the session gate`);
  }
});

test('direct delivery optional purchase and notes are grouped without removing core route/contact fields', () => {
  assert.match(customer, /<details className="direct-delivery-extra">/);
  assert.match(customer, /موقع الاستلام/);
  assert.match(customer, /موقع التسليم/);
  assert.match(customer, /اسم جهة الاستلام/);
  assert.match(customer, /هاتف المستلم/);
  assert.match(customer, /السائق سيشتري الغرض نيابةً عني/);
});

test('manager portal alone contains public-site and dashboard navigation', () => {
  assert.match(admin, /admin-route-switch/);
  assert.match(admin, />الموقع<\/a>/);
  assert.match(admin, />لوحة التحكم<\/a>/);
  assert.match(admin, /managerBasePath/);
  assert.match(adminCss, /\.admin-route-switch/);
});
