# SESSION 14 — Contact Exchange Test Checklist

## Authorization
- [ ] Anonymous user cannot execute `get_active_order_contact`.
- [ ] Customer A can read driver contact only for their own active order.
- [ ] Customer A cannot read Customer B's order contact.
- [ ] Assigned driver can read customer contact for their own accepted assignment.
- [ ] Another driver cannot read the customer's phone.
- [ ] A driver who only received an offer cannot read the customer's phone.
- [ ] Authorized company staff can read contact data; unauthorized users cannot.

## Lifecycle
- [ ] Contact is available in `assigned`.
- [ ] Contact is available in `picked_up`.
- [ ] Contact is available in `on_the_way`.
- [ ] Contact is unavailable after `delivered`.
- [ ] Contact is unavailable after cancellation or assignment completion.
- [ ] If the assignment is reassigned, the former driver loses access.

## Privacy and audit
- [ ] Successful customer, driver, and staff access creates an `audit_logs` row.
- [ ] Audit row records actor, order, assignment, viewer role, and returned fields.
- [ ] Phone numbers are not added to public order queries or realtime payloads.
- [ ] Customer UI shows only the driver's phone.
- [ ] Driver UI shows only the customer's phone.
- [ ] Phone values are rendered as `tel:` links and are not copied into persistent client storage.

## Device checks
- [ ] Android opens the phone dialer from the driver app.
- [ ] iOS opens the phone dialer from the driver app.
- [ ] Customer web opens the device's configured phone handler.
