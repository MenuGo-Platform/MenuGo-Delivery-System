# Session 31 — Customer Accounts & Addresses Checklist

Run against a disposable Supabase project after applying every migration through `20261203003200`.

## Role isolation
- [ ] Owner can call `admin_list_customers` and `admin_get_customer_details`.
- [ ] Admin can call customer administration RPCs.
- [ ] Operations cannot call customer administration RPCs.
- [ ] Accountant and restaurant roles cannot call customer administration RPCs.
- [ ] An authenticated customer cannot read another customer's profile, address book, or order history.
- [ ] Operations cannot directly select customer-only profiles or customer address rows; driver/restaurant profile access needed by operations remains available.
- [ ] Anonymous users cannot call the customer history or administrative RPCs.

## Account data and Auth
- [ ] Customer list returns profile name, status, timestamps, order count and active-address count.
- [ ] Search works for name, phone, email and UUID.
- [ ] Email is sourced from `auth.users.email`; `email_confirmed_at` is displayed separately.
- [ ] Phone is shown with its separate `auth.users.phone_confirmed_at` state; a populated profile phone alone is not labeled verified.
- [ ] Turning off the Session 21 SMS setting does not retroactively mark existing phone numbers confirmed.
- [ ] Admin cannot change phone or email through the customer management RPCs.
- [ ] Name/status changes require a reason and create an `audit_logs` row.
- [ ] Disabling a customer-only account prevents new order insertion.
- [ ] Disabling a user who also has a driver/restaurant/company role through this screen is rejected.
- [ ] Historical orders remain readable and are not deleted after account deactivation.

## Address book
- [ ] Customer can have multiple active addresses.
- [ ] Customer sees only active addresses.
- [ ] Owner/admin can read address coordinates and edit address data.
- [ ] Address edit requires valid coordinates and a reason; audit log stores the change.
- [ ] Setting an address as default clears the previous active default.
- [ ] At most one active address is default for a customer.
- [ ] Archiving an address sets `is_active=false`, `archived_at`, and `archived_by`.
- [ ] Archiving the default address selects another active address or clears `customers.default_address_id`.
- [ ] An archived address is hidden from the customer and cannot be selected for a new delivery order.
- [ ] Existing orders keep their `address_id` reference and immutable `delivery_address_snapshot`.
- [ ] Authenticated users cannot physically delete rows from `customer_addresses`.

## Order history
- [ ] `get_customer_order_history` returns only the authenticated customer's orders.
- [ ] Admin detail returns the latest 50 orders, items, selected-option snapshots, status history and accepted/completed driver assignment contact where present.
- [ ] Historical driver contact is not returned by the customer-facing order-history RPC.
- [ ] Inactive restaurants do not erase the saved restaurant name from historical detail.
- [ ] Changing a current address does not change an existing order snapshot.

## Customer reorder
- [ ] History is visible only after sign-in.
- [ ] Reorder supports multiple lines for the same product when option selections differ; it only preloads a cart and never submits automatically.
- [ ] Signing out or switching accounts while history/address requests are in flight does not display the previous user data.
- [ ] Inactive restaurant or disabled order channels block preloading.
- [ ] Unavailable or deleted product blocks the whole reorder without silently dropping lines.
- [ ] Missing or unavailable option values block the whole reorder.
- [ ] Required option groups are checked against the current catalogue.
- [ ] Current product/option prices are used in the cart.
- [ ] Delivery checkout requires a current active address and a fresh route quote.
- [ ] Pickup is offered only when the self-pickup service remains enabled.
- [ ] Customer must review and confirm the new order.

## Regression and build
- [ ] `pnpm --filter @delivery/shared test`
- [ ] `pnpm --filter @delivery/admin-web typecheck`
- [ ] `pnpm --filter @delivery/customer-web typecheck`
- [ ] `pnpm --filter @delivery/admin-web build`
- [ ] `pnpm --filter @delivery/customer-web build`
- [ ] Test owner/admin/operations/customer flows in browser.
