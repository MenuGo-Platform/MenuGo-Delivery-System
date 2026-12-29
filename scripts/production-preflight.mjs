#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const TARGETS = Object.freeze({
  'customer-web': {
    required: ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'VITE_RESTAURANT_DELIVERY_API_URL', 'VITE_DIRECT_DELIVERY_API_URL'],
    urls: ['VITE_SUPABASE_URL', 'VITE_RESTAURANT_DELIVERY_API_URL', 'VITE_DIRECT_DELIVERY_API_URL'],
    optional: ['VITE_WEB_PUSH_PUBLIC_KEY'],
  },
  'restaurant-web': {
    required: ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY'],
    urls: ['VITE_SUPABASE_URL'],
    optional: [],
  },
  'admin-web': {
    required: ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'VITE_CUSTOMER_APP_URL'],
    urls: ['VITE_SUPABASE_URL', 'VITE_CUSTOMER_APP_URL'],
    optional: [],
  },
  'driver-app': {
    required: ['EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_ANON_KEY', 'EXPO_PUBLIC_EAS_PROJECT_ID'],
    urls: ['EXPO_PUBLIC_SUPABASE_URL'],
    optional: [],
  },
  'api-worker': {
    required: ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'CORS_ORIGIN', 'ROUTING_BASE_URL', 'DISPATCH_SECRET', 'NOTIFICATION_WORKER_SECRET'],
    urls: ['SUPABASE_URL', 'ROUTING_BASE_URL'],
    cors: 'CORS_ORIGIN',
    optional: ['ROUTING_API_KEY', 'EXPO_ACCESS_TOKEN', 'WEB_PUSH_VAPID_PUBLIC_KEY', 'WEB_PUSH_VAPID_PRIVATE_KEY', 'WEB_PUSH_VAPID_SUBJECT', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM', 'SENDGRID_API_KEY', 'EMAIL_FROM', 'META_WHATSAPP_PHONE_NUMBER_ID', 'META_WHATSAPP_ACCESS_TOKEN', 'META_WHATSAPP_TEMPLATE_NAME', 'META_WHATSAPP_TEMPLATE_LANGUAGE', 'META_GRAPH_API_VERSION'],
  },
  'direct-worker': {
    required: ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'CORS_ORIGIN', 'ROUTING_BASE_URL'],
    urls: ['SUPABASE_URL', 'ROUTING_BASE_URL'],
    cors: 'CORS_ORIGIN',
    optional: ['ROUTING_API_KEY'],
  },
});

const WORKER_CONFIGS = Object.freeze({
  'api-worker': { file: 'services/api/wrangler.toml', name: 'delivery-management-api' },
  'direct-worker': { file: 'workers/delivery-api/wrangler.toml', name: 'delivery-direct-quote' },
});

const OPTIONAL_GROUPS = Object.freeze({
  'Browser Web Push': ['WEB_PUSH_VAPID_PUBLIC_KEY', 'WEB_PUSH_VAPID_PRIVATE_KEY', 'WEB_PUSH_VAPID_SUBJECT'],
  'Twilio SMS': ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM'],
  'SendGrid email': ['SENDGRID_API_KEY', 'EMAIL_FROM'],
  'Meta WhatsApp': ['META_WHATSAPP_PHONE_NUMBER_ID', 'META_WHATSAPP_ACCESS_TOKEN', 'META_WHATSAPP_TEMPLATE_NAME', 'META_GRAPH_API_VERSION'],
});

export function parseEnvFile(contents) {
  const result = {};
  for (const originalLine of String(contents).split(/\r?\n/)) {
    const line = originalLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      const quote = value[0];
      value = value.slice(1, -1);
      if (quote === '"') {
        try { value = JSON.parse(`"${value.replaceAll('\\"', '"')}"`); } catch { /* retain literal value */ }
      }
    } else {
      value = value.startsWith('#') ? '' : value.replace(/\s+#.*$/, '').trim();
    }
    result[match[1]] = value;
  }
  return result;
}

