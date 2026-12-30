#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateWranglerConfig } from './production-preflight.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const checks = [];
function check(label, valid) {
  checks.push({ label, valid: Boolean(valid) });
  console.log(`${valid ? 'PASS' : 'FAIL'} ${label}`);
}

const rootPackage = JSON.parse(read('package.json'));
const driverPackage = JSON.parse(read('apps/driver-app/package.json'));
const appConfig = JSON.parse(read('apps/driver-app/app.json'));
const plugins = appConfig.expo.plugins;
const buildProperties = plugins.find((plugin) => Array.isArray(plugin) && plugin[0] === 'expo-build-properties');

check('Node engine supports Expo SDK 58 minimum (22.13+)', rootPackage.engines?.node === '>=22.13.0');
check('Expo SDK 58 dependency is declared', driverPackage.dependencies?.expo === '~58.1.5');
check('React 19.3 and React Native 0.88.2 match the SDK 58 current template/toolchain', driverPackage.dependencies?.react === '19.3.0' && driverPackage.dependencies?.['react-native'] === '0.88.2');
check('Expo location, notifications, router and task manager use SDK 58-compatible versions',
  driverPackage.dependencies?.['expo-location'] === '~58.0.24'
  && driverPackage.dependencies?.['expo-notifications'] === '~58.1.12'
  && driverPackage.dependencies?.['expo-router'] === '~58.1.2'
  && driverPackage.dependencies?.['expo-task-manager'] === '~58.0.17'
  && driverPackage.dependencies?.['expo-dev-client'] === '~58.0.23'
  && driverPackage.dependencies?.['expo-linking'] === '~58.0.18'
  && driverPackage.dependencies?.['react-native-screens'] === '~4.31.0'
  && driverPackage.dependencies?.['react-native-safe-area-context'] === '~5.11.1');
check('Expo web export dependencies are present', driverPackage.dependencies?.['react-dom'] === '19.3.0' && driverPackage.dependencies?.['react-native-web'] === '^0.21.4');
check('Driver export script uses the supported Expo all-platform selector', driverPackage.scripts?.build === 'expo export --platform all' && driverPackage.scripts?.export === 'expo export --platform all');
check('Expo Build Properties is installed and targets Android API 36',
  driverPackage.dependencies?.['expo-build-properties'] === '~58.0.12'
  && buildProperties?.[1]?.android?.compileSdkVersion === 37
  && buildProperties?.[1]?.android?.targetSdkVersion === 36);
check('EAS project ID is injected via dynamic Expo config', read('apps/driver-app/app.config.js').includes('EXPO_PUBLIC_EAS_PROJECT_ID'));
check('Background task bootstrap is imported by root layout', read('apps/driver-app/app/_layout.tsx').includes("../tasks/live-location"));
check('Background task is defined outside the route component', read('apps/driver-app/tasks/live-location.ts').includes('TaskManager.defineTask'));
check('Driver route reuses the central background task identifier', read('apps/driver-app/app/index.tsx').includes("../tasks/live-location"));
check('Notification handler uses SDK 58 foreground presentation fields',
  read('apps/driver-app/tasks/live-location.ts').includes('shouldShowBanner: true')
  && read('apps/driver-app/tasks/live-location.ts').includes('shouldShowList: true'));
check('EAS development, preview and production profiles exist in the driver app root',
  fs.existsSync(path.join(root, 'apps/driver-app/eas.json'))
  && Boolean(JSON.parse(read('apps/driver-app/eas.json')).build?.development?.developmentClient)
  && JSON.parse(read('apps/driver-app/eas.json')).build?.preview?.distribution === 'internal'
  && JSON.parse(read('apps/driver-app/eas.json')).build?.production?.environment === 'production');
check('Preflight validates Wrangler production configuration and VAPID parity',
  read('scripts/production-preflight.mjs').includes('validateWranglerConfig')
  && read('scripts/production-preflight.mjs').includes('validateWebPushPair')
  && read('scripts/production-preflight.mjs').includes('validateWebPushCompareRequirement')
  && read('scripts/production-preflight.mjs').includes('non-empty [triggers].crons'));
check('Session 45 test suite is included in verify', rootPackage.scripts?.verify?.includes('pnpm audit:session-45'));
check('Session 45 checklist and operations guide exist',
  fs.existsSync(path.join(root, 'docs/SESSION-45-CHECKLIST.md'))
  && fs.existsSync(path.join(root, 'docs/SESSION-45.md')));

for (const [target, file] of [
  ['api-worker', 'services/api/wrangler.toml'],
  ['direct-worker', 'workers/delivery-api/wrangler.toml'],
]) {
  const productionConfig = read(file);
  const productionResult = validateWranglerConfig(target, productionConfig);
  check(`${target} Wrangler production config passes preflight`, productionResult.errors.length === 0);

  const placeholderConfig = productionConfig.replace(
    /ROUTING_BASE_URL\s*=\s*"[^"]*"/,
    'ROUTING_BASE_URL = "https://router.example.com"',
  );
  const placeholderResult = validateWranglerConfig(target, placeholderConfig);
  const blockedPlaceholder = placeholderResult.errors.some((error) => error.includes('reserved example-domain placeholder'));
  check(`${target} Wrangler preflight rejects placeholder production URLs`, blockedPlaceholder);
}

const lockPath = path.join(root, 'pnpm-lock.yaml');
const lockReady = fs.existsSync(lockPath) && fs.statSync(lockPath).size > 0;
console.log(`${lockReady ? 'PASS' : 'BLOCKED'} pnpm-lock.yaml ${lockReady ? 'exists' : 'is still missing; frozen install and reproducible dependency validation remain blocked'}`);

const failed = checks.filter((item) => !item.valid);
console.log(`\nSession 45 source/config audit: ${checks.length - failed.length}/${checks.length} checks passed.`);
console.log(`Release dependency lock: ${lockReady ? 'PRESENT' : 'MISSING'}.`);
if (failed.length || !lockReady) process.exitCode = 1;
