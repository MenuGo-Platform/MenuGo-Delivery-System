import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function walk(dir, predicate = () => true) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const target = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(target, predicate);
    return predicate(target) ? [target] : [];
  });
}

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), 'utf8');
}

function findBalanced(source, openIndex, open = '{', close = '}') {
  if (source[openIndex] !== open) return -1;
  let depth = 0;
  let quote = null;
  let lineComment = false;
  let blockComment = false;
  for (let index = openIndex; index < source.length; index += 1) {
    const char = source[index];
    const next = source[index + 1];
    if (lineComment) {
      if (char === '\n') lineComment = false;
      continue;
    }
    if (blockComment) {
      if (char === '*' && next === '/') { blockComment = false; index += 1; }
      continue;
    }
    if (quote) {
      if (char === quote) {
        if (quote === "'" && next === "'") { index += 1; continue; }
        if (source[index - 1] !== '\\') quote = null;
      }
      continue;
    }
    if (char === '/' && next === '/') { lineComment = true; index += 1; continue; }
    if (char === '/' && next === '*') { blockComment = true; index += 1; continue; }
    if (char === "'" || char === '"' || char === '`') { quote = char; continue; }
    if (char === open) depth += 1;
    if (char === close) {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

function splitTopLevel(source, delimiter = ',') {
  const parts = [];
  let start = 0;
  const stack = [];
  let quote = null;
  let lineComment = false;
  let blockComment = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    const next = source[index + 1];
    if (lineComment) { if (char === '\n') lineComment = false; continue; }
    if (blockComment) { if (char === '*' && next === '/') { blockComment = false; index += 1; } continue; }
    if (quote) {
      if (char === quote) {
        if (quote === "'" && next === "'") { index += 1; continue; }
        if (source[index - 1] !== '\\') quote = null;
      }
      continue;
    }
    if (char === '/' && next === '/') { lineComment = true; index += 1; continue; }
    if (char === '/' && next === '*') { blockComment = true; index += 1; continue; }
    if (char === "'" || char === '"' || char === '`') { quote = char; continue; }
    if ('([{'.includes(char)) stack.push(char);
    else if (')]}'.includes(char)) stack.pop();
    else if (char === delimiter && stack.length === 0) { parts.push(source.slice(start, index).trim()); start = index + 1; }
  }
  if (source.slice(start).trim()) parts.push(source.slice(start).trim());
  return parts;
}

function cleanSqlComments(source) {
  return source
    .replace(/--[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');
}

function extractSqlFunctions() {
  const files = walk(path.join(root, 'supabase/migrations'), (file) => file.endsWith('.sql')).sort();
  const definitions = new Map();
  for (const file of files) {
    const source = cleanSqlComments(fs.readFileSync(file, 'utf8'));
    const pattern = /create\s+(?:or\s+replace\s+)?function\s+public\.([a-zA-Z_][\w]*)\s*\(/gi;
    let match;
    while ((match = pattern.exec(source))) {
      const name = match[1];
      const openIndex = pattern.lastIndex - 1;
      const closeIndex = findBalanced(source, openIndex, '(', ')');
      if (closeIndex < 0) continue;
      const params = splitTopLevel(source.slice(openIndex + 1, closeIndex));
      const names = [];
      const required = [];
      for (const param of params) {
        const tokens = param.match(/^(?:(?:in|out|inout|variadic)\s+)?([a-zA-Z_][\w]*)\s+([\s\S]+)$/i);
        if (!tokens || /^(?:table)$/i.test(tokens[1])) continue;
        names.push(tokens[1]);
        if (!/\bdefault\b|\s=\s/i.test(tokens[2])) required.push(tokens[1]);
      }
      const entries = definitions.get(name) ?? [];
      const duplicate = entries.findIndex((entry) => entry.names.join(',') === names.join(','));
      const definition = { names, required, file: path.relative(root, file) };
      if (duplicate >= 0) entries[duplicate] = definition;
      else entries.push(definition);
      definitions.set(name, entries);
      pattern.lastIndex = closeIndex + 1;
    }
  }
  return definitions;
}

function objectKeys(objectSource) {
  return splitTopLevel(objectSource).flatMap((part) => {
    const match = part.match(/^\s*(?:\.\.\.)?([a-zA-Z_$][\w$]*)\s*(?::|,|$)/);
    return match && !part.trim().startsWith('...') ? [match[1]] : [];
  });
}

function extractCallsFromFile(file, source) {
  const calls = [];
  // Supabase JS calls in applications.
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
        if (end >= 0) keys = objectKeys(source.slice(cursor + 1, end));
        else unknownPayload = true;
      } else unknownPayload = true;
    }
    calls.push({ name, keys, unknownPayload, file: path.relative(root, file) });
  }

  // Direct REST RPC helpers in the two Workers.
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
      const keys = payload.startsWith('{') ? objectKeys(payload.slice(1, findBalanced(payload, 0, '{', '}'))) : [];
      calls.push({ name: nameMatch[2], keys, unknownPayload: Boolean(payload) && !payload.startsWith('{'), file: path.relative(root, file) });
      workerPattern.lastIndex = closeIndex + 1;
    }
  }
  return calls;
}