/** Minimal TOML reader for the scalar top-level keys and [vars] used by these Wrangler files. */
export function parseWranglerToml(contents) {
  const result = { top: {}, vars: {}, sections: new Set() };
  let section = '';
  for (const originalLine of String(contents).split(/\r?\n/)) {
    const line = originalLine.trim();
    if (!line || line.startsWith('#')) continue;
    const sectionMatch = line.match(/^\[([^\]]+)\]$/);
    if (sectionMatch) {
      section = sectionMatch[1].trim();
      result.sections.add(section);
      continue;
    }
    const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*(?:#.*)?$/);
    if (!match) continue;
    let value = match[2].trim();
    if (value.startsWith('"') && value.endsWith('"')) {
      try { value = JSON.parse(value); } catch { value = value.slice(1, -1); }
    }
    if (section === 'vars') result.vars[match[1]] = value;
    else if (!section) result.top[match[1]] = value;
  }
  return result;
}

function isFilled(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function validateHttpsUrl(name, value, errors, { originOnly = false } = {}) {
  if (!isFilled(value)) return;
  if (/(?:^|[./@])example\.(?:com|net|org)(?:$|[/:?#])/i.test(value) || /\.example(?:$|[/:?#])/i.test(value)) {
    errors.push(`${name} still contains a reserved example-domain placeholder.`);
  }
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol !== 'https:') errors.push(`${name} must use HTTPS for production.`);
    if (parsed.username || parsed.password) errors.push(`${name} must not contain embedded credentials.`);
    if (originOnly && (parsed.origin !== value.trim() || parsed.pathname !== '/' || parsed.search || parsed.hash)) {
      errors.push(`${name} entries must be exact HTTPS origins without path, query, or fragment.`);
    }
    if (!originOnly && (parsed.search || parsed.hash)) errors.push(`${name} must not contain a query string or fragment.`);
  } catch {
    errors.push(`${name} must be a valid HTTPS URL.`);
  }
}

function validateCorsOrigins(name, value, errors) {
  if (!isFilled(value)) {
    errors.push(`${name} must contain at least one exact origin.`);
    return;
  }
  const entries = value.split(',').map((entry) => entry.trim()).filter(Boolean);
  if (entries.length === 0) errors.push(`${name} must contain at least one exact origin.`);
  if (entries.some((entry) => entry === '*' || entry.includes('*'))) errors.push(`${name} must not contain wildcard origins.`);
  if (new Set(entries).size !== entries.length) errors.push(`${name} contains duplicate origins.`);
  for (const origin of entries) validateHttpsUrl(name, origin, errors, { originOnly: true });
}

export function validateEnvironment(target, values) {
  const errors = [];
  const warnings = [];
  const config = TARGETS[target];
  if (!config) return { errors: [`Unknown target "${target}". Supported targets: ${Object.keys(TARGETS).join(', ')}.`], warnings };

  for (const name of config.required) {
    if (!isFilled(values[name])) errors.push(`Missing required variable: ${name}`);
    else if (/^(change-me|replace-me|your[-_])/i.test(values[name].trim())) errors.push(`${name} still contains a placeholder value.`);
  }

  for (const name of config.urls ?? []) validateHttpsUrl(name, values[name], errors);
  if (config.cors) validateCorsOrigins(config.cors, values[config.cors], errors);

  for (const name of Object.keys(values)) {
    if (/^(VITE_|EXPO_PUBLIC_)/.test(name) && /(SERVICE_ROLE|PRIVATE|TOKEN|PASSWORD|SECRET|AUTH_TOKEN)/i.test(name)) {
      if (isFilled(values[name])) errors.push(`Secret-like variable ${name} must never be placed in a browser/mobile build environment.`);
    }
  }

  if (target === 'api-worker') {
    for (const [label, names] of Object.entries(OPTIONAL_GROUPS)) {
      const present = names.filter((name) => isFilled(values[name]));
      if (present.length > 0 && present.length !== names.length) {
        const missing = names.filter((name) => !isFilled(values[name]));
        errors.push(`${label} is partially configured. Complete: ${missing.join(', ')} or leave the entire integration blank.`);
      } else if (present.length === 0) {
        warnings.push(`${label} is not configured; this channel must remain disabled until credentials and provider approval are ready.`);
      }
    }
  }

  if (target === 'customer-web' && !isFilled(values.VITE_WEB_PUSH_PUBLIC_KEY)) {
    warnings.push('Browser Push subscription setup will be unavailable until VITE_WEB_PUSH_PUBLIC_KEY is configured.');
  }

  return { errors, warnings };
}

export function validateWranglerConfig(target, contents) {
  const errors = [];
  const warnings = [];
  const expected = WORKER_CONFIGS[target];
  if (!expected) return { errors: [`No Wrangler config is defined for target "${target}".`], warnings };

  const parsed = parseWranglerToml(contents);
  if (parsed.top.name !== expected.name) errors.push(`Wrangler name must be "${expected.name}".`);
  if (parsed.top.main !== 'src/index.ts') errors.push('Wrangler main must point to src/index.ts.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(parsed.top.compatibility_date ?? ''))) {
    errors.push('Wrangler compatibility_date must be a valid YYYY-MM-DD date.');
  }
  if (!parsed.sections.has('vars')) errors.push('Wrangler [vars] section is missing.');
  if (parsed.vars.APP_ENV !== 'production') errors.push('Wrangler APP_ENV must be explicitly set to production.');
  validateCorsOrigins('Wrangler CORS_ORIGIN', parsed.vars.CORS_ORIGIN, errors);
  validateHttpsUrl('Wrangler ROUTING_BASE_URL', parsed.vars.ROUTING_BASE_URL, errors);
  if (!isFilled(parsed.vars.ROUTING_BASE_URL)) errors.push('Wrangler ROUTING_BASE_URL is missing.');

  for (const name of Object.keys(parsed.vars)) {
    if (/(SERVICE_ROLE|PRIVATE|TOKEN|PASSWORD|SECRET|AUTH_TOKEN|API_KEY)/i.test(name)) {
      errors.push(`Secret-like variable ${name} must be stored as an encrypted Cloudflare secret, not in Wrangler [vars].`);
    }
  }

  // Only the direct-dispatch Worker performs scheduled dispatch. The API Worker
  // intentionally has no Cron until notification/advertising providers and queues
  // have passed readiness and end-to-end checks.
  if (target === 'direct-worker'
    && (!parsed.sections.has('triggers') || !/crons\s*=\s*\[[^\]]+\]/.test(String(contents)))) {
    errors.push('Direct-dispatch Wrangler config must define a non-empty [triggers].crons schedule.');
  }
  return { errors, warnings, parsed };
}

