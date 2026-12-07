import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

// Transpile the TypeScript module in-memory so the tests run on the project's
// documented Node 20+ baseline without requiring Node's experimental TS loader.
const sourcePath = fileURLToPath(new URL('../src/index.ts', import.meta.url));
const source = await readFile(sourcePath, 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
}).outputText;
const shared = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);
const {
  MAX_SAFE_SYP_AMOUNT,
  PLATFORM_CURRENCY,
  isWholeSypAmount,
  parseSypAmount,
  formatSyp,
} = shared;

test('platform currency is SYP only', () => {
  assert.equal(PLATFORM_CURRENCY, 'SYP');
});

test('whole SYP validator accepts only safe integers', () => {
  assert.equal(isWholeSypAmount(0), true);
  assert.equal(isWholeSypAmount(75000), true);
  assert.equal(isWholeSypAmount(-1), true); // signed settlement adjustments are supported.
  assert.equal(isWholeSypAmount(1.25), false);
  assert.equal(isWholeSypAmount(Number.NaN), false);
  assert.equal(isWholeSypAmount(Number.POSITIVE_INFINITY), false);
  assert.equal(isWholeSypAmount(MAX_SAFE_SYP_AMOUNT + 1), false);
  assert.equal(isWholeSypAmount('75000'), false);
});

test('SYP parser accepts whole Arabic and Latin digits', () => {
  assert.equal(parseSypAmount('75000'), 75000);
  assert.equal(parseSypAmount(' ٠٧٥٠٠ '), 7500);
  assert.equal(parseSypAmount('۷۵۰۰'), 7500);
  assert.equal(parseSypAmount('0'), 0);
  assert.equal(parseSypAmount(''), null);
});

test('SYP parser rejects fractions, signs by default, separators and unsafe values', () => {
  assert.equal(parseSypAmount('12.5'), null);
  assert.equal(parseSypAmount('12,500'), null);
  assert.equal(parseSypAmount('-1'), null);
  assert.equal(parseSypAmount('9007199254740992'), null);
  assert.equal(parseSypAmount('1e3'), null);
  assert.equal(parseSypAmount('abc'), null);
  assert.equal(parseSypAmount(12.5), null);
});

test('SYP parser can retain signed whole adjustments when requested', () => {
  assert.equal(parseSypAmount('-250', { allowNegative: true }), -250);
});

test('SYP formatter never rounds fractional values', () => {
  assert.match(formatSyp(75000), /75/);
  assert.doesNotMatch(formatSyp(75000), /[٠-٩۰-۹]/);
  assert.throws(() => formatSyp(12.5), RangeError);
  assert.throws(() => formatSyp(Number.MAX_SAFE_INTEGER + 1), RangeError);
});
