import fs from 'node:fs';
import assert from 'node:assert/strict';

const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const app = read('apps/driver-app/app/index.tsx');
const task = read('apps/driver-app/tasks/live-location.ts');
const layout = read('apps/driver-app/app/_layout.tsx');
const config = read('apps/driver-app/app.config.js');
const supabase = read('apps/driver-app/lib/supabase.ts');
const driverEnv = read('apps/driver-app/.env.example');
const customer = read('apps/customer-web/src/App.tsx');
const admin = read('apps/admin-web/src/App.tsx');
const migration = read('supabase/migrations/20261202001300_live_driver_tracking.sql');
const checks = [
  ['driver app uses environment-based public Supabase URL and key', /EXPO_PUBLIC_SUPABASE_URL/.test(supabase) && /EXPO_PUBLIC_SUPABASE_ANON_KEY/.test(supabase)],
  ['driver environment template points to the intended Supabase project without embedding a key', /EXPO_PUBLIC_SUPABASE_URL=https:\/\/megrugtuidopwbuckpoo\.supabase\.co/.test(driverEnv) && /^EXPO_PUBLIC_SUPABASE_ANON_KEY=$/m.test(driverEnv)],
  ['Google Maps key is read from build environment', /process\.env\.GOOGLE_MAPS_API_KEY/.test(config)],
  ['react-native-maps plugin receives Android key when configured', /\['react-native-maps', \{ androidGoogleMapsApiKey: androidMapsKey \}\]/.test(config)],
  ['Google provider is explicit in the driver map', /provider=\{Platform\.OS === 'android' \? PROVIDER_GOOGLE : undefined\}/.test(app)],
  ['driver has a dedicated focus-my-location button', /تحديد موقعي على الخريطة/.test(app) && /animateToRegion/.test(app)],
  ['foreground location permission and GPS service are checked', /hasServicesEnabledAsync/.test(app) && /requestForegroundPermissionsAsync/.test(app)],
  ['accepted assignment publishes location to the live RPC', /driver_publish_live_location/.test(app)],
  ['background task is registered at root layout', /tasks\/live-location/.test(layout) && /defineTask/.test(task)],
  ['background task resolves only the signed-in driver accepted assignment', /auth\.getUser/.test(task) && /\.eq\('status', 'accepted'\)/.test(task)],
  ['customer tracking uses order-scoped RPC', /get_customer_live_driver_location/.test(customer)],
  ['management tracking uses staff RPC', /get_staff_live_driver_locations/.test(admin)],
  ['live location table is published to Supabase Realtime', /alter publication supabase_realtime add table public\.driver_live_locations/.test(migration)],
  ['live location RPC is restricted to authenticated clients', /revoke all on function public\.driver_publish_live_location[\s\S]*from public, anon/.test(migration) && /grant execute on function public\.driver_publish_live_location[\s\S]*to authenticated/.test(migration)],
];
for (const [name, pass] of checks) {
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}`);
  assert.ok(pass, name);
}
console.log(`\n${checks.length}/${checks.length} map/GPS checks passed`);
