import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative) => readFile(path.join(root, relative), 'utf8');

 test('three Vite applications retain their required GitHub Pages base paths', async () => {
  const expected = {
    'apps/customer-web/vite.config.ts': "base: '/MenuGo-Delivery-System/'",
    'apps/admin-web/vite.config.ts': "base: '/MenuGo-Delivery-System/admin-login/'",
    'apps/restaurant-web/vite.config.ts': "base: '/MenuGo-Delivery-System/restaurant/'",
  };
  for (const [file, setting] of Object.entries(expected)) assert.ok((await read(file)).includes(setting), `${file} must contain ${setting}`);
});

test('admin and restaurant branding uses Vite BASE_URL for subpath deployments', async () => {
  const adminHtml = await read('apps/admin-web/index.html');
  const restaurantHtml = await read('apps/restaurant-web/index.html');
  const restaurantApp = await read('apps/restaurant-web/src/App.tsx');
  assert.ok(adminHtml.includes('%BASE_URL%brand/menugo-mark.png'));
  assert.ok(restaurantHtml.includes('%BASE_URL%brand/menugo-mark.png'));
  assert.ok(restaurantApp.includes("${import.meta.env.BASE_URL}brand/menugo-mark.png"));
  assert.ok(await access(path.join(root, 'apps/restaurant-web/public/brand/menugo-mark.png')).then(() => true).catch(() => false));
});

test('Pages deployment is manual and packages all three portals only after successful builds', async () => {
  const workflow = await read('.github/workflows/deploy-customer-pages.yml');
  assert.ok(workflow.includes('workflow_dispatch:'));
  assert.doesNotMatch(workflow, /^\\s*push:/m, 'deployment must not run automatically during the pre-production audit');
  for (const app of ['customer-web', 'admin-web', 'restaurant-web']) {
    assert.ok(workflow.includes(`pnpm --filter @delivery/${app} build`), `missing ${app} build`);
  }
  assert.ok(workflow.includes('pnpm install --frozen-lockfile'));
  assert.ok(workflow.includes('needs: build'));
  assert.ok(workflow.includes('cp -R apps/admin-web/dist/. apps/customer-web/dist/admin-login/'));
  assert.ok(workflow.includes('cp -R apps/restaurant-web/dist/. apps/customer-web/dist/restaurant/'));
  assert.ok(workflow.includes('touch apps/customer-web/dist/.nojekyll'));
  assert.ok(workflow.includes('actions/deploy-pages@v4'));
});

test('customer public output includes the Jekyll bypass marker', async () => {
  await access(path.join(root, 'apps/customer-web/public/.nojekyll'));
});

test('web deployment workflow does not expose a service-role key', async () => {
  const workflow = await read('.github/workflows/deploy-customer-pages.yml');
  assert.doesNotMatch(workflow, /SERVICE_ROLE_KEY|service_role/i);
});
