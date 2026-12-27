import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

test('CI blocks missing lockfiles and uses frozen dependency installation', () => {
  const workflow = read('.github/workflows/verify-project.yml');
  const lockfilePreflight = read('scripts/lockfile-preflight.mjs');
  assert.match(lockfilePreflight, /pnpm-lock\.yaml is missing/);
  assert.match(workflow, /pnpm install --frozen-lockfile/);
  assert.match(workflow, /pnpm verify/);
});

test('EAS has preview and production environments', () => {
  const eas = JSON.parse(read('eas.json'));
  assert.equal(eas.build.preview.environment, 'preview');
  assert.equal(eas.build.preview.distribution, 'internal');
  assert.equal(eas.build.production.environment, 'production');
});

test('each app has an environment template with its required public configuration', () => {
  const customer = read('apps/customer-web/.env.example');
  const restaurant = read('apps/restaurant-web/.env.example');
  const admin = read('apps/admin-web/.env.example');
  const driver = read('apps/driver-app/.env.example');
  assert.match(customer, /VITE_RESTAURANT_DELIVERY_API_URL/);
  assert.match(customer, /VITE_DIRECT_DELIVERY_API_URL/);
  assert.match(customer, /VITE_WEB_PUSH_PUBLIC_KEY/);
  assert.match(restaurant, /VITE_SUPABASE_ANON_KEY/);
  assert.match(admin, /VITE_CUSTOMER_APP_URL/);
  assert.match(driver, /EXPO_PUBLIC_EAS_PROJECT_ID/);
});

test('Worker secret examples are trackable while private local files remain ignored', () => {
  const ignore = read('.gitignore');
  assert.match(ignore, /^\.dev\.vars\.\*$/m);
  assert.match(ignore, /^!\.dev\.vars\.example$/m);
  assert.match(read('services/api/.dev.vars.example'), /SUPABASE_SERVICE_ROLE_KEY=/);
  assert.match(read('workers/delivery-api/.dev.vars.example'), /SUPABASE_SERVICE_ROLE_KEY=/);
});

test('deployment guide states staging-first migration and backup order', () => {
  const guide = read('supabase/operations/PRODUCTION-DEPLOYMENT.md');
  assert.match(guide, /مشروع.*الاختبار/i);
  assert.match(guide, /supabase db push --dry-run/);
  assert.match(guide, /BACKUP-RESTORE\.md/);
  assert.match(guide, /لا تشغّل `supabase db reset` على الإنتاج/);
});
