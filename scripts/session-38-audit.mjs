import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const checks = [];
const check = (name, passed, detail = '') => checks.push({ name, passed: Boolean(passed), detail });
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');

for (const app of ['customer-web', 'restaurant-web', 'admin-web']) {
  const main = read(`apps/${app}/src/main.tsx`);
  check(`${app}: FeedbackProvider`, main.includes('FeedbackProvider'));
  check(`${app}: brand mark`, fs.existsSync(path.join(root, `apps/${app}/public/brand/menugo-mark.png`)));
}

const webSourceFiles = [];
for (const app of ['customer-web', 'restaurant-web', 'admin-web']) {
  const base = path.join(root, `apps/${app}/src`);
  const visit = dir => {
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, item.name);
      if (item.isDirectory()) visit(full);
      else if (/\.(tsx?|jsx?)$/.test(item.name)) webSourceFiles.push(full);
    }
  };
  visit(base);
}
const browserDialogs = /\bwindow\.(?:alert|confirm|prompt)\s*\(|\b(?:alert|confirm|prompt)\s*\(/g;
const offending = webSourceFiles.flatMap(file => {
  const source = fs.readFileSync(file, 'utf8');
  return [...source.matchAll(browserDialogs)].filter(match => !source.slice(Math.max(0, match.index - 30), match.index).includes('installPrompt.')).map(match => `${path.relative(root, file)}:${match.index}`);
});
check('No browser alert/confirm/prompt dialogs in web source', offending.length === 0, offending.join(', '));

const manifest = JSON.parse(read('apps/customer-web/public/manifest.webmanifest'));
check('Customer PWA manifest has standalone mode', manifest.display === 'standalone' && manifest.start_url && manifest.scope === './');
check('Customer PWA icons exist', manifest.icons.every(icon => fs.existsSync(path.join(root, 'apps/customer-web/public', icon.src.replace(/^\//, '')))));
check('Customer service worker excludes Supabase APIs', /rest\\\/v1\|auth\\\/v1\|functions\\\/v1/.test(read('apps/customer-web/public/service-worker.js')));
check('Driver app icon assets exist', ['icon.png', 'splash.png', 'adaptive-icon.png'].every(name => fs.existsSync(path.join(root, 'apps/driver-app/assets', name))));
check('Restaurant portal supports logo uploads', /uploadRestaurantLogo/.test(read('apps/restaurant-web/src/App.tsx')) && /logo_path/.test(read('apps/restaurant-web/src/App.tsx')));
check('Admin supports company-managed restaurant logo uploads', /uploadSelectedLogo/.test(read('apps/admin-web/src/RestaurantManagement.tsx')) && /logo_path/.test(read('apps/admin-web/src/RestaurantManagement.tsx')));
check('Shared feedback package is declared in web apps', ['customer-web', 'restaurant-web', 'admin-web'].every(app => JSON.parse(read(`apps/${app}/package.json`)).dependencies['@delivery/ui'] === 'workspace:*'));

const failed = checks.filter(item => !item.passed);
for (const item of checks) console.log(`${item.passed ? 'PASS' : 'FAIL'} ${item.name}${item.detail ? ` — ${item.detail}` : ''}`);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
if (failed.length) process.exitCode = 1;
