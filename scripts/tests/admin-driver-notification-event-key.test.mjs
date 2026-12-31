import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(
  new URL('../../supabase/migrations/20261231160000_fix_admin_driver_notification_event_key.sql', import.meta.url),
  'utf8',
);

test('each admin driver announcement receives a fresh idempotency event key', () => {
  assert.match(migration, /v_event_key\s+text\s*:=\s*'admin_message:'\s*\|\|\s*gen_random_uuid\(\)::text/i);
  assert.match(migration, /jsonb_build_object\([\s\S]*'event_key',\s*v_event_key[\s\S]*\)/i);
  assert.match(migration, /\n\s*v_event_key,\s*'sent',\s*now\(\)/i);
  assert.doesNotMatch(migration, /\n\s*'admin_message',\s*'sent',\s*now\(\)/i);
});

test('driver announcement authorization and execute grants remain restricted', () => {
  assert.match(migration, /public\.has_role\('owner'\)[\s\S]*public\.has_role\('admin'\)[\s\S]*public\.has_role\('operations'\)/i);
  assert.match(migration, /revoke all on function public\.admin_send_driver_notification\(text,text,uuid\) from public, anon/i);
  assert.match(migration, /grant execute on function public\.admin_send_driver_notification\(text,text,uuid\) to authenticated/i);
});
