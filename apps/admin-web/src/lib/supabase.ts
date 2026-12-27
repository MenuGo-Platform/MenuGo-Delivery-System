import { createClient } from '@supabase/supabase-js';
import type { Database } from '@delivery/shared';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabase = url && anonKey ? createClient<Database>(url, anonKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
}) : null;

// Supabase's generated RPC types do not encode SQL argument nullability.
export function nullableRpcArg<T>(value: T | null): T {
  return value as unknown as T;
}