export function validateWebPushCompareRequirement(workerValues, hasCompareFile) {
  const errors = [];
  const configured = [
    workerValues?.WEB_PUSH_VAPID_PUBLIC_KEY,
    workerValues?.WEB_PUSH_VAPID_PRIVATE_KEY,
    workerValues?.WEB_PUSH_VAPID_SUBJECT,
  ].some(isFilled);
  if (configured && !hasCompareFile) {
    errors.push('Browser Web Push is configured on the API Worker; pass --compare-file with the customer web production environment to verify the public VAPID key matches.');
  }
  return errors;
}

export function validateWebPushPair(customerValues, workerValues) {
  const errors = [];
  const customerKey = customerValues?.VITE_WEB_PUSH_PUBLIC_KEY;
  const workerKey = workerValues?.WEB_PUSH_VAPID_PUBLIC_KEY;
  const workerPrivate = workerValues?.WEB_PUSH_VAPID_PRIVATE_KEY;
  const workerSubject = workerValues?.WEB_PUSH_VAPID_SUBJECT;
  const customerSet = isFilled(customerKey);
  const workerAny = [workerKey, workerPrivate, workerSubject].some(isFilled);
  if (customerSet !== workerAny) {
    errors.push('Browser Web Push must be configured on both customer web and the API Worker, or disabled on both.');
  }
  if (workerAny) {
    if (![workerKey, workerPrivate, workerSubject].every(isFilled)) {
      errors.push('API Worker Web Push requires public key, private key, and subject together.');
    }
    if (!customerSet) errors.push('Customer web VITE_WEB_PUSH_PUBLIC_KEY is missing while API Worker Web Push is enabled.');
    else if (isFilled(workerKey) && customerKey.trim() !== workerKey.trim()) {
      errors.push('Customer VITE_WEB_PUSH_PUBLIC_KEY does not match API Worker WEB_PUSH_VAPID_PUBLIC_KEY.');
    }
  }
  return errors;
}

