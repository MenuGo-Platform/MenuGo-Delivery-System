import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { validatePnpmLockfile } from './lib/lockfile-validation.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const expectedVersion = '9.15.0';

if (manifest.packageManager !== `pnpm@${expectedVersion}`) {
  console.error(`[LOCKFILE] package.json must pin pnpm@${expectedVersion}; found ${manifest.packageManager ?? 'no packageManager field'}.`);
  process.exit(1);
}

const isWindows = process.platform === 'win32';
const candidates = isWindows
  ? [{ command: 'pnpm.cmd', prefix: [] }, { command: 'corepack.cmd', prefix: ['pnpm'] }, { command: 'corepack', prefix: ['pnpm'] }]
  : [{ command: 'pnpm', prefix: [] }, { command: 'corepack', prefix: ['pnpm'] }];

function run(command, args, options = {}) {
  return spawnSync(command, args, {
    cwd: rootDir,
    encoding: 'utf8',
    stdio: options.inherit ? 'inherit' : 'pipe',
    shell: isWindows,
    env: process.env,
  });
}

let selected;
let lastSetupFailure = '';
for (const candidate of candidates) {
  const result = run(candidate.command, [...candidate.prefix, '--version']);
  if (result.error || result.status !== 0) {
    lastSetupFailure = result.error?.message ?? (result.stderr ?? '').trim();
    continue;
  }
  const actualVersion = (result.stdout ?? '').trim().split(/\s+/).at(-1);
  if (actualVersion === expectedVersion) {
    selected = candidate;
    break;
  }
  lastSetupFailure = `${candidate.command} returned ${actualVersion || 'an unknown version'}, expected ${expectedVersion}.`;
}

if (!selected) {
  console.error(`[LOCKFILE] Could not start the required pnpm ${expectedVersion}.`);
  if (lastSetupFailure) console.error(`[LOCKFILE] Last setup error: ${lastSetupFailure}`);
  console.error('Install/activate the pinned version, then rerun this command:');
  console.error('  corepack enable');
  console.error(`  corepack prepare pnpm@${expectedVersion} --activate`);
  console.error('If Corepack cannot download it, run this script on a machine with access to registry.npmjs.org or use the GitHub Actions workflow Generate pnpm lockfile.');
  process.exit(1);
}

const pnpm = (args) => {
  const result = run(selected.command, [...selected.prefix, ...args], { inherit: true });
  if (result.error) {
    console.error(`[LOCKFILE] Failed to run ${selected.command}: ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) process.exit(result.status ?? 1);
};

console.log(`[LOCKFILE] Using pnpm ${expectedVersion}.`);
console.log('[LOCKFILE] Resolving dependencies and generating pnpm-lock.yaml.');
pnpm(['install', '--lockfile-only', '--no-frozen-lockfile']);

const lockfilePath = path.join(rootDir, 'pnpm-lock.yaml');
if (!existsSync(lockfilePath)) {
  console.error('[LOCKFILE] pnpm completed without creating pnpm-lock.yaml.');
  process.exit(1);
}

const errors = validatePnpmLockfile(readFileSync(lockfilePath, 'utf8'));
if (errors.length > 0) {
  console.error('[LOCKFILE] Generated file failed structural validation:');
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}

console.log('[LOCKFILE] Checking that the generated lockfile is frozen and up to date.');
pnpm(['install', '--lockfile-only', '--frozen-lockfile']);
console.log('[LOCKFILE] SUCCESS: review and commit pnpm-lock.yaml.');
console.log('[LOCKFILE] Run `pnpm install --frozen-lockfile` to test a full dependency installation.');
