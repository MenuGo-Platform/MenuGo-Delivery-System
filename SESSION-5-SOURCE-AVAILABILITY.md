# Session 5 source availability inventory

| Required source | Present in supplied archive? | Evidence / consequence |
|---|---|---|
| Git repository metadata / remote history | No | `.git` directory absent; latest main cannot be compared from this archive. |
| `supabase/functions/driver-whatsapp-otp/` | No | Only `supabase/functions/send-sms/index.ts` exists. |
| `apps/driver-app/data/syrian-locations.ts` | No | No authoritative 14-governorate/422-locality dataset to use. |
| `apps/driver-app/components/SearchableLocationSelect.tsx` | No | No reusable governorate/locality selector component. |
| `supabase/migrations/20261223190000_session8_driver_profile_delivery_wallet_hardening.sql` | No | Session 43, Session 8 and OTP audits relying on it cannot execute. |
| `pnpm-lock.yaml` | Yes, but incomplete for Batch 1 manifest change | No `expo-secure-store` entry found; cannot claim frozen install. |
| Supabase remote schema snapshot | No | Cannot reconcile migration history, functions, grants, RLS or security warnings. |
| `apps/driver-app/lib/secure-session-storage.ts` | Yes | SecureStore adapter and legacy migration present. |
| `apps/driver-app/lib/secure-session-chunks.mjs` | Yes | Updated in Batch 2 with manifest-first recovery journal behavior. |
| Driver/admin statistics services | Yes | RPC contract calls present and static audits pass. |
