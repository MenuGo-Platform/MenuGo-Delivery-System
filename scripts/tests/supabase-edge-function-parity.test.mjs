import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('Supabase Edge Function sources match the tracked deployment inventory and avoid embedded secrets', () => {
  const otp = read('supabase/functions/driver-whatsapp-otp/index.ts');
  const sms = read('supabase/functions/send-sms/index.ts');
  const owner = read('supabase/functions/super-worker/index.ts');
  const smooth = read('supabase/functions/smooth-processor/index.ts');
  const config = read('supabase/config.toml');
  const envExample = read('supabase/functions/.env.example');

  assert.match(otp, /SCRIWO_OTP_SECRET_KEY/);
  assert.match(otp, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.ok(otp.includes(String.raw`/Bearer\s+\S+/gi`), 'OTP provider bearer tokens must be redacted');
  assert.ok(otp.includes(String.raw`/\+?[1-9]\d{7,14}/g`), 'OTP provider phone numbers must be redacted');
  assert.ok(otp.includes(String.raw`/\b\d{4,8}\b/g`), 'OTP codes must be redacted from provider logs');
  assert.match(otp, /cf-connecting-ip/);
  assert.doesNotMatch(otp, /error\.message\s*:\s*error\.message/);

  assert.match(sms, /TEXTBEE_DEVICE_ID/);
  assert.match(sms, /deviceId:\s*TEXTBEE_DEVICE_ID/);
  assert.match(sms, /AbortSignal\.timeout\(12000\)/);
  assert.doesNotMatch(sms, /TextBee rejected SMS:[\s\S]{0,100}responseText/);

  for (const key of ['OWNER_ID', 'OWNER_EMAIL', 'OWNER_PHONE']) {
    assert.match(owner, new RegExp(`Deno\\.env\\.get\\(["']${key}["']\\)`));
    assert.doesNotMatch(owner, new RegExp(`const ${key}\\s*=\\s*["'][^"']+["']`));
  }
  assert.match(owner, /OWNER_SETUP_SECRET/);
  assert.match(smooth, /withSupabase/);

  assert.match(config, /major_version\s*=\s*17/);
  assert.match(config, /\[functions\.driver-whatsapp-otp\]\s*verify_jwt = false/);
  assert.match(config, /\[functions\.send-sms\]\s*verify_jwt = false/);
  assert.match(config, /\[functions\.super-worker\]\s*verify_jwt = true/);
  assert.match(envExample, /SCRIWO_OTP_SECRET_KEY/);
  assert.match(envExample, /OWNER_SETUP_SECRET/);
  assert.match(read('.gitignore'), /supabase\/\.temp\//);
});
