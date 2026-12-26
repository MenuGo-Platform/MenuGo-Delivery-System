/** Crash-safe chunked storage for Supabase auth sessions. The active pointer is
 * the commit record: readers never observe a generation until all chunks and
 * its manifest have been written and verified. */
export const DEFAULT_CHUNK_SIZE = 1800;
const POINTER_SUFFIX = '.active';
const MANIFEST_SUFFIX = '.manifest';
const chunkKey = (base, slot, index) => `${base}.${slot}.${index}`;
const manifestKey = (base, slot) => `${base}.${slot}${MANIFEST_SUFFIX}`;
const pointerKey = base => `${base}${POINTER_SUFFIX}`;

export function createChunkedSessionStorage(store, { chunkSize = DEFAULT_CHUNK_SIZE } = {}) {
  if (!store?.getItemAsync || !store?.setItemAsync || !store?.deleteItemAsync) throw new TypeError('Secure storage adapter is incomplete');
  if (!Number.isInteger(chunkSize) || chunkSize < 256) throw new RangeError('Invalid chunk size');
  const queues = new Map();
  const serialize = (key, operation) => {
    const previous = queues.get(key) ?? Promise.resolve();
    const current = previous.catch(() => undefined).then(operation);
    queues.set(key, current);
    return current.finally(() => { if (queues.get(key) === current) queues.delete(key); });
  };
  const readGeneration = async (key, generation) => {
    const raw = await store.getItemAsync(manifestKey(key, generation));
    if (!raw) return null;
    let manifest;
    try { manifest = JSON.parse(raw); } catch { return null; }
    if (!Number.isInteger(manifest.count) || manifest.count < 1 || typeof manifest.length !== 'number' || typeof manifest.checksum !== 'string') return null;
    const parts = [];
    for (let i = 0; i < manifest.count; i++) {
      const part = await store.getItemAsync(chunkKey(key, generation, i));
      if (typeof part !== 'string') return null;
      parts.push(part);
    }
    const value = parts.join('');
    if (value.length !== manifest.length || checksum(value) !== manifest.checksum) return null;
    return value;
  };
  return {
    getItem: key => serialize(key, async () => {
      const pointer = await store.getItemAsync(pointerKey(key));
      if (pointer !== 'a' && pointer !== 'b') return null;
      return readGeneration(key, pointer);
    }),
    setItem: (key, value) => serialize(key, async () => {
      if (typeof value !== 'string') throw new TypeError('Session value must be a string');
      const previous = await store.getItemAsync(pointerKey(key));
      const slot = previous === 'a' ? 'b' : 'a';
      await removeGeneration(key, slot); // reuse inactive slot; active generation remains untouched
      const parts = value.match(new RegExp(`[\\s\\S]{1,${chunkSize}}`, 'g')) ?? [''];
      const written = [];
      try {
        // Write the recovery manifest first. If the process is killed while
        // writing chunks, the next operation can identify and remove every
        // partially written key in this inactive generation.
        const manifest = JSON.stringify({ count: parts.length, length: value.length, checksum: checksum(value) });
        await store.setItemAsync(manifestKey(key, slot), manifest);
        for (let i = 0; i < parts.length; i++) { const k = chunkKey(key, slot, i); await store.setItemAsync(k, parts[i]); written.push(k); }
        if (await readGeneration(key, slot) !== value) throw new Error('Secure session verification failed');
        await store.setItemAsync(pointerKey(key), slot); // atomic commit point
      } catch (error) {
        await Promise.allSettled([...written, manifestKey(key, slot)].map(k => store.deleteItemAsync(k)));
        throw error;
      }
      if (previous && previous !== slot) await removeGeneration(key, previous);
    }),
    removeItem: key => serialize(key, async () => {
      await store.deleteItemAsync(pointerKey(key)); // logout takes effect before cleanup
      await Promise.all([removeGeneration(key, 'a'), removeGeneration(key, 'b')]);
    }),
  };
  async function removeGeneration(key, generation) {
    const raw = await store.getItemAsync(manifestKey(key, generation));
    let count = 0; try { count = JSON.parse(raw ?? '{}').count ?? 0; } catch { /* corrupt manifest */ }
    const keys = Array.from({ length: Math.max(0, Math.min(count, 10000)) }, (_, i) => chunkKey(key, generation, i));
    await Promise.allSettled([...keys, manifestKey(key, generation)].map(k => store.deleteItemAsync(k)));
  }
}

// FNV-1a is an accidental-corruption check, not a cryptographic authenticator.
function checksum(value) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) { hash ^= value.charCodeAt(i); hash = Math.imul(hash, 0x01000193); }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
