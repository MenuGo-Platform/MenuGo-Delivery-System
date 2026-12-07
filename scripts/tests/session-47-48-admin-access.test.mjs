import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative) => readFileSync(path.join(root, relative), 'utf8');

test('admin portal checks Supabase roles before enabling protected portal content', () => {
  const app = read('apps/admin-web/src/App.tsx');
  assert.match(app, /const \[hasPortalAccess, setHasPortalAccess\] = useState\(false\)/);
  assert.match(app, /const hasRecognizedRole = isOwnerOrAdmin \|\| accountant\.data === true \|\| operations\.data === true \|\| support\.data === true/);
  assert.match(app, /if \(\[owner, admin, accountant, operations, support\]\.some\(result => result\.error\)\)/);
  assert.match(app, /if \(!hasRecognizedRole\)\s*\{\s*await denyAccess\(\)/);
  assert.match(app, /if \(hasPortalAccess && accessReady && !supportOnly\) void loadAll\(\)/);
  assert.match(app, /\{!hasPortalAccess \? <section className="hero">/);
});

test('admin login does not expose a hard-coded administrator email or development session labels', () => {
  const app = read('apps/admin-web/src/App.tsx');
  assert.equal(app.includes('imis13syou@gmail.com'), false);
  assert.equal(app.includes('الجلسة 37'), false);
  assert.equal(app.includes('الجلسة 38'), false);
  for (const file of ['PlatformAnalytics.tsx', 'NotificationCenter.tsx', 'ReportsCenter.tsx', 'CustomerManagement.tsx', 'AdvertisingCampaigns.tsx']) {
    const source = read(`apps/admin-web/src/${file}`);
    assert.doesNotMatch(source, /الجلسة \d+/);
  }
  assert.match(app, /type="email" value=\{email\}/);
  assert.ok(app.includes('autoComplete="off"'));
});

test('CI installs only from a committed frozen lockfile before verification', () => {
  const workflow = read('.github/workflows/ci.yml');
  assert.match(workflow, /pnpm install --frozen-lockfile/);
  assert.match(workflow, /pnpm verify/);
  assert.match(workflow, /version: 9\.15\.0/);
  assert.match(workflow, /node-version: 22\.16\.0/);
});

test('lockfile workflow creates and validates a real lockfile without fabricating it in source', () => {
  const workflow = read('.github/workflows/generate-lockfile.yml');
  assert.match(workflow, /pnpm install --lockfile-only --no-frozen-lockfile/);
  assert.match(workflow, /pnpm install --lockfile-only --frozen-lockfile/);
  assert.match(workflow, /name: menugo-pnpm-lockfile/);
  assert.equal(existsSync(path.join(root, 'pnpm-lock.yaml')), false);
});

test('Pages deployment requires the frozen lockfile', () => {
  const workflow = read('.github/workflows/deploy-customer-pages.yml');
  assert.match(workflow, /pnpm install --frozen-lockfile/);
  assert.doesNotMatch(workflow, /pnpm install --no-frozen-lockfile/);
});
