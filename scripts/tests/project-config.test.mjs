import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const readJson = async (relativePath) => JSON.parse(await readFile(path.join(root, relativePath), 'utf8'));

test('the repository pins its package manager and supported Node baseline', async () => {
  const manifest = await readJson('package.json');
  assert.equal(manifest.packageManager, 'pnpm@9.15.0');
  assert.equal(manifest.engines.node, '>=22.13.0');
  const workflow = await readFile(path.join(root, '.github/workflows/verify-project.yml'), 'utf8');
  assert.match(workflow, /node-version:\s*['"]?22\.13\.0/);
  assert.match(workflow, /pnpm install --frozen-lockfile/);
  assert.match(workflow, /pnpm verify/);
});

test('the complete build, typecheck, lint, test, and verify commands are defined', async () => {
  const manifest = await readJson('package.json');
  for (const script of ['lint', 'typecheck', 'build', 'build:web', 'test', 'verify', 'audit:session-42']) {
    assert.equal(typeof manifest.scripts[script], 'string', `missing root script: ${script}`);
  }
  assert.match(manifest.scripts.lint, /source-lint\.mjs/);
  assert.doesNotMatch(JSON.stringify(manifest.scripts), /echo\s+['"]Lint/);
});

test('all workspace packages provide real lint and typecheck scripts', async () => {
  const packagePaths = [
    'apps/customer-web/package.json',
    'apps/restaurant-web/package.json',
    'apps/admin-web/package.json',
    'apps/driver-app/package.json',
    'services/api/package.json',
    'packages/shared/package.json',
    'packages/ui/package.json',
    'workers/delivery-api/package.json',
  ];
  for (const packagePath of packagePaths) {
    const manifest = await readJson(packagePath);
    assert.equal(typeof manifest.scripts?.lint, 'string', `${packagePath}: missing lint`);
    assert.match(manifest.scripts.lint, /source-lint\.mjs/);
    assert.equal(typeof manifest.scripts?.typecheck, 'string', `${packagePath}: missing typecheck`);
    assert.doesNotMatch(JSON.stringify(manifest.scripts), /echo\s+['"]Lint/);
  }
});

test('both Cloudflare Workers are represented as workspace packages with dry-run builds', async () => {
  const workspace = await readFile(path.join(root, 'pnpm-workspace.yaml'), 'utf8');
  assert.match(workspace, /workers\/\*/);
  for (const packagePath of ['services/api/package.json', 'workers/delivery-api/package.json']) {
    const manifest = await readJson(packagePath);
    assert.match(manifest.scripts.build, /wrangler deploy --dry-run/);
    assert.match(manifest.scripts.typecheck, /tsc --noEmit/);
  }
});

test('the shared UI package has a TypeScript project config', async () => {
  const config = JSON.parse(await readFile(path.join(root, 'packages/ui/tsconfig.json'), 'utf8'));
  assert.equal(config.compilerOptions.jsx, 'react-jsx');
  assert.deepEqual(config.include, ['src']);
});
