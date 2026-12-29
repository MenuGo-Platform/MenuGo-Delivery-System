import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const root = process.cwd();
const checks = [];
const check = (name, pass, detail = '') => checks.push({ name, pass: Boolean(pass), detail });
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const customer = read('apps/customer-web/src/App.tsx');
const rootEnv = read('.env.example');
const customerEnv = read('apps/customer-web/.env.example');
const serviceConfig = read('services/api/wrangler.toml');
const directConfigPath = 'workers/delivery-api/wrangler.toml';
const directConfig = read(directConfigPath);
const directWorker = read('workers/delivery-api/src/index.ts');
const serviceWorker = read('services/api/src/index.ts');

check('Customer app uses a dedicated restaurant quote URL', customer.includes('VITE_RESTAURANT_DELIVERY_API_URL'));
check('Customer app uses a dedicated direct-delivery URL', customer.includes('VITE_DIRECT_DELIVERY_API_URL'));
check('Customer app no longer reads the legacy shared URL', !customer.includes('VITE_DELIVERY_API_URL'));
check('Both public API URLs are documented in root env example', rootEnv.includes('VITE_RESTAURANT_DELIVERY_API_URL') && rootEnv.includes('VITE_DIRECT_DELIVERY_API_URL'));
check('Both public API URLs are documented in customer env example', customerEnv.includes('VITE_RESTAURANT_DELIVERY_API_URL') && customerEnv.includes('VITE_DIRECT_DELIVERY_API_URL'));
check('Direct Worker Wrangler config is at project root', fs.existsSync(path.join(root, directConfigPath)) && !fs.existsSync(path.join(root, 'workers/delivery-api/src/wrangler.toml')));
check('Direct Worker Wrangler entrypoint resolves', directConfig.includes('main = "src/index.ts"') && fs.existsSync(path.join(root, 'workers/delivery-api/src/index.ts')));
check('Direct dispatch Worker retains its minute Cron and scheduled handler', directConfig.includes('crons = ["* * * * *"]') && directWorker.includes('scheduled('));
check('Delivery quote/notification Worker keeps automatic Cron disabled until provider and queue readiness are verified', !/^\\s*\\[triggers\\]/m.test(serviceConfig) && !/^\\s*crons\\s*=/m.test(serviceConfig));
check('Direct Worker CORS is exact allow-list, not wildcard', directWorker.includes('origins.includes(origin)') && !directWorker.includes("origin = '*'"));
check('Direct Worker validates coordinate ranges', directWorker.includes('Math.abs(point.latitude) <= 90') && directWorker.includes('Math.abs(point.longitude) <= 180'));
check('Direct Worker has a health endpoint', directWorker.includes("url.pathname === '/health'"));
check('Direct Worker has request and provider timeouts', (directWorker.match(/AbortSignal\.timeout\(12_000\)/g) ?? []).length >= 3);
check('Service Worker logs scheduled task failures', serviceWorker.includes('scheduled_task_failed'));
check('Deployment docs state the two-Worker URL split', read('workers/delivery-api/README.md').includes('VITE_RESTAURANT_DELIVERY_API_URL') && read('workers/delivery-api/README.md').includes('VITE_DIRECT_DELIVERY_API_URL'));
check('Session 41 documentation exists', fs.existsSync(path.join(root, 'docs/SESSION-41.md')));

const failed = checks.filter((item) => !item.pass);
for (const item of checks) {
  console.log(`${item.pass ? 'PASS' : 'FAIL'} ${item.name}${item.detail ? ` — ${item.detail}` : ''}`);
}
console.log(`\nSession 41 audit: ${checks.length - failed.length}/${checks.length} passed`);
if (failed.length) process.exit(1);
