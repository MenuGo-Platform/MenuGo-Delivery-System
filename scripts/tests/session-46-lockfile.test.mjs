import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  REQUIRED_WORKSPACE_IMPORTERS,
  validatePnpmLockfile,
} from '../lib/lockfile-validation.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relativePath) => readFileSync(path.join(repoRoot, relativePath), 'utf8');

test('root package pins the intended pnpm version and exposes lockfile commands', () => {
  const root = JSON.parse(read('package.json'));
  assert.equal(root.packageManager, 'pnpm@9.15.0');
  assert.equal(root.scripts['lockfile:generate'], 'node scripts/generate-pnpm-lock.mjs');
  assert.equal(root.scripts['lockfile:check'], 'node scripts/lockfile-preflight.mjs');
  assert.match(root.scripts.verify, /pnpm lockfile:check/);
});

test('workspace file covers all expected application and service groups', () => {
  const workspace = read('pnpm-workspace.yaml');
  for (const pattern of ["'apps/*'", "'services/*'", "'packages/*'", "'workers/*'"]) {
    assert.ok(workspace.includes(pattern), `Missing workspace pattern ${pattern}`);
  }
  assert.equal(REQUIRED_WORKSPACE_IMPORTERS.length, 9);
});

test('lockfile validator rejects a missing lockfile', () => {
  assert.deepEqual(validatePnpmLockfile(''), ['pnpm-lock.yaml is missing or empty.']);
});

test('lockfile validator accepts a structurally valid pnpm 9 workspace lockfile', () => {
  const importerLines = REQUIRED_WORKSPACE_IMPORTERS.map((name) => `  ${name}:`).join('\n');
  const fixture = `lockfileVersion: '9.0'\n\nimporters:\n${importerLines}\n\npackages:\n\nsnapshots:\n`;
  assert.deepEqual(validatePnpmLockfile(fixture), []);
});

test('lockfile validator rejects wrong version and missing workspace importers', () => {
  const fixture = `lockfileVersion: '6.0'\n\nimporters:\n  .:\n  apps/admin-web:\n\npackages:\n\nsnapshots:\n`;
  const errors = validatePnpmLockfile(fixture);
  assert.ok(errors.some((error) => error.includes("Expected lockfileVersion '9.0'")));
  assert.ok(errors.some((error) => error.includes('Missing workspace importer: apps/driver-app')));
});

test('lockfile generator uses the pinned version and lockfile-only then frozen checks', () => {
  const generator = read('scripts/generate-pnpm-lock.mjs');
  assert.ok(generator.includes("const expectedVersion = '9.15.0'"));
  assert.ok(generator.includes("'--lockfile-only', '--no-frozen-lockfile'"));
  assert.ok(generator.includes("'--lockfile-only', '--frozen-lockfile'"));
});

test('manual GitHub workflow generates, verifies and uploads the lockfile', () => {
  const workflow = read('.github/workflows/generate-lockfile.yml');
  assert.ok(workflow.includes('version: 9.15.0'));
  assert.ok(workflow.includes('pnpm install --lockfile-only --no-frozen-lockfile'));
  assert.ok(workflow.includes('pnpm install --frozen-lockfile'));
  assert.ok(workflow.includes('menugo-pnpm-lockfile'));
});

test('current release package includes a structurally valid pnpm lockfile', () => {
  assert.equal(existsSync(path.join(repoRoot, 'pnpm-lock.yaml')), true);
  assert.deepEqual(validatePnpmLockfile(read('pnpm-lock.yaml')), []);
});
