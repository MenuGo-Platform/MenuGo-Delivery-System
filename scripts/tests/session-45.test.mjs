import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

test('driver app is aligned to stable Expo SDK 58 and React Native 0.88', () => {
  const pkg = JSON.parse(read('apps/driver-app/package.json'));
  assert.equal(pkg.dependencies.expo, '~58.1.5');
  assert.equal(pkg.dependencies.react, '19.3.0');
  assert.equal(pkg.dependencies['react-native'], '0.88.2');
  assert.equal(pkg.dependencies['expo-task-manager'], '~58.0.17');
  assert.equal(pkg.dependencies['expo-location'], '~58.0.24');
  assert.equal(pkg.dependencies['expo-notifications'], '~58.1.12');
  assert.equal(pkg.dependencies['expo-router'], '~58.1.2');
  assert.equal(pkg.dependencies['expo-dev-client'], '~58.0.23');
  assert.equal(pkg.dependencies['expo-linking'], '~58.0.18');
  assert.equal(pkg.dependencies['react-native-screens'], '~4.31.0');
  assert.equal(pkg.dependencies['react-native-maps'], '1.29.11');
  assert.equal(pkg.dependencies['react-dom'], '19.3.0');
  assert.equal(pkg.dependencies['react-native-web'], '^0.21.4');
  assert.equal(pkg.devDependencies.typescript, '~6.0.3');
});

test('Expo Router required native dependencies and development client are declared', () => {
  const pkg = JSON.parse(read('apps/driver-app/package.json'));
  for (const name of [
    'expo-dev-client', 'expo-linking', 'expo-constants', 'expo-status-bar',
    'react-native-safe-area-context', 'react-native-screens',
  ]) assert.ok(pkg.dependencies[name], `${name} must be declared`);
});

test('Android target API 36 is explicitly configured through Expo Build Properties', () => {
  const app = JSON.parse(read('apps/driver-app/app.json')).expo;
  const plugin = app.plugins.find((entry) => Array.isArray(entry) && entry[0] === 'expo-build-properties');
  assert.ok(plugin);
  assert.equal(plugin[1].android.compileSdkVersion, 37);
  assert.equal(plugin[1].android.targetSdkVersion, 36);
  assert.equal(plugin[1].ios.deploymentTarget, '16.4');
});

test('background task is registered from root layout before route navigation', () => {
  const layout = read('apps/driver-app/app/_layout.tsx');
  const task = read('apps/driver-app/tasks/live-location.ts');
  const route = read('apps/driver-app/app/index.tsx');
  assert.match(layout, /import ['"]\.\.\/tasks\/live-location['"]/);
  assert.match(task, /TaskManager\.defineTask/);
  assert.match(route, /import \{ LIVE_LOCATION_TASK \} from ['"]\.\.\/tasks\/live-location['"]/);
  assert.doesNotMatch(route, /TaskManager\.defineTask/);
});

test('SDK 58 notification handler uses banner and notification-list behavior', () => {
  const task = read('apps/driver-app/tasks/live-location.ts');
  assert.match(task, /shouldShowBanner:\s*true/);
  assert.match(task, /shouldShowList:\s*true/);
  assert.doesNotMatch(task, /shouldShowAlert:/);
});

test('EAS development profile builds a custom development client', () => {
  const eas = JSON.parse(read('apps/driver-app/eas.json'));
  assert.equal(eas.build.development.developmentClient, true);
  assert.equal(eas.build.production.environment, 'production');
  assert.equal(eas.build.production.android.buildType, 'app-bundle');
});

test('dynamic Expo config resolves the EAS project ID from the environment', () => {
  const configSource = read('apps/driver-app/app.config.js');
  assert.match(configSource, /EXPO_PUBLIC_EAS_PROJECT_ID/);
  assert.match(configSource, /extra:\s*\{/);
});

test('optional VAPID subject is blank in the Worker example until keys are configured', () => {
  const env = read('services/api/.dev.vars.example');
  assert.match(env, /^WEB_PUSH_VAPID_SUBJECT=$/m);
});

test('driver bundle export uses Expo CLI supported all-platform selector', () => {
  const pkg = JSON.parse(read('apps/driver-app/package.json'));
  assert.equal(pkg.scripts.build, 'expo export --platform all');
  assert.equal(pkg.scripts.export, 'expo export --platform all');
  assert.doesNotMatch(pkg.scripts.build, /android,ios/);
});
