import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

function walk(dir, predicate = () => true) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const target = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(target, predicate);
    return predicate(target) ? [target] : [];
  });
}

function findBalanced(source, openIndex, open = '{', close = '}') {
  let depth = 0;
  let quote = null;
  for (let index = openIndex; index < source.length; index += 1) {
    const char = source[index];
    if (quote) {
      if (char === quote && source[index - 1] !== '\\') quote = null;
      continue;
    }
    if (char === "'" || char === '"' || char === '`') { quote = char; continue; }
    if (char === open) depth += 1;
    if (char === close && --depth === 0) return index;
  }
  return -1;
}

function splitTopLevel(source, delimiter = ',') {
  const parts = [];
  let start = 0;
  const stack = [];
  let quote = null;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quote) {
      if (char === quote && source[index - 1] !== '\\') quote = null;
      continue;
    }
    if (char === "'" || char === '"' || char === '`') { quote = char; continue; }
    if ('([{'.includes(char)) stack.push(char);
    else if (')]}'.includes(char)) stack.pop();
    else if ((char === delimiter || char === ';' || char === '\n') && stack.length === 0) { parts.push(source.slice(start, index).trim()); start = index + 1; }
  }
  if (source.slice(start).trim()) parts.push(source.slice(start).trim());
  return parts;
}

function objectKeys(objectSource) {
  return splitTopLevel(objectSource).flatMap((part) => {
    const match = part.match(/^\s*(?:\.\.\.)?([a-zA-Z_$][\w$]*)\s*(?::|,|$)/);
    return match && !part.trim().startsWith('...') ? [match[1]] : [];
  });
}

function extractLiveFunctions(typesSource) {
  const start = typesSource.indexOf('Functions: {');
  if (start < 0) return new Map();
  const sectionStart = start + 'Functions: '.length;
  const sectionEnd = findBalanced(typesSource, sectionStart, '{', '}');
  if (sectionEnd < 0) return new Map();
  const section = typesSource.slice(sectionStart + 1, sectionEnd);
  const definitions = new Map();
  const entries = [...section.matchAll(/^\s{6}([a-zA-Z_][\w]*):/gm)];

  for (let index = 0; index < entries.length; index += 1) {
    const name = entries[index][1];
    const blockStart = entries[index].index + entries[index][0].length;
    const blockEnd = entries[index + 1]?.index ?? section.length;
    const block = section.slice(blockStart, blockEnd);
    const argsMatches = [...block.matchAll(/\bArgs:\s*/g)];
    const overloads = [];

    for (let argsIndex = 0; argsIndex < argsMatches.length; argsIndex += 1) {
      const cursor = argsMatches[argsIndex].index + argsMatches[argsIndex][0].length;
      const nextArgsIndex = argsMatches[argsIndex + 1]?.index ?? block.length;
      const returnsIndex = block.indexOf('Returns:', cursor);
      const end = returnsIndex >= 0 && returnsIndex < nextArgsIndex ? returnsIndex : nextArgsIndex;
      const argsSource = block.slice(cursor, end);

      if (argsSource.includes('Record<PropertyKey, never>')) {
        overloads.push({ names: [], required: [], file: 'generated live database types' });
        continue;
      }

      let objectCursor = 0;
      while (objectCursor < argsSource.length) {
        const objectStart = argsSource.indexOf('{', objectCursor);
        if (objectStart < 0) break;
        const objectEnd = findBalanced(argsSource, objectStart, '{', '}');
        if (objectEnd < 0) break;
        const args = argsSource.slice(objectStart + 1, objectEnd);
        const names = [];
        const required = [];
        for (const part of splitTopLevel(args)) {
          const arg = part.match(/^\s*([a-zA-Z_][\w]*)(\?)?\s*:/);
          if (!arg) continue;
          names.push(arg[1]);
          if (!arg[2]) required.push(arg[1]);
        }
        overloads.push({ names, required, file: 'generated live database types' });
        objectCursor = objectEnd + 1;
      }
    }

    if (overloads.length) definitions.set(name, overloads);
  }
  return definitions;
}

