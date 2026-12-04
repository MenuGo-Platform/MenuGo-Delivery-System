# Session 03 — Authentication, accounts, roles, and contact access

## Delivered
- Added Supabase JS clients to customer, restaurant, and admin web apps and the Expo driver app.
- Added phone-number SMS OTP sign-in screens to all four apps.
- Added a database trigger on `auth.users` that creates `profiles`, `customers`, and the `customer` role for a new authenticated account.
- New accounts receive only the customer role by default. Driver, restaurant, and staff permissions must be granted by reviewed/admin workflows; the client cannot self-assign privileged roles.
- Added `get_order_contact_details(uuid)`, a narrowly scoped authenticated RPC. It returns the customer's and currently assigned driver's names and phone numbers only while an accepted assignment is active and only to the order's customer, assigned driver, or company staff.
- Enforced `SYP` as the only currency for orders and financial transactions. All amount fields are whole Syrian pounds. Legacy `*_minor` column names remain unchanged for compatibility and are documented as whole SYP values.
- Corrected shared role names to match the database role codes and added shared SYP formatting constants.
- Removed the invalid notification icon path from the Expo config (the notification color setting remains).

## Required setup outside this ZIP
1. Create/select the Supabase project and apply all migrations in order.
2. In Supabase Auth, enable Phone sign-in and configure a real SMS provider. SMS delivery is not operational until this is configured.
3. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` for each web app build.
4. Set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` for the Expo driver app.
5. Never put the Supabase service-role key in any web or mobile app environment variable.
6. Configure role assignment and driver approval through a trusted admin workflow before granting driver/restaurant/staff roles.

## Important security notes
- Phone numbers are not exposed through a broad public profile query for order contact. The intended contact path is the RPC above.
- Contact details are available only after a driver has accepted an assignment and while the order is in `assigned`, `picked_up`, or `on_the_way` status.
- The current schema's profile RLS allows users to read their own profile and company staff to read profiles. It does not expose arbitrary profiles to other customers.
- The OTP screens are UI/client integration only; they do not prove that the SMS provider or remote Supabase project is configured.

## Validation
- Static source checks and ZIP integrity checks were run for this session.
- No remote Supabase project was connected, no migrations were applied to a live database, and no SMS was sent.
- Dependency installation and production builds require network/package installation and have not been claimed as successful unless separately verified.
