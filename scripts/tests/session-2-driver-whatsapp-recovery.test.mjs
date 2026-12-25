import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const app = readFileSync(new URL('../../apps/driver-app/app/index.tsx', import.meta.url), 'utf8');

test('driver password recovery uses WhatsApp OTP send and verify', () => {
  assert.match(app, /purpose: 'password_recovery'/);
  assert.match(app, /action: 'send', purpose: 'password_recovery'/);
  assert.match(app, /action: 'verify', session_id: recoverySessionId/);
});

test('driver password recovery changes password only with verified proof', () => {
  assert.match(app, /action: 'reset_password', proof: recoveryProof, new_password: newPassword/);
  assert.match(app, /data\?\.verified !== true/);
  assert.match(app, /newPassword !== confirmPassword/);
});

test('legacy recovery secret UI and function are removed from driver app bundle', () => {
  assert.doesNotMatch(app, /recoverySecret|recover-driver-password|رمز الاستعادة السري/);
  assert.equal(existsSync(new URL('../../supabase/functions/recover-driver-password/index.ts', import.meta.url)), false);
});

test('normal phone and password sign-in remains available', () => {
  assert.match(app, /signInWithPassword\(\{ phone: phone\.trim\(\), password \}\)/);
});
