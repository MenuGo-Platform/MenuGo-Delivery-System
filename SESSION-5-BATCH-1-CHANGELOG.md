# MenuGo Session 5 — Batch 1 changelog

Base: user-supplied `MenuGo-Session-4-FINAL-CLOSEOUT.zip`, nested `Session-6-archive-source-snapshot.zip`.

## Implemented in this batch
- Added `expo-secure-store` to the driver app dependencies and Expo config plugin list.
- Added a Supabase auth storage adapter backed by SecureStore with legacy AsyncStorage migration; legacy data is deleted only after read-back verification.
- Added crash-safe two-slot chunk storage with manifest validation, checksum, serialized operations, and logout cleanup.
- Wired Supabase automatic token refresh to React Native AppState foreground/background transitions.
- Replaced driver statistics calls with `get_my_driver_order_statistics(p_from, p_to)` and normalized its JSONB response.
- Replaced admin statistics calls with `get_admin_driver_order_statistics(p_from, p_to)` and rendered returned aggregate totals and driver rows without recomputing server-owned statistics.
- Removed phone from driver profile-change payload; profile phone is now read-only. Existing manager review RPC flow and pending-request guard remain.
- Aligned Expo owner and EAS project ID to the values explicitly supplied in the task.
- Added storage regression tests and profile safety audit; updated statistics audits to the requested RPC contracts.

## Explicitly not completed in Batch 1
- Latest GitHub `main` could not be fetched from this runtime (DNS/network unavailable); the GitHub connection has been offered and must be connected to verify/merge latest upstream changes.
- `pnpm-lock.yaml` was not regenerated because pnpm could not be bootstrapped from the registry. Do not treat the dependency change as frozen-install verified.
- No active `driver-whatsapp-otp` source exists in this snapshot. Only `send-sms` is present. No replacement function was invented.
- `syrian-locations.ts` and `SearchableLocationSelect.tsx` are absent from this snapshot. No geographic data was fabricated.
- Session 8 profile/wallet hardening migration and ten other DB-only production migration sources remain unavailable per the supplied Session 4 closeout; no SQL was fabricated or applied.
- No Supabase remote connection, SQL execution, deployment, GitHub write, EAS build or app release was performed.
