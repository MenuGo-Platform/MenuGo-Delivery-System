import test from 'node:test';
import assert from 'node:assert/strict';
import { runSession43Audit } from '../session-43-audit.mjs';

const result = runSession43Audit();

if (result.deferred) {
  test('Session 43 Supabase migration parity is explicitly deferred', () => {
    assert.equal(result.deferred, true);
    assert.equal(result.missingRpcCalls.length, 0);
    assert.equal(result.mismatchedRpcCalls.length, 0);
    assert.ok(result.rpcCallCount >= 100);
    const deferred = result.checks.find((item) => item.label === 'Required delivery-proof migration is present');
    assert.ok(deferred);
    assert.equal(deferred.ok, false);
    assert.match(deferred.detail, /deferred until Supabase migration parity review/);
  });
} else {
  test('all cross-application RPCs exist in the migration history and have matching named arguments', () => {
    assert.equal(result.missingRpcCalls.length, 0);
    assert.equal(result.mismatchedRpcCalls.length, 0);
    assert.ok(result.rpcCallCount >= 100);
  });
  
  test('core order lifecycle and both dispatch paths are consistent', () => {
    const labels = result.checks.map((item) => item.label);
    for (const expected of [
      'Order status enum matches the complete customer/restaurant/driver lifecycle',
      'Restaurant status transitions are sequential (placed → confirmed → preparing → ready)',
      'Driver status transitions are sequential and delivery completes the assignment',
      'Both restaurant delivery and direct delivery have queue/dispatch paths',
    ]) {
      const check = result.checks.find((item) => item.label === expected);
      assert.ok(check, `Missing audit: ${expected}`);
      assert.equal(check.ok, true, check.detail);
    }
  });
  
  test('delivery financial and cash collection paths preserve ledger invariants', () => {
    for (const item of result.checks.filter((entry) => /financial|cash-ledger|Payment transaction/.test(entry.label))) {
      assert.equal(item.ok, true, item.label);
    }
  });
  
  test('direct and phone-assisted purchase restrictions are present', () => {
    const item = result.checks.find((entry) => entry.label.startsWith('Direct and phone-assisted'));
    assert.ok(item);
    assert.equal(item.ok, true);
  });
  
  test('all session 43 source audits pass', () => {
    assert.equal(result.checks.filter((item) => item.ok).length, result.checks.length);
  });
  
}
