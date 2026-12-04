# Session 04 — Restaurant onboarding, membership, and QR identity

## Scope delivered
- Added a restaurant application workflow for authenticated accounts. Applications create a `pending` restaurant and link the applicant as its owner; submission does not activate the restaurant or grant the privileged `restaurant` role.
- Added an owner/admin-only review RPC. Approval activates the restaurant and grants the restaurant role to its applicant owner; rejection leaves the restaurant unavailable to customers.
- Added an owner/admin-only membership RPC for adding/removing restaurant staff and assigning `owner`, `manager`, or `staff` access levels.
- Automatically creates one QR record per restaurant and backfills existing restaurants. QR `public_code` is random and independent of the restaurant name/slug, so renaming the restaurant does not invalidate printed QR codes.
- Added public QR resolution for active restaurants and a scan-recording RPC that does not store raw IP addresses.
- Restricted direct client mutation of restaurant approval-sensitive fields and QR records. Restaurant profile editing is limited to display/contact/location/menu-preparation fields; approval state and commission remain controlled by the company.
- Tightened restaurant hours, categories, and products management so linked restaurant users can manage them only while the restaurant is active.
- Added the first authenticated restaurant portal workflow: SMS sign-in, view linked restaurant/application status, and submit a restaurant application with address and optional coordinates.
- All money remains whole Syrian pounds (SYP); no alternate currency was introduced.

## Migration
Apply `supabase/migrations/20261201000400_restaurant_onboarding_management_and_qr.sql` after Sessions 01–03.

## Important operational notes
- Supabase Auth phone sign-in and a real SMS provider must be configured before OTP can be delivered.
- The application form is a first onboarding step, not a finished restaurant operations dashboard. Product CRUD, image upload, hours editor, QR download/print UI, and customer-facing restaurant pages are scheduled for later sessions.
- Restaurant map coordinates are optional at application time; the platform should require/verify a usable location before enabling delivery operations.
- QR scan recording should be called from a trusted edge/API path or rate-limited endpoint in production to mitigate automated scan spam. The database function deliberately records no raw IP address.
- The QR public code is stable unless the QR row itself is deleted by a privileged database operator. Authenticated clients cannot mutate or delete QR rows.

## Validation performed
- Checked migration references against the existing schema, including the audit log column names.
- Checked JSON manifests/configuration and TypeScript source structure statically.
- Checked ZIP integrity after packaging.
- No Supabase project was connected; the migration has not been applied to a live PostgreSQL database. No SMS, real QR scan, or production build was run in this environment.
