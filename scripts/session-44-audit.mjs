import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const checks = [
  ['production deployment guide exists', 'supabase/operations/PRODUCTION-DEPLOYMENT.md'],
  ['production release checklist exists', 'docs/SESSION-44-CHECKLIST.md'],
  ['session report exists', 'docs/SESSION-44.md'],
  ['CI workflow exists', '.github/workflows/verify-project.yml'],
  ['CI requires frozen pnpm installation', '.github/workflows/verify-project.yml', 'pnpm install --frozen-lockfile'],
  ['CI runs the unified verification command', '.github/workflows/verify-project.yml', 'pnpm verify'],
  ['EAS preview and production profiles exist', 'eas.json'],
  ['customer web environment example exists', 'apps/customer-web/.env.example'],
  ['restaurant web environment example exists', 'apps/restaurant-web/.env.example'],
  ['admin web environment example exists', 'apps/admin-web/.env.example'],
  ['driver app environment example exists', 'apps/driver-app/.env.example'],
  ['API Worker local secrets template exists', 'services/api/.dev.vars.example'],
  ['direct Worker local secrets template exists', 'workers/delivery-api/.dev.vars.example'],
  ['environment preflight checker exists', 'scripts/production-preflight.mjs'],
  ['environment preflight tests exist', 'scripts/tests/production-preflight.test.mjs'],
  ['backup and restore guide exists', 'supabase/operations/BACKUP-RESTORE.md'],
];
let passed = 0;
for (const [label, relative, includes] of checks) {
  const target = path.join(root, relative);
  const exists = fs.existsSync(target);
  const valid = exists && (!includes || fs.readFileSync(target, 'utf8').includes(includes));
  console.log(`${valid ? 'PASS' : 'FAIL'} ${label}`);
  if (valid) passed += 1;
}
const ignore = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
const ignoreRulesOk = ignore.includes('.dev.vars.*') && ignore.includes('!.dev.vars.example');
console.log(`${ignoreRulesOk ? 'PASS' : 'FAIL'} local Worker secrets are ignored while example templates remain trackable`);
if (ignoreRulesOk) passed += 1;

const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const packageScriptsOk = packageJson.packageManager === 'pnpm@9.15.0'
  && packageJson.scripts?.['audit:session-44'] === 'node scripts/session-44-audit.mjs'
  && packageJson.scripts?.['preflight:help'] === 'node scripts/production-preflight.mjs --help';
console.log(`${packageScriptsOk ? 'PASS' : 'FAIL'} package manager and session 44 scripts are wired`);
if (packageScriptsOk) passed += 1;

const lockPath = path.join(root, 'pnpm-lock.yaml');
if (fs.existsSync(lockPath) && fs.statSync(lockPath).size > 0) {
  console.log('PASS pnpm-lock.yaml is present');
} else {
  console.log('BLOCKED pnpm-lock.yaml is not generated; frozen CI installation and reproducible release remain blocked.');
}

console.log(`\nSession 44 configuration audit: ${passed}/${checks.length + 2} structural checks passed.`);
console.log('Release status: NOT READY until pnpm-lock.yaml is generated, all builds pass, and remote staging/production checks are completed.');
if (passed !== checks.length + 2) process.exitCode = 1;
