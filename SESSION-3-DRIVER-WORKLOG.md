# MenuGo Driver App — Session 3 Worklog

## Implemented in app source
- Replaced the embedded profile panel in all driver states with a dedicated profile screen and explicit Close action. While open, dashboard/order content is not rendered.
- Removed email address from the driver profile editing UI and profile change payload.
- Removed the optional email notification channel from the driver app preferences UI; in-app notifications and push remain.
- Removed the driver wallet/earnings/history card and its wallet RPC loading from the driver app. No financial tables, RPCs, or historical records were deleted or modified.
- Added optional photo selection and in-app preview using the device photo library.

## Storage limitation — not yet persistent
- The live project has a private `driver-documents` bucket. Its existing INSERT policy allows a driver to upload under their own driver ID, but its SELECT policy is staff-only.
- The `profiles.avatar_url` column exists and the driver can update their own profile row, but the current storage policies do not let the driver read their private avatar object or generate a signed URL.
- To avoid weakening production storage security or changing production policies without explicit approval, this session only adds photo selection/preview. Persistent avatar upload/display requires an approved storage policy and a secure admin/driver retrieval path.

## Production impact
- No database schema, storage bucket, storage policy, or financial data was changed.

## Verification
- Source-level TSX parse/transpile check: passed with zero TypeScript parser/transpile diagnostics.
- Full app typecheck/build and physical-device testing are not claimed.
