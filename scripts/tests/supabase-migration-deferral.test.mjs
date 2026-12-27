import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('Supabase migration-dependent audits remain explicit and deferred until migration parity review', () => {
  const pkg = JSON.parse(read('package.json'));
  const verify = pkg.scripts.verify;
  const supabaseAudits = pkg.scripts['audit:supabase-migrations'];
  const deferredScripts = [
    'audit:session-43',
    'audit:session-1-withdrawal-gps',
    'audit:session-driver-profile',
    'audit:session-otp',
    'audit:session-wallet',
    'audit:session-8-final',
    'audit:session-driver-stats',
  ];
  for (const script of deferredScripts) {
    assert.ok(pkg.scripts[script], `missing explicit Supabase audit script: ${script}`);
    assert.ok(supabaseAudits.includes(`pnpm ${script}`), `Supabase audit group omits ${script}`);
    assert.doesNotMatch(verify, new RegExp(`pnpm ${script.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s|$)`));
  }
  assert.equal(fs.existsSync(path.join(root, 'supabase/migrations/20261223190000_session8_driver_profile_delivery_wallet_hardening.sql')), false);
  assert.equal(fs.existsSync(path.join(root, 'supabase/migrations/20261225000100_driver_daily_order_statistics.sql')), false);
  assert.match(read('README.md'), /pnpm audit:supabase-migrations/);
});
