# Session 05 — Restaurant menu catalogue

## Scope delivered
- Added a Supabase migration for catalogue integrity, indexes, and the public `restaurant-menu-images` storage bucket.
- Added a database trigger ensuring a product's category belongs to the same restaurant.
- Added validation for required/single/multiple option selection rules and non-negative option surcharges.
- Added restaurant dashboard workflows to create categories, create/edit products, upload product images, set SYP whole-pound prices, toggle availability, create option groups, and add option values.
- Added customer-facing discovery of active restaurants, menu categories, available products, option previews, and a local preview cart.
- Kept the existing phone/SMS login and all prior application files.

## Currency
All product and option prices are entered and displayed as whole Syrian pounds (SYP / ل.س). Existing database column names `price_minor` and `price_delta_minor` are retained to avoid breaking earlier migrations; their documented meaning is whole SYP, not fractional minor units.

## Security and behavior
- Public menu reads continue to depend on the existing RLS policies: only active restaurants, active categories, available products, and available option values are visible publicly.
- Restaurant menu writes remain limited by existing `can_manage_restaurant` policies and active-restaurant checks introduced in Session 04.
- Storage object paths are scoped under the restaurant UUID and writes are checked against restaurant membership.
- This session's cart is a browser-side preview only. It does not create an order or accept payment; order creation will be implemented in a later session through a trusted server/RPC path that revalidates current prices and options.

## Verification
- Source-level checks and archive integrity checks were run.
- A live Supabase migration, SMS delivery, storage upload, and production build were not run because no Supabase project credentials or installed package environment are connected in this workspace.
