import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../');
const sharedSource = await readFile(path.join(root, 'packages/shared/src/index.ts'), 'utf8');
const compiled = ts.transpileModule(sharedSource, {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
}).outputText;
const shared = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);

test('Arabic-Indic and Eastern Arabic-Indic digits normalize to ASCII', () => {
  assert.equal(shared.normalizeDigits('٠١٢٣٤٥٦٧٨٩'), '0123456789');
  assert.equal(shared.normalizeDigits('۰۱۲۳۴۵۶۷۸۹'), '0123456789');
  assert.equal(shared.normalizeDigits('+٩٦٣ ١٢٣'), '+963 123');
});

test('SYP formatting always emits Latin digits', () => {
  const formatted = shared.formatSyp(995842861);
  assert.match(formatted, /995842861/);
  assert.doesNotMatch(formatted, /[٠-٩۰-۹]/);
});

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(full));
    else files.push(full);
  }
  return files;
}

test('web portals use IBM Plex Sans Arabic as their shared Arabic UI font', async () => {
  for (const rel of [
    'apps/customer-web/src/styles.css',
    'apps/admin-web/src/styles.css',
    'apps/restaurant-web/src/styles.css',
  ]) {
    const css = await readFile(path.join(root, rel), 'utf8');
    assert.match(css, /IBM Plex Sans Arabic/);
    assert.doesNotMatch(css, /Tajawal/);
  }
});

test('Arabic locale formatters request Latin numerals', async () => {
  const files = (await walk(root)).filter((file) => /\.(ts|tsx|js|jsx)$/.test(file));
  const offenders = [];
  for (const file of files) {
    const source = await readFile(file, 'utf8');
    if (/toLocale(?:String|DateString|TimeString)\(['"]ar-SY['"]/.test(source) ||
        /Intl\.NumberFormat\(['"]ar-SY['"]/.test(source) ||
        /toLocaleTimeString\(['"]ar['"]/.test(source)) {
      offenders.push(path.relative(root, file));
    }
  }
  assert.deepEqual(offenders, []);
});
