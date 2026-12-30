import test from 'node:test';
import assert from 'node:assert/strict';
import { parseEnvFile, parseWranglerToml, validateEnvironment, validateWranglerConfig, validateWebPushCompareRequirement, validateWebPushPair } from '../production-preflight.mjs';

test('environment parser supports comments, export, quotes and empty values', () => {
  const parsed = parseEnvFile(`\n# comment\nexport A=hello\nB="https://example.com/path"\nC='secret value'\nD= # empty\n`);
  assert.equal(parsed.A, 'hello');
  assert.equal(parsed.B, 'https://example.com/path');
  assert.equal(parsed.C, 'secret value');
  assert.equal(parsed.D, '');
});

test('customer web requires both API endpoints and valid HTTPS URLs', () => {
  const result = validateEnvironment('customer-web', {
    VITE_SUPABASE_URL: 'https://project.supabase.co',
    VITE_SUPABASE_ANON_KEY: 'public-anon-key',
    VITE_RESTAURANT_DELIVERY_API_URL: 'https://restaurant-api.menugo.com',
    VITE_DIRECT_DELIVERY_API_URL: 'https://direct-api.menugo.com',
  });
  assert.deepEqual(result.errors, []);
  assert.equal(result.warnings.length, 1);
});

test('customer web rejects insecure URLs', () => {
  const result = validateEnvironment('customer-web', {
    VITE_SUPABASE_URL: 'http://project.supabase.co',
    VITE_SUPABASE_ANON_KEY: 'public-anon-key',
    VITE_RESTAURANT_DELIVERY_API_URL: 'https://restaurant-api.menugo.com',
    VITE_DIRECT_DELIVERY_API_URL: 'https://direct-api.menugo.com',
  });
  assert.ok(result.errors.some((error) => error.includes('HTTPS')));
});

test('driver app requires the EAS project ID for Push registration', () => {
  const result = validateEnvironment('driver-app', {
    EXPO_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
    EXPO_PUBLIC_SUPABASE_ANON_KEY: 'public-anon-key',
  });
  assert.ok(result.errors.some((error) => error.includes('EXPO_PUBLIC_EAS_PROJECT_ID')));
});

test('worker rejects wildcard CORS and public service role values', () => {
  const result = validateEnvironment('direct-worker', {
    SUPABASE_URL: 'https://project.supabase.co',
    SUPABASE_ANON_KEY: 'anon',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role',
    CORS_ORIGIN: '*',
    ROUTING_BASE_URL: 'https://router.menugo.com',
    VITE_SUPABASE_SERVICE_ROLE_KEY: 'should-never-be-public',
  });
  assert.ok(result.errors.some((error) => error.includes('wildcard')));
  assert.ok(result.errors.some((error) => error.includes('VITE_SUPABASE_SERVICE_ROLE_KEY')));
});

test('worker accepts exact HTTPS origin allow-list and complete credentials', () => {
  const result = validateEnvironment('direct-worker', {
    SUPABASE_URL: 'https://project.supabase.co',
    SUPABASE_ANON_KEY: 'anon',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role',
    CORS_ORIGIN: 'https://menu.menugo.com,https://admin.menugo.com',
    ROUTING_BASE_URL: 'https://router.menugo.com',
  });
  assert.deepEqual(result.errors, []);
});

test('API worker rejects partially configured provider integrations', () => {
  const result = validateEnvironment('api-worker', {
    SUPABASE_URL: 'https://project.supabase.co',
    SUPABASE_ANON_KEY: 'anon',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role',
    CORS_ORIGIN: 'https://menu.menugo.com',
    ROUTING_BASE_URL: 'https://router.menugo.com',
    DISPATCH_SECRET: 'dispatch-secret',
    NOTIFICATION_WORKER_SECRET: 'notifications-secret',
    TWILIO_ACCOUNT_SID: 'sid',
  });
  assert.ok(result.errors.some((error) => error.includes('Twilio SMS')));
});

test('unknown target returns a clear validation error', () => {
  const result = validateEnvironment('unknown', {});
  assert.ok(result.errors[0].includes('Unknown target'));
});

test('production preflight rejects reserved example domains', () => {
  const result = validateEnvironment('customer-web', {
    VITE_SUPABASE_URL: 'https://project.supabase.co',
    VITE_SUPABASE_ANON_KEY: 'public-anon-key',
    VITE_RESTAURANT_DELIVERY_API_URL: 'https://your-customer-domain.example',
    VITE_DIRECT_DELIVERY_API_URL: 'https://direct-api.menugo.com',
  });
  assert.ok(result.errors.some((error) => error.includes('example-domain placeholder')));
});


