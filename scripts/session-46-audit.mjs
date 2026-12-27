import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validatePnpmLockfile } from './lib/lockfile-validation.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => readFileSync(path.join(root, relative), 'utf8');
let passed = 0;
let failed = 0;
let blocked = 0;

function check(label, condition) {
  if (condition) {
    passed += 1;
    console.log(`PASS ${label}`);
  } else {
    failed += 1;
    console.error(`FAIL ${label}`);
  }
}

const manifest = JSON.parse(read('package.json'));
check('pnpm 9.15.0 is pinned by the root package manager field', manifest.packageManager === 'pnpm@9.15.0');
check('lockfile generation command is exposed', manifest.scripts?.['lockfile:generate'] === 'node scripts/generate-pnpm-lock.mjs');
check('lockfile preflight command is exposed', manifest.scripts?.['lockfile:check'] === 'node scripts/lockfile-preflight.mjs');
check('verify pipeline requires lockfile preflight', manifest.scripts?.verify?.includes('pnpm lockfile:check'));
check('generator invokes lockfile-only resolution without fabricating versions', read('scripts/generate-pnpm-lock.mjs').includes('--lockfile-only'));
check('generator verifies lockfile freshness with frozen mode', read('scripts/generate-pnpm-lock.mjs').includes('--frozen-lockfile'));
check('validator requires all nine workspace importers', read('scripts/lib/lockfile-validation.mjs').includes("'workers/delivery-api'"));
check('manual GitHub workflow is available', existsSync(path.join(root, '.github/workflows/generate-pnpm-lock.yml')));
check('lockfile tests are included by the root test glob', manifest.scripts?.test?.includes('scripts/tests/*.test.mjs'));
check('session 46 documentation and checklist exist', existsSync(path.join(root, 'docs/SESSION-46.md')) && existsSync(path.join(root, 'docs/SESSION-46-CHECKLIST.md')));

const lockfilePath = path.join(root, 'pnpm-lock.yaml');
if (!existsSync(lockfilePath)) {
  blocked += 1;
  console.error('BLOCKED pnpm-lock.yaml has not been generated; registry access is required.');
} else {
  const lockErrors = validatePnpmLockfile(read('pnpm-lock.yaml'));
  if (lockErrors.length > 0) {
    failed += lockErrors.length;
    for (const error of lockErrors) console.error(`FAIL ${error}`);
  } else {
    passed += 1;
    console.log('PASS pnpm-lock.yaml structure and workspace importers');
  }
}

console.log(`\nSession 46 audit: ${passed} passed, ${failed} failed, ${blocked} blocked.`);
if (failed > 0 || blocked > 0) process.exit(1);
