import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];
const passes = [];

function read(relative) {
  return fs.readFileSync(path.join(root, relative), 'utf8');
}
function check(condition, success, failure) {
  (condition ? passes : failures).push(condition ? success : failure);
}
function normalize(value) {
  return value.toLowerCase().replace(/\s+/g, '');
}

const migrationDir = path.join(root, 'supabase/migrations');
const migrations = fs.readdirSync(migrationDir).filter((name) => name.endsWith('.sql')).sort();
const allSql = migrations.map((name) => read(`supabase/migrations/${name}`)).join('\n');
const session40 = read('supabase/migrations/20261204004000_database_integrity_and_security_hardening.sql');
const normalized40 = normalize(session40);

check(
  migrations.includes('20261204004000_database_integrity_and_security_hardening.sql')
    && migrations.indexOf('20261204004000_database_integrity_and_security_hardening.sql') > migrations.indexOf('20261204003900_advertising_campaigns_and_web_push.sql'),
  'Session 40 migration exists and follows Session 39 in chronological order.',
  'Session 40 migration is missing or does not follow Session 39 in migration order.'
);
check(
  normalized40.includes('next_attempt_at=coalesce(v_next,now())'),
  'Advertising Push terminal outcomes keep next_attempt_at non-NULL.',
  'Advertising Push completion still assigns a nullable next_attempt_at.'
);
check(
  normalized40.includes('p_outcomeisnull') && normalized40.includes('p_retry_secondsisnull'),
  'Both notification completion handlers reject NULL outcome and retry bounds.',
  'A notification completion handler does not explicitly reject NULL outcome/retry values.'
);
check(
  normalized40.includes('p_campaign_limitisnull') && normalized40.includes('p_batch_sizeisnull')
    && normalized40.includes('p_limitisnull'),
  'Worker batch limits reject NULL values before applying LIMIT.',
  'A worker batch limit lacks explicit NULL validation.'
);

const payoutRequestsMigration = read('supabase/migrations/20261226181000_driver_payout_requests_base.sql').toLowerCase();
check(
  payoutRequestsMigration.includes('create table if not exists public.driver_payout_requests')
    && payoutRequestsMigration.includes('enable row level security')
    && payoutRequestsMigration.includes('driver_payout_requests_driver_read')
    && payoutRequestsMigration.includes('driver_payout_requests_staff_read')
    && payoutRequestsMigration.includes('grant all on table public.driver_payout_requests to service_role')
    && payoutRequestsMigration.includes('revoke all on table public.driver_payout_requests from public, anon, authenticated'),
  'Driver payout requests table is recreated with live RLS and service-role-only table grants.',
  'Driver payout requests table migration is missing live RLS or service-role-only grants.'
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
for (const name of migrations) {
  const source = read(`supabase/migrations/${name}`);
  for (const match of source.matchAll(functionPattern)) {
    const functionName = match[1].toLowerCase();
    if (/\bsecurity\s+definer\b/i.test(match[0])
      && !/\bset\s+search_path\s*=/i.test(match[0])
      && !hardenedFunctionNames.has(functionName)) {
      unsafeDefiners.push(`${name}: ${match[0].slice(0, 80).replace(/\s+/g, ' ')}`);
    }
  }
}
check(
  unsafeDefiners.length === 0,
  'All detected SECURITY DEFINER declarations pin search_path.',
  `SECURITY DEFINER declarations without pinned search_path: ${unsafeDefiners.join(' | ')}`
);

const baseRls = read('supabase/migrations/20261201000200_row_level_security.sql');
const baseArray = baseRls.match(/foreach\s+t\s+in\s+array\s+array\[(.*?)\]\s+loop/is)?.[1] ?? '';
const baseRlsTables = new Set([...baseArray.matchAll(/'([a-z_][a-z0-9_]*)'/gi)].map((match) => match[1]));
const createdTables = new Set([...allSql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?public\.([a-z_][a-z0-9_]*)/gi)].map((match) => match[1]));
const explicitlyEnabled = new Set([...allSql.matchAll(/alter\s+table\s+public\.([a-z_][a-z0-9_]*)\s+enable\s+row\s+level\s+security/gi)].map((match) => match[1]));
const missingRls = [...createdTables].filter((table) => !baseRlsTables.has(table) && !explicitlyEnabled.has(table));
check(
  missingRls.length === 0,
  `All ${createdTables.size} declared application tables are covered by static RLS enablement references.`,
  `Tables without static RLS enablement: ${missingRls.join(', ')}`
);

const immutableTables = [
  'financial_transactions',
  'driver_ratings',
  'restaurant_ratings',
  'delivery_experience_ratings',
  'advertising_push_attempts',
];
check(
  immutableTables.every((table) => normalized40.includes(`'${table}'`))
    && normalized40.includes("v_table||'_append_only_rows'"),
  'Session 40 adds row-level immutability guards for the legacy financial ledger, ratings, and advertising attempts.',
  'One or more expected append-only row guards are missing from Session 40.'
);
check(
  normalized40.includes('financial_transactionsfrompublic,anon,authenticated')
    && normalized40.includes('grantselectonpublic.financial_transactionstoauthenticated'),
  'The legacy financial ledger is read-only to client roles and retains policy-governed SELECT.',
  'The legacy financial_transactions client grants are not hardened as expected.'
);

const diagnostic = read('supabase/tests/SESSION-40-DIAGNOSTICS.sql');
const checklist = read('supabase/tests/SESSION-40-CHECKLIST.md');
const docs = read('docs/SESSION-40.md');
check(
  diagnostic.includes('pg_get_functiondef') && diagnostic.includes('has_table_privilege')
    && diagnostic.includes('pg_trigger'),
  'Session 40 includes read-only runtime diagnostics for function definitions, grants, and triggers.',
  'Session 40 runtime diagnostics are incomplete.'
);
check(
  checklist.includes('لا تنفذ') || checklist.includes('يمنع تنفيذ')
    ? checklist.includes('بيانات الإنتاج') : false,
  'Session 40 checklist clearly prohibits destructive checks against production data.',
  'Session 40 checklist is missing an explicit production-data safety warning.'
);
check(
  docs.includes('لم تتوفر') || docs.includes('لا تتوفر') || docs.includes('لم تتضمن'),
  'Session 40 documentation discloses unavailable live PostgreSQL/Supabase execution.',
  'Session 40 documentation does not disclose runtime verification limitations.'
);

console.log('\nMenuGo — Session 40 static audit\n');
for (const message of passes) console.log(`PASS  ${message}`);
for (const message of failures) console.error(`FAIL  ${message}`);
console.log(`\nResult: ${passes.length} passed, ${failures.length} failed.`);
console.log('Note: source-level verification only; run the SQL diagnostics and Supabase tests against a disposable PostgreSQL database.');
if (failures.length) process.exitCode = 1;