function usage() {
  return [
    'Usage:',
    '  node scripts/production-preflight.mjs --target <target> --file <env-file> [--wrangler-file <wrangler.toml>] [--compare-file <customer-env-file>]',
    '',
    `Targets: ${Object.keys(TARGETS).join(', ')}`,
    'Worker targets also validate their Wrangler config (defaults to the workspace wrangler.toml).',
    'The checker reports variable names only; it never prints secret values.',
  ].join('\n');
}

function readEnvFile(filePath, errors) {
  if (!filePath) return {};
  const resolved = path.resolve(ROOT, filePath);
  if (!fs.existsSync(resolved)) {
    errors.push(`Environment file not found: ${path.relative(ROOT, resolved)}`);
    return {};
  }
  return parseEnvFile(fs.readFileSync(resolved, 'utf8'));
}

function main(argv) {
  const args = new Map();
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--help' || argv[i] === '-h') {
      console.log(usage());
      return 0;
    }
    if (argv[i].startsWith('--')) args.set(argv[i].slice(2), argv[i + 1] ?? '');
  }

  const target = args.get('target');
  const file = args.get('file');
  if (!target || !file) {
    console.error(usage());
    return 2;
  }

  const errors = [];
  const warnings = [];
  const fileValues = readEnvFile(file, errors);
  const values = { ...fileValues, ...process.env };
  const envResult = validateEnvironment(target, values);
  errors.push(...envResult.errors);
  warnings.push(...envResult.warnings);

  console.log(`Production preflight: ${target}`);
  console.log(`Environment file: ${path.relative(ROOT, path.resolve(ROOT, file))}`);

  if (WORKER_CONFIGS[target]) {
    const wranglerFile = args.get('wrangler-file') || WORKER_CONFIGS[target].file;
    const resolved = path.resolve(ROOT, wranglerFile);
    if (!fs.existsSync(resolved)) {
      errors.push(`Wrangler config not found: ${path.relative(ROOT, resolved)}`);
    } else {
      const wranglerResult = validateWranglerConfig(target, fs.readFileSync(resolved, 'utf8'));
      errors.push(...wranglerResult.errors);
      warnings.push(...wranglerResult.warnings);
      console.log(`Wrangler config: ${path.relative(ROOT, resolved)}`);
      if (isFilled(values.CORS_ORIGIN) && values.CORS_ORIGIN.trim() !== String(wranglerResult.parsed?.vars.CORS_ORIGIN ?? '').trim()) {
        warnings.push('Local Worker CORS_ORIGIN differs from the Wrangler production [vars] value.');
      }
      if (isFilled(values.ROUTING_BASE_URL) && values.ROUTING_BASE_URL.trim() !== String(wranglerResult.parsed?.vars.ROUTING_BASE_URL ?? '').trim()) {
        warnings.push('Local Worker ROUTING_BASE_URL differs from the Wrangler production [vars] value.');
      }
    }
  }

  if (target === 'api-worker') {
    errors.push(...validateWebPushCompareRequirement(values, args.has('compare-file')));
    if (args.has('compare-file')) {
      const compareValues = readEnvFile(args.get('compare-file'), errors);
      errors.push(...validateWebPushPair(compareValues, values));
      console.log(`Web Push comparison file: ${path.relative(ROOT, path.resolve(ROOT, args.get('compare-file')))}`);
    }
  }

  for (const warning of warnings) console.warn(`WARN  ${warning}`);
  for (const error of errors) console.error(`FAIL  ${error}`);
  if (errors.length) {
    console.error(`Preflight failed with ${errors.length} issue(s).`);
    return 1;
  }
  console.log('PASS  Required environment values and Worker production configuration checks passed.');
  console.log('NOTE  This does not prove remote Cloudflare secrets, Supabase policies, or provider credentials are active.');
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
