# Session 17 — Electronic orders from registered restaurants

## Starting point
Built directly on `Delivery-Management-System-Session-16.zip`; all previous session files and features were retained.

## Scope delivered
- Retained the existing registered-restaurant catalogue, categories, product variants/options, cart, customer login, restaurant order inbox, and sequential restaurant workflow.
- Added an explicit order fulfillment type: `delivery` or `pickup`.
- Customer checkout now lets the customer choose delivery to a saved/new address or self-pickup from the restaurant.
- Delivery checkout keeps the existing trusted road-distance quote, address validation, pricing, and delivery-order creation path.
- Pickup checkout does not require a customer address or map location, does not calculate or charge delivery/service fees, and records the order as `fulfillment_type = 'pickup'`.
- Both fulfillment types create the same `orders` and `order_items` records and use the same restaurant status flow: placed → confirmed → preparing → ready.
- The restaurant portal labels each order as delivery or self-pickup and shows the relevant fee information.
- Customer order tracking displays the fulfillment type and hides delivery-address, driver-contact, and driver-map sections for pickup orders.

## Dispatch and safety
- Existing orders default to `delivery`, preserving historical behavior.
- The ready-order dispatch trigger only enqueues delivery orders.
- The due-order scan and driver-offer RPC exclude pickup orders.
- A database trigger rejects any attempt to attach a driver assignment to a pickup order.
- Pickup orders retain the normal customer/restaurant order status history and existing in-app notification behavior.
- The pickup creation RPC validates the authenticated customer, active restaurant, available products, option ownership/availability/selection limits, quantities, minimum order amount, and cash payment method on the server.
- Pickup orders store a minimal pickup marker in the non-null legacy address snapshot column; no customer address or coordinates are stored for pickup.

## Important boundaries
- Session 21 has not yet introduced admin service toggles. Self-pickup is currently available in the customer checkout wherever this app is deployed.
- Payment remains cash only, matching the existing checkout implementation.
- Restaurant acceptance/preparation/readiness uses the existing restaurant portal and RPC; no separate restaurant ordering system was created.
- No driver task is created for pickup orders. The customer collects the order from the restaurant.
- WhatsApp and phone ordering are outside this session (Sessions 18 and 19).

## Validation
- Customer and restaurant TSX files passed TypeScript transpilation with zero syntax diagnostics.
- Migration was reviewed statically for schema/function consistency and dispatch guards.
- Full workspace build/typecheck was not run because workspace dependencies are not installed.
- Migration has not been applied to a live Supabase project; checkout, restaurant workflow, and dispatch exclusion require integration tests after applying it.
