import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { validatePnpmLockfile } from './lib/lockfile-validation.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packageJsonPath = path.join(rootDir, 'package.json');
const lockfilePath = path.join(rootDir, 'pnpm-lock.yaml');

const rootManifest = JSON.parse(readFileSync(packageJsonPath, 'utf8'));
const packageManager = rootManifest.packageManager;
if (packageManager !== 'pnpm@9.15.0') {
  console.error(`[LOCKFILE] Expected packageManager pnpm@9.15.0, found ${packageManager ?? 'not set'}.`);
  process.exit(1);
}

if (!existsSync(lockfilePath)) {
  console.error('[LOCKFILE] BLOCKED: pnpm-lock.yaml is missing.');
  console.error('Generate it from the repository root with:');
  console.error('  corepack enable');
  console.error('  corepack prepare pnpm@9.15.0 --activate');
  console.error('  pnpm install --lockfile-only --no-frozen-lockfile');
  console.error('Then validate with: pnpm install --frozen-lockfile');
  process.exit(1);
}

const content = readFileSync(lockfilePath, 'utf8');
const errors = validatePnpmLockfile(content);
if (errors.length > 0) {
  console.error('[LOCKFILE] BLOCKED: pnpm-lock.yaml failed structural validation.');
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}

console.log('[LOCKFILE] pnpm-lock.yaml exists and includes all required workspace importers.');
console.log('[LOCKFILE] This structural check does not replace pnpm install --frozen-lockfile.');
