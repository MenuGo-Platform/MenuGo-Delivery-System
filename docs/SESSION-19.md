# Session 19 — Phone-assisted restaurant orders

## Starting point
Built directly on `Delivery-Management-System-Session-18.zip`. Previous session files and features are retained.

## Scope delivered

Two phone-order paths are represented inside the shared `orders` model, using `order_channel = 'phone'` and `fulfillment_type = 'delivery'`.

### 1) Customer calls the restaurant
- The customer selects a registered restaurant, writes the food/request details, enters the price already agreed with the restaurant, selects a saved delivery address, and obtains a current road-distance delivery quote.
- The order is recorded in the platform with the agreed restaurant amount and the immutable delivery quote.
- The order is ready for normal driver dispatch; no restaurant portal acceptance is required because the customer has already negotiated the food and price.
- The driver completes the normal pickup and delivery workflow.

### 2) Driver calls the restaurant for the customer
- The customer enters free-text instructions and can provide an expected price or leave it at zero.
- A delivery task is created for a driver. The restaurant phone number is snapshotted for the task and must be usable for this flow.
- The accepted driver can call the restaurant from the driver app, record that the restaurant is unavailable, or submit the restaurant-confirmed amount.
- If the restaurant is unavailable, the driver can record that outcome; the order and assignment are cancelled and the customer receives an in-app notification.
- If the confirmed amount differs from the customer's expected amount, the order waits for customer approval. The driver cannot mark the food picked up until approval and the purchase step are recorded.
- If the confirmed amount equals the expected amount, it is treated as already approved.
- The customer can approve or reject the changed amount from the order tracking page. Rejection cancels the order and active assignment.
- After approval, the driver records that the food was purchased, then uses the existing pickup and delivery workflow.

## Pricing and records
- The delivery charge is based on the existing short-lived road-route quote; the server validates ownership, restaurant, address, expiry and single-use consumption.
- Restaurant amount, delivery fee, service fee and total are stored separately in SYP.
- The free-text request is stored as an order-item snapshot so it remains visible without inventing a catalogue product.
- `phone_order_details` records contact mode, request, expected and confirmed prices, customer approval, purchase state, timestamps, and the restaurant phone snapshot.
- `phone_order_events` provides an audit trail.
- The admin dashboard includes a phone-orders view with contact mode, request, prices, approval and delivery status.

## Security and safeguards
- Creation requires an authenticated customer, active registered restaurant, customer's own saved address and valid unused route quote.
- Quote submission requires the assigned, accepted driver.
- Customer approval/rejection requires ownership of the order.
- Driver purchase confirmation requires an accepted assignment and approved price.
- A database trigger blocks moving a driver-calls phone order to `picked_up` before purchase is recorded.
- Direct table writes to phone-order workflow tables are revoked from authenticated users; changes go through guarded RPCs.
- Driver-calls mode requires a usable restaurant phone number.
- Existing orders and WhatsApp/platform flows are not rewritten.

## Validation and limitations
- TypeScript/TSX syntax was checked for customer, driver and admin applications.
- Migration was statically reviewed against migrations 12, 17 and 18, including the route-quote and dispatch flow.
- Full workspace build/typecheck and live Supabase tests were not run because project dependencies and a connected Supabase project are unavailable.
- The driver calling the restaurant and the customer's price approval must be tested with real authenticated accounts and devices.
- The application records that a driver confirmed purchase; it does not independently verify a receipt or payment to the restaurant.
- No telephony provider or call recording is integrated; calls use the device's normal `tel:` action.
