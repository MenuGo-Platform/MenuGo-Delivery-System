import test from 'node:test';
import assert from 'node:assert/strict';
import { createChunkedSessionStorage } from '../lib/secure-session-chunks.mjs';

function memoryStore({ failAt } = {}) {
  const values = new Map(); let writes = 0;
  return {
    values,
    async getItemAsync(key) { return values.get(key) ?? null; },
    async setItemAsync(key, value) { writes++; if (failAt && writes === failAt) throw new Error('simulated interruption'); values.set(key, value); },
    async deleteItemAsync(key) { values.delete(key); },
  };
}

test('small session round-trips', async () => {
  const storage = createChunkedSessionStorage(memoryStore());
  await storage.setItem('auth', '{"access_token":"small"}');
  assert.equal(await storage.getItem('auth'), '{"access_token":"small"}');
});

test('large session is chunked and reconstructed', async () => {
  const store = memoryStore(); const storage = createChunkedSessionStorage(store, { chunkSize: 256 });
  const session = JSON.stringify({ access_token: 'x'.repeat(9000), refresh_token: 'r'.repeat(4000) });
  await storage.setItem('auth', session);
  assert.equal(await storage.getItem('auth'), session);
  assert.ok([...store.values.keys()].filter(key => key.startsWith('auth.')).length > 2);
});

test('remove deletes active data and reads null', async () => {
  const store = memoryStore(); const storage = createChunkedSessionStorage(store, { chunkSize: 256 });
  await storage.setItem('auth', 'token'); await storage.removeItem('auth');
  assert.equal(await storage.getItem('auth'), null);
  assert.equal([...store.values.keys()].some(key => key.startsWith('auth.')), false);
});

test('corrupt chunk is never returned as a valid session', async () => {
  const store = memoryStore(); const storage = createChunkedSessionStorage(store, { chunkSize: 256 });
  await storage.setItem('auth', 'a'.repeat(700));
  const pointer = await store.getItemAsync('auth.active');
  store.values.set(`auth.${pointer}.1`, 'tampered');
  assert.equal(await storage.getItem('auth'), null);
});

test('interrupted write leaves previous committed generation readable', async () => {
  const store = memoryStore(); const storage = createChunkedSessionStorage(store, { chunkSize: 256 });
  await storage.setItem('auth', 'previous');
  let writes = 0; const original = store.setItemAsync.bind(store);
  store.setItemAsync = async (key, value) => { writes++; if (writes === 2) throw new Error('power loss'); return original(key, value); };
  await assert.rejects(storage.setItem('auth', 'n'.repeat(900)));
  store.setItemAsync = original;
  assert.equal(await storage.getItem('auth'), 'previous');
});


test('restart cleanup removes chunks left by a process interruption', async () => {
  const store = memoryStore();
  const firstProcess = createChunkedSessionStorage(store, { chunkSize: 256 });
  await firstProcess.setItem('auth', 'previous');
  const originalSet = store.setItemAsync.bind(store);
  const originalDelete = store.deleteItemAsync.bind(store);
  let chunkWrites = 0;
  store.setItemAsync = async (key, value) => {
    if (key.startsWith('auth.') && !key.endsWith('.manifest') && !key.endsWith('.active')) {
      chunkWrites++;
      if (chunkWrites === 2) throw new Error('simulated process termination');
    }
    return originalSet(key, value);
  };
  // Simulate the OS killing the process before its catch cleanup can finish.
  store.deleteItemAsync = async () => { throw new Error('process unavailable'); };
  await assert.rejects(firstProcess.setItem('auth', 'n'.repeat(900)));
  const pointer = await store.getItemAsync('auth.active');
  assert.equal(await firstProcess.getItem('auth'), 'previous');
  assert.ok(store.values.has(`auth.${pointer === 'a' ? 'b' : 'a'}${'.manifest'}`));

  store.setItemAsync = originalSet;
  store.deleteItemAsync = originalDelete;
  const restartedProcess = createChunkedSessionStorage(store, { chunkSize: 256 });
  await restartedProcess.setItem('auth', 'replacement');
  assert.equal(await restartedProcess.getItem('auth'), 'replacement');
  const active = await store.getItemAsync('auth.active');
  const inactive = active === 'a' ? 'b' : 'a';
  assert.equal([...store.values.keys()].some(key => key.startsWith(`auth.${inactive}.`)), false);
});

test('concurrent writes are serialized and last write wins', async () => {
  const storage = createChunkedSessionStorage(memoryStore(), { chunkSize: 256 });
  await Promise.all([storage.setItem('auth', 'one'), storage.setItem('auth', 'two'), storage.setItem('auth', 'three')]);
  assert.equal(await storage.getItem('auth'), 'three');
});