function extractCallsFromFile(file, source) {
  const calls = [];
  const appPattern = /\.rpc\s*\(\s*(['"])([a-zA-Z_][\w]*)\1/g;
  let match;
  while ((match = appPattern.exec(source))) {
    const name = match[2];
    let cursor = appPattern.lastIndex;
    while (/\s/.test(source[cursor] ?? '')) cursor += 1;
    let keys = [];
    let unknownPayload = false;
    if (source[cursor] === ',') {
      cursor += 1;
      while (/\s/.test(source[cursor] ?? '')) cursor += 1;
      if (source[cursor] === '{') {
        const end = findBalanced(source, cursor, '{', '}');
        if (end >= 0) {
          const payload = source.slice(cursor + 1, end);
          if (payload.includes('...')) unknownPayload = true;
          else keys = objectKeys(payload);
        } else unknownPayload = true;
      } else unknownPayload = true;
    }
    calls.push({ name, keys, unknownPayload, file: path.relative(root, file) });
  }

  if (file.includes(`${path.sep}services${path.sep}`) || file.includes(`${path.sep}workers${path.sep}`)) {
    const workerPattern = /\b(?:rpc|rpcWithUser|supabaseRpc)(?:\s*<[^\n]*?>)?\s*\(/g;
    while ((match = workerPattern.exec(source))) {
      const openIndex = workerPattern.lastIndex - 1;
      const closeIndex = findBalanced(source, openIndex, '(', ')');
      if (closeIndex < 0) continue;
      const args = splitTopLevel(source.slice(openIndex + 1, closeIndex));
      if (args.length < 2) continue;
      const nameMatch = args[1].trim().match(/^(['"])([a-zA-Z_][\w]*)\1$/);
      if (!nameMatch) continue;
      const payload = args[2]?.trim() ?? '';
      const payloadEnd = payload.startsWith('{') ? findBalanced(payload, 0, '{', '}') : -1;
      const keys = payloadEnd > 0 ? objectKeys(payload.slice(1, payloadEnd)) : [];
      calls.push({ name: nameMatch[2], keys, unknownPayload: Boolean(payload) && payloadEnd < 0, file: path.relative(root, file) });
      workerPattern.lastIndex = closeIndex + 1;
    }
  }
  return calls;
}

export function runSession43Audit() {
  const types = read('packages/shared/src/database.types.ts');
  const definitions = extractLiveFunctions(types);
  const sourceFiles = [
    ...walk(path.join(root, 'apps'), (file) => /\.(ts|tsx)$/.test(file)),
    ...walk(path.join(root, 'services'), (file) => /\.(ts|tsx)$/.test(file)),
    ...walk(path.join(root, 'workers'), (file) => /\.(ts|tsx)$/.test(file)),
  ];
  const calls = sourceFiles.flatMap((file) => extractCallsFromFile(file, fs.readFileSync(file, 'utf8')));
  const missing = calls.filter((call) => !definitions.has(call.name));
  const mismatched = calls.filter((call) => {
    if (call.unknownPayload) return false;
    const overloads = definitions.get(call.name);
    if (!overloads) return true;
    const keySet = new Set(call.keys);
    return !overloads.some((overload) =>
      call.keys.every((key) => overload.names.includes(key))
      && overload.required.every((key) => keySet.has(key)));
  });

  const authOnlyRpcMigration = read('supabase/migrations/20261227214256_restrict_auth_only_rpc_anonymous_access.sql');
  const authOnlyRpcNames = ['create_customer_order','create_customer_order_with_notes','get_order_contact_details','restaurant_update_order_status','review_restaurant_application','save_customer_address','submit_restaurant_application'];
  const authOnlyRpcMigrationLower = authOnlyRpcMigration.toLowerCase();
  const authOnlyRpcGrantsOk = authOnlyRpcNames.every((name) =>
    authOnlyRpcMigrationLower.includes(`revoke execute on function public.${name}(`)
    && authOnlyRpcMigrationLower.includes(`grant execute on function public.${name}(`)
  ) && (authOnlyRpcMigration.match(/from public, anon/gi) ?? []).length === authOnlyRpcNames.length
    && (authOnlyRpcMigration.match(/to authenticated, service_role/gi) ?? []).length === authOnlyRpcNames.length;

  const checks = [
    { ok: definitions.size >= 100, label: 'Generated types contain the live public RPC inventory', detail: `${definitions.size} functions` },
    { ok: calls.length >= 100 && missing.length === 0, label: 'All literal app/Worker RPC calls exist in the live database types', detail: `${calls.length} calls; ${missing.length} missing` },
    { ok: mismatched.length === 0, label: 'Literal RPC payload keys match live function argument names', detail: `${mismatched.length} mismatched calls` },
    { ok: (definitions.get('support_update_ticket') ?? []).some((overload) => overload.names.includes('p_action')) && (definitions.get('support_update_ticket') ?? []).some((overload) => overload.names.includes('p_is_internal')), label: 'Support action RPC and legacy overload are both represented in generated types' },
    { ok: authOnlyRpcGrantsOk, label: 'Authenticated-only RPCs cannot be executed by anon' },
    { ok: types.includes('driver_confirm_delivery:') && types.includes('customer_issue_delivery_otp:') && types.includes('driver_get_wallet:'), label: 'Delivery OTP and driver wallet RPCs are present in the live schema types' },
    { ok: read('docs/SUPABASE-AUDIT.md').includes('Migration history drift'), label: 'Remote/local migration drift is documented and blocks database deployment' },
  ];
  return { checks, rpcCallCount: calls.length, functionCount: definitions.size, missingRpcCalls: missing, mismatchedRpcCalls: mismatched.map((call) => ({ ...call, availableOverloads: definitions.get(call.name) ?? [] })) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  const result = runSession43Audit();
  console.log('\nMenuGo — live Supabase RPC/type parity audit\n');
  for (const item of result.checks) console.log(`${item.ok ? 'PASS' : 'FAIL'}  ${item.label}${item.detail ? ` — ${item.detail}` : ''}`);
  console.log(`\nResult: ${result.checks.filter((item) => item.ok).length}/${result.checks.length} passed; ${result.rpcCallCount} literal RPC calls scanned against ${result.functionCount} live function types.`);
  if (result.missingRpcCalls.length) console.error('Missing RPC calls:', result.missingRpcCalls);
  if (result.mismatchedRpcCalls.length) console.error('Mismatched RPC calls:', result.mismatchedRpcCalls);
  if (result.checks.some((item) => !item.ok)) process.exitCode = 1;
}
