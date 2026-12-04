# Session 17 — Integration test checklist

Apply migrations in order, including `20261202001700_restaurant_pickup_orders.sql`, then test with real authenticated Supabase accounts.

## Customer — delivery
- [ ] Browse active registered restaurants and open a menu.
- [ ] Add products with required and optional product options.
- [ ] Choose delivery and select/save a valid address.
- [ ] Obtain a current road-distance quote.
- [ ] Confirm order; verify `fulfillment_type = 'delivery'`, address snapshot, road-based delivery fee, service fee, and SYP total.
- [ ] Verify the order appears in the linked restaurant inbox.
- [ ] Mark confirmed → preparing → ready from the restaurant portal.
- [ ] Verify a delivery dispatch row is queued when the order becomes ready.

## Customer — self-pickup
- [ ] Choose self-pickup without selecting or saving a customer address.
- [ ] Confirm order with the same product/option validation and minimum-order rules.
- [ ] Verify `fulfillment_type = 'pickup'`, `address_id IS NULL`, `delivery_location IS NULL`, delivery fee = 0, service fee = 0, and total = subtotal.
- [ ] Verify the order appears in the same restaurant inbox and is labeled self-pickup.
- [ ] Move it through confirmed → preparing → ready.
- [ ] Verify no `delivery_dispatches` row and no `delivery_assignments` row are created.
- [ ] Verify the customer tracking page shows self-pickup and no delivery address, driver contact, or live driver map.
- [ ] Verify a direct attempt to create a driver assignment for the pickup order is rejected.

## Security and regression
- [ ] Anonymous users cannot create orders.
- [ ] A customer cannot use another customer's address for delivery.
- [ ] Inactive restaurants and unavailable/foreign products/options are rejected.
- [ ] Existing orders without an explicit fulfillment value are treated as delivery.
- [ ] Existing delivery checkout and automatic dispatch continue to work unchanged.
- [ ] Notifications continue to be generated for customer and restaurant recipients.
