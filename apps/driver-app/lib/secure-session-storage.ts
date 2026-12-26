import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createChunkedSessionStorage } from './secure-session-chunks.mjs';

const secure = createChunkedSessionStorage(SecureStore);
const migrationLocks = new Map<string, Promise<void>>();

/** Supabase-compatible auth storage. Legacy AsyncStorage is retained until a
 * SecureStore write has been read back and verified successfully. */
export const secureSessionStorage = {
  async getItem(key: string): Promise<string | null> {
    const current = await secure.getItem(key);
    if (current !== null) return current;
    const legacy = await AsyncStorage.getItem(key);
    if (legacy === null) return null;
    let migration = migrationLocks.get(key);
    if (!migration) {
      migration = (async () => {
        await secure.setItem(key, legacy);
        const verified = await secure.getItem(key);
        if (verified !== legacy) throw new Error('تعذر التحقق من ترحيل جلسة الدخول الآمنة.');
        await AsyncStorage.removeItem(key);
      })().finally(() => migrationLocks.delete(key));
      migrationLocks.set(key, migration);
    }
    await migration;
    return secure.getItem(key);
  },
  setItem(key: string, value: string): Promise<void> { return secure.setItem(key, value); },
  async removeItem(key: string): Promise<void> {
    await secure.removeItem(key);
    await AsyncStorage.removeItem(key);
  },
};
