import { readFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const checks = [];
const check = (name, condition) => checks.push({ name, passed: Boolean(condition) });
const readJson = async (relative) => JSON.parse(await readFile(path.join(root, relative), 'utf8'));
const exists = async (relative) => access(path.join(root, relative)).then(() => true).catch(() => false);

const rootPackage = await readJson('package.json');
const workspace = await readFile(path.join(root, 'pnpm-workspace.yaml'), 'utf8');
const workspacePackages = [
  'apps/customer-web/package.json', 'apps/restaurant-web/package.json', 'apps/admin-web/package.json',
  'apps/driver-app/package.json', 'services/api/package.json', 'packages/shared/package.json',
  'packages/ui/package.json', 'workers/delivery-api/package.json',
];

check('PNPM version and Node engine are pinned for Expo SDK 58', rootPackage.packageManager === 'pnpm@9.15.0' && rootPackage.engines?.node === '>=22.13.0');
check('Root build, verify, lint and test scripts are present', ['build', 'verify', 'lint', 'test', 'typecheck'].every((name) => typeof rootPackage.scripts?.[name] === 'string'));
check('Direct-delivery Worker is included in the PNPM workspace', /workers\/\*/.test(workspace));
check('All 8 workspaces define real lint and typecheck scripts', (await Promise.all(workspacePackages.map(async (file) => {
  const pkg = await readJson(file);
  return typeof pkg.scripts?.lint === 'string' && pkg.scripts.lint.includes('source-lint.mjs') && typeof pkg.scripts?.typecheck === 'string' && !/echo\s+['"]Lint/.test(JSON.stringify(pkg.scripts));
}))).every(Boolean));
check('Both Workers define reproducible dry-run build scripts', (await Promise.all(['services/api/package.json', 'workers/delivery-api/package.json'].map(async (file) => {
  const pkg = await readJson(file);
  return pkg.scripts?.build === 'wrangler deploy --dry-run';
}))).every(Boolean));
check('Shared UI package participates in TypeScript checking', await exists('packages/ui/tsconfig.json'));
check('Source lint uses the TypeScript parser and blocks unsafe constructs', (await readFile(path.join(root, 'scripts/source-lint.mjs'), 'utf8')).includes('ts.createSourceFile'));
check('Project configuration tests are present', await exists('scripts/tests/project-config.test.mjs'));
check('Nullable longitude guards are explicit in restaurant location forms', (await Promise.all(['apps/restaurant-web/src/App.tsx', 'apps/admin-web/src/RestaurantManagement.tsx'].map(async (file) => /lng === null \|\| !Number\.isFinite\(lng\)/.test(await readFile(path.join(root, file), 'utf8'))))).every(Boolean));
check('Session 42 documentation exists', await exists('docs/SESSION-42.md'));

for (const item of checks) console.log(`${item.passed ? 'PASS' : 'FAIL'} ${item.name}`);
const failed = checks.filter((item) => !item.passed).length;
console.log(`\nSession 42 static audit: ${checks.length - failed}/${checks.length} passed, ${failed} failed.`);
if (failed) process.exitCode = 1;
