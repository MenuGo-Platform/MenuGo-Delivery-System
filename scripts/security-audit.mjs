import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];
const warnings = [];
const pass = [];

function walk(dir, output = []) {
  if (!fs.existsSync(dir)) return output;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', '.expo', 'dist', 'build', 'coverage'].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, output);
    else output.push(full);
  }
  return output;
}

function read(relative) {
  return fs.readFileSync(path.join(root, relative), 'utf8');
}

function check(condition, okMessage, failureMessage) {
  if (condition) pass.push(okMessage);
  else failures.push(failureMessage);
}

const ignore = read('.gitignore');
check(
  /^\.env\s*$/m.test(ignore) && /^\.env\.\*\s*$/m.test(ignore) && /^!\.env\.example\s*$/m.test(ignore)
    && /^\.dev\.vars\s*$/m.test(ignore) && /^\.dev\.vars\.\*\s*$/m.test(ignore)
    && /^!\.dev\.vars\.example\s*$/m.test(ignore),
  'Git ignore excludes local environment and Worker secret files.',
  '.gitignore must exclude .env, .env.* and .dev.vars while allowing .env.example.'
);

const localSecretFiles = walk(root).filter((file) => {
  const name = path.basename(file);
  return (name === '.env' || (name.startsWith('.env.') && name !== '.env.example')
    || name === '.dev.vars' || (name.startsWith('.dev.vars.') && name !== '.dev.vars.example'));
});
check(
  localSecretFiles.length === 0,
  'No local .env/.dev.vars secret files are included in the source archive.',
  `Local secret files found in project: ${localSecretFiles.map((file) => path.relative(root, file)).join(', ')}`
);

const appFiles = walk(path.join(root, 'apps')).filter((file) => /\.(?:[cm]?[jt]sx?)$/i.test(file));
const appSecretReferences = [];
for (const file of appFiles) {
  const source = fs.readFileSync(file, 'utf8');
  if (/SUPABASE_SERVICE_ROLE_KEY|service_role/i.test(source) || /eyJ[A-Za-z0-9_-]{25,}\.[A-Za-z0-9_-]{15,}\./.test(source)) {
    appSecretReferences.push(path.relative(root, file));
  }
}
check(
  appSecretReferences.length === 0,
  'Browser and mobile application source contains no service-role key reference or hard-coded JWT-like credential.',
  `Potential privileged credential reference found in app source: ${appSecretReferences.join(', ')}`
);

const apiSource = read('services/api/src/index.ts');
check(
  /CORS_ORIGIN\s*\?\?\s*""/.test(apiSource)
    && /allowedOrigins\.includes\(origin\)/.test(apiSource)
    && !/CORS_ORIGIN\s*\?\?\s*"\*"/.test(apiSource)
    && !/access-control-allow-origin"\s*:\s*"\*"/.test(apiSource),
  'Worker browser CORS uses an explicit origin allow-list and has no wildcard fallback.',
  'Worker CORS must require an explicit origin allow-list and must not fall back to wildcard access.'
);

const migrationFiles = walk(path.join(root, 'supabase/migrations')).filter((file) => file.endsWith('.sql'));
const allMigrations = migrationFiles.map((file) => fs.readFileSync(file, 'utf8')).join('\n');
const baseRls = read('supabase/migrations/20261201000200_row_level_security.sql');
const baseArray = baseRls.match(/foreach\s+t\s+in\s+array\s+array\[(.*?)\]\s+loop/is)?.[1] ?? '';
const baseRlsTables = new Set([...baseArray.matchAll(/'([a-z_][a-z0-9_]*)'/gi)].map((match) => match[1]));
const createdTables = new Set([...allMigrations.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?public\.([a-z_][a-z0-9_]*)/gi)].map((match) => match[1]));
const explicitlyEnabled = new Set([...allMigrations.matchAll(/alter\s+table\s+public\.([a-z_][a-z0-9_]*)\s+enable\s+row\s+level\s+security/gi)].map((match) => match[1]));
const missingRls = [...createdTables].filter((table) => !baseRlsTables.has(table) && !explicitlyEnabled.has(table));
check(
  missingRls.length === 0,
  `All ${createdTables.size} application tables are covered by the base or explicit RLS enablement migrations.`,
  `Tables without a static RLS enablement reference: ${missingRls.join(', ')}`
);

const hardeningMigration = read('supabase/migrations/20261204003500_security_hardening.sql');
check(
  /alter table %I\.%I enable row level security/i.test(hardeningMigration)
    && /prevent_append_only_history_mutation/i.test(hardeningMigration)
    && /before truncate/i.test(hardeningMigration),
  'Session 34 migration includes public-table RLS safety net and append-only update/delete/truncate guards.',
  'Session 34 hardening migration is missing the RLS safety net or append-only database triggers.'
);

const payoutRpcHardening = read('supabase/migrations/20261227214316_harden_driver_payout_admin_rpc_search_path.sql').toLowerCase();
const payoutRpcHardeningComplete = payoutRpcHardening.includes("alter function public.admin_list_driver_payout_requests(text) set search_path = ''")
  && payoutRpcHardening.includes("alter function public.admin_review_driver_payout_request(uuid, text, text) set search_path = ''");
check(
  payoutRpcHardeningComplete,
  'Payout SECURITY DEFINER RPCs receive a later empty-search_path hardening migration.',
  'Payout SECURITY DEFINER RPCs are missing their later empty-search_path hardening migration.'
);

const hardenedFunctionNames = new Set(
  payoutRpcHardeningComplete
    ? ['public.admin_list_driver_payout_requests', 'public.admin_review_driver_payout_request']
    : []
);
const functionPattern = /create\s+(?:or\s+replace\s+)?function\s+([\w.]+)\s*\([\s\S]*?\bas\s+\$[\w]*\$/gi;
const unsafeDefiners = [];
for (const file of migrationFiles) {
  const source = fs.readFileSync(file, 'utf8');
  for (const match of source.matchAll(functionPattern)) {
    const declaration = match[0];
    const functionName = match[1].toLowerCase();
    if (/\bsecurity\s+definer\b/i.test(declaration)
      && !/\bset\s+search_path\s*=/i.test(declaration)
      && !hardenedFunctionNames.has(functionName)) {
      unsafeDefiners.push(`${path.relative(root, file)}:${declaration.slice(0, 100).replace(/\s+/g, ' ')}`);
    }
  }
}
check(
  unsafeDefiners.length === 0,
  'No SECURITY DEFINER declaration was found without an explicit search_path in the migration source scan.',
  `SECURITY DEFINER declarations missing SET search_path: ${unsafeDefiners.join(' | ')}`
);

console.log('\nDelivery Management System — static security audit\n');
for (const message of pass) console.log(`PASS  ${message}`);
for (const message of warnings) console.log(`WARN  ${message}`);
for (const message of failures) console.error(`FAIL  ${message}`);
console.log(`\nResult: ${pass.length} passed, ${warnings.length} warnings, ${failures.length} failed.`);
console.log('Note: this is a source-level scan, not a substitute for Supabase RLS tests, dependency scanning, penetration testing, or a live backup restore.');
if (failures.length > 0) process.exitCode = 1;