test('Wrangler production config rejects placeholder origins and router endpoints', () => {
  const result = validateWranglerConfig('api-worker', `
name = "delivery-management-api"
main = "src/index.ts"
compatibility_date = "2026-12-01"
[vars]
APP_ENV = "production"
CORS_ORIGIN = "https://your-customer-domain.example"
ROUTING_BASE_URL = "https://router.example.com"
[triggers]
crons = ["* * * * *"]
`);
  assert.ok(result.errors.some((error) => error.includes('placeholder')));
  assert.ok(result.errors.some((error) => error.includes('reserved example-domain')));
});

test('Wrangler config requires correct worker identity, entrypoint, HTTPS origins and no secrets in vars', () => {
  const result = validateWranglerConfig('direct-worker', `
name = "wrong-worker-name"
main = "src/wrong.ts"
compatibility_date = "2026-12-01"
[vars]
APP_ENV = "production"
CORS_ORIGIN = "*"
ROUTING_BASE_URL = "https://router.menugo.example"
SUPABASE_SERVICE_ROLE_KEY = "must-not-be-here"
[triggers]
crons = ["* * * * *"]
`);
  assert.ok(result.errors.some((error) => error.includes('Wrangler name')));
  assert.ok(result.errors.some((error) => error.includes('main')));
  assert.ok(result.errors.some((error) => error.includes('wildcard')));
  assert.ok(result.errors.some((error) => error.includes('secret')));
});

test('valid Wrangler config passes structural production checks', () => {
  const result = validateWranglerConfig('api-worker', `
name = "delivery-management-api"
main = "src/index.ts"
compatibility_date = "2026-12-01"
[vars]
APP_ENV = "production"
CORS_ORIGIN = "https://menu.menugo.com,https://www.menugo.com"
ROUTING_BASE_URL = "https://router.menugo.com"
SCHEDULED_JOBS_ENABLED = "false"
[triggers]
crons = ["* * * * *"]
`);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings, []);
});

test('API Worker rejects scheduled processing when explicitly enabled', () => {
  const result = validateWranglerConfig('api-worker', `
name = "delivery-management-api"
main = "src/index.ts"
compatibility_date = "2026-12-01"
[vars]
APP_ENV = "production"
CORS_ORIGIN = "https://menu.menugo.com"
ROUTING_BASE_URL = "https://router.menugo.com"
SCHEDULED_JOBS_ENABLED = "true"
[triggers]
crons = ["* * * * *"]
`);
  assert.ok(result.errors.some((error) => error.includes('scheduled queue processing must remain disabled')));
});

test('Worker cron schedule is required for scheduled dispatch and notification processing', () => {
  const result = validateWranglerConfig('api-worker', `
name = \"delivery-management-api\"
main = \"src/index.ts\"
compatibility_date = \"2026-12-01\"
[vars]
APP_ENV = \"production\"
CORS_ORIGIN = \"https://menu.menugo.com\"
ROUTING_BASE_URL = \"https://router.menugo.com\"
`);
  assert.ok(result.errors.some((error) => error.includes('crons schedule')));
});

test('configured Worker Web Push requires a customer environment comparison file', () => {
  assert.equal(validateWebPushCompareRequirement({ WEB_PUSH_VAPID_PUBLIC_KEY: 'public', WEB_PUSH_VAPID_PRIVATE_KEY: 'private', WEB_PUSH_VAPID_SUBJECT: 'mailto:push@menugo.com' }, false).length, 1);
  assert.deepEqual(validateWebPushCompareRequirement({}, false), []);
});

test('Web Push public keys must match across customer and API Worker settings', () => {
  assert.deepEqual(validateWebPushPair(
    { VITE_WEB_PUSH_PUBLIC_KEY: 'public-key' },
    { WEB_PUSH_VAPID_PUBLIC_KEY: 'public-key', WEB_PUSH_VAPID_PRIVATE_KEY: 'private-key', WEB_PUSH_VAPID_SUBJECT: 'mailto:push@menugo.com' },
  ), []);
  assert.ok(validateWebPushPair(
    { VITE_WEB_PUSH_PUBLIC_KEY: 'public-key-A' },
    { WEB_PUSH_VAPID_PUBLIC_KEY: 'public-key-B', WEB_PUSH_VAPID_PRIVATE_KEY: 'private-key', WEB_PUSH_VAPID_SUBJECT: 'mailto:push@menugo.com' },
  ).some((error) => error.includes('does not match')));
});

test('Wrangler TOML parser reads only [vars] values and top-level metadata', () => {
  const result = parseWranglerToml('name = "worker-a"\nmain = "src/index.ts"\n[vars]\nCORS_ORIGIN = "https://menu.menugo.com"\n[triggers]\ncrons = ["* * * * *"]');
  assert.equal(result.top.name, 'worker-a');
  assert.equal(result.vars.CORS_ORIGIN, 'https://menu.menugo.com');
  assert.ok(result.sections.has('triggers'));
});