function check(condition, label, detail = '') {
  return { ok: Boolean(condition), label, detail };
}

export function runSession43Audit() {
  const checks = [];
  const definitions = extractSqlFunctions();
  const sourceFiles = [
    ...walk(path.join(root, 'apps'), (file) => /\.(ts|tsx)$/.test(file)),
    ...walk(path.join(root, 'services'), (file) => /\.(ts|tsx)$/.test(file)),
    ...walk(path.join(root, 'workers'), (file) => /\.(ts|tsx)$/.test(file)),
  ];
  const calls = sourceFiles.flatMap((file) => extractCallsFromFile(file, fs.readFileSync(file, 'utf8')));
  const missing = calls.filter((call) => !definitions.has(call.name));
  checks.push(check(calls.length >= 100 && missing.length === 0,
    'All literal client/Worker RPC calls resolve to SQL functions', `${calls.length} calls scanned; ${missing.length} missing`));

  const mismatched = calls.filter((call) => {
    if (call.unknownPayload) return false;
    const overloads = definitions.get(call.name);
    if (!overloads) return true;
    const keySet = new Set(call.keys);
    return !overloads.some((overload) =>
      call.keys.every((key) => overload.names.includes(key))
      && overload.required.every((key) => keySet.has(key)));
  });
  checks.push(check(mismatched.length === 0,
    'Named RPC payload keys match the SQL input parameter names', `${mismatched.length} mismatched calls`));

  const deliveryProofMigrationPath = 'supabase/migrations/20261223190000_session8_driver_profile_delivery_wallet_hardening.sql';
  if (!fs.existsSync(path.join(root, deliveryProofMigrationPath))) {
    checks.push(check(false, 'Required delivery-proof migration is present',
      `Missing ${deliveryProofMigrationPath}; deferred until Supabase migration parity review.`));
    return {
      checks,
      rpcCallCount: calls.length,
      functionCount: definitions.size,
      missingRpcCalls: missing,
      mismatchedRpcCalls: mismatched,
      deferred: true,
    };
  }

  const initial = read('supabase/migrations/20261201000100_initial_schema.sql');
  const restaurantFlow = read('supabase/migrations/20261201000700_restaurant_order_workflow.sql');
  const driverFlow = read('supabase/migrations/20261201000800_driver_app_and_delivery_acceptance.sql');
  const deliveryProofFlow = read(deliveryProofMigrationPath);
  const dispatch = read('supabase/migrations/20261201000900_automatic_driver_dispatch.sql');
  const direct = read('supabase/migrations/20261202002000_direct_delivery.sql');
  const phone = read('supabase/migrations/20261202001900_phone_restaurant_orders.sql');
  const payments = read('supabase/migrations/20261203002800_payment_methods_and_cash_collection.sql');
  const finance = read('supabase/migrations/20261203002700_driver_restaurant_financial_accounts.sql');

  const expectedOrderStatuses = ['placed','confirmed','preparing','ready','assigned','picked_up','on_the_way','delivered','cancelled','failed'];
  const orderCheck = initial.match(/status\s+text\s+not\s+null\s+default\s+'placed'\s+check\s*\(status\s+in\s*\(([^)]+)\)\)/i);
  const declaredStatuses = orderCheck ? [...orderCheck[1].matchAll(/'([^']+)'/g)].map((entry) => entry[1]) : [];
  checks.push(check(expectedOrderStatuses.every((status) => declaredStatuses.includes(status)) && expectedOrderStatuses.length === declaredStatuses.length,
    'Order status enum matches the complete customer/restaurant/driver lifecycle', declaredStatuses.join(', ')));

  checks.push(check(
    restaurantFlow.includes("(v_order.status = 'placed' and p_new_status = 'confirmed')")
      && restaurantFlow.includes("(v_order.status = 'confirmed' and p_new_status = 'preparing')")
      && restaurantFlow.includes("(v_order.status = 'preparing' and p_new_status = 'ready')"),
    'Restaurant status transitions are sequential (placed → confirmed → preparing → ready)'));

  checks.push(check(
    driverFlow.includes("(v_order.status = 'assigned' and p_new_status = 'picked_up')")
      && driverFlow.includes("(v_order.status = 'picked_up' and p_new_status = 'on_the_way')")
      && /if p_new_status = 'delivered' then\s+raise exception/.test(deliveryProofFlow)
      && deliveryProofFlow.includes("يجب تأكيد التسليم برمز العميل وموقع GPS")
      && /update public\.delivery_assignments\s+set status = 'completed',\s+completed_at = now\(\)/.test(deliveryProofFlow),
    'Driver status transitions are sequential and delivery completes the assignment'));

  checks.push(check(
    dispatch.includes('create trigger orders_enqueue_dispatch')
      && dispatch.includes("if new.status = 'ready'")
      && dispatch.includes('public.dispatch_get_due_orders')
      && direct.includes('public.dispatch_get_due_direct_orders')
      && direct.includes('public.dispatch_offer_direct_driver')
      && direct.includes("o.order_channel='direct'"),
    'Both restaurant delivery and direct delivery have queue/dispatch paths'));

  checks.push(check(
    driverFlow.includes('for update')
      && driverFlow.includes("v_order.status <> 'ready'")
      && driverFlow.includes("v_driver.availability_status <> 'available'")
      && driverFlow.includes("da.status = 'accepted'"),
    'Driver offer acceptance locks the driver and rejects ineligible/early acceptance'));

  checks.push(check(
    finance.includes('order_id uuid primary key references public.orders(id)')
      && finance.includes("if v_order.status <> 'delivered'")
      && finance.includes('exists(select 1 from public.financial_order_postings where order_id=p_order_id)'),
    'Delivered-order financial posting is restricted to delivered orders and unique per order'));

  checks.push(check(
    payments.includes('create or replace function public.capture_financial_cash_collection_as_payment()')
      && payments.includes('create trigger financial_entries_capture_cash_payment')
      && payments.includes('source_financial_entry_id')
      && payments.includes('on conflict (source_financial_entry_id) do nothing'),
    'Driver cash-ledger entries are mirrored idempotently into payment transactions'));

  checks.push(check(
    payments.includes('create or replace function public.validate_order_payment_transaction()')
      && payments.includes('معاملة الدفع تتجاوز المبلغ المتبقي على العميل')
      && payments.includes('مبلغ الاسترداد يتجاوز ما تم تحصيله من العميل')
      && payments.includes('create trigger order_payment_transactions_validate'),
    'Payment transaction validation prevents over-collection and excess refunds'));

  checks.push(check(
    payments.includes('create trigger order_payment_transactions_immutable')
      && payments.includes('create trigger financial_entries_capture_cash_payment')
      && finance.includes('create trigger financial_order_postings_immutable')
      && finance.includes('create trigger financial_account_entries_immutable'),
    'Payment and financial histories are append-only with cash-payment synchronization'));

  checks.push(check(
    direct.includes('create trigger orders_direct_delivery_purchase_guard')
      && direct.includes("new.status='picked_up'")
      && direct.includes("purchase_status<>'purchased'")
      && phone.includes('create trigger trg_guard_phone_order_pickup')
      && phone.includes("workflow_status<>'purchased'"),
    'Direct and phone-assisted purchase orders cannot be picked up before purchase approval/completion'));

  checks.push(check(
    calls.some((call) => call.name === 'admin_record_order_cash_collection')
      && calls.some((call) => call.name === 'admin_post_delivered_order_financials')
      && calls.some((call) => call.name === 'driver_update_delivery_status')
      && calls.some((call) => call.name === 'restaurant_update_order_status'),
    'Client workflows invoke the expected restaurant, driver, and finance RPCs'));

  return { checks, rpcCallCount: calls.length, functionCount: definitions.size, missingRpcCalls: missing, mismatchedRpcCalls: mismatched, deferred: false };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = runSession43Audit();
  console.log('\nMenuGo — Session 43 cross-system workflow audit\n');
  for (const item of result.checks) {
    console.log(`${item.ok ? 'PASS' : 'FAIL'}  ${item.label}${item.detail ? ` — ${item.detail}` : ''}`);
  }
  console.log(`\nResult: ${result.checks.filter((item) => item.ok).length}/${result.checks.length} passed; ${result.rpcCallCount} literal RPC calls scanned against ${result.functionCount} SQL function names.`);
  if (result.missingRpcCalls.length) console.error('Missing RPC calls:', result.missingRpcCalls);
  if (result.mismatchedRpcCalls.length) console.error('Mismatched RPC calls:', result.mismatchedRpcCalls);
  if (result.checks.some((item) => !item.ok)) process.exitCode = 1;
}
