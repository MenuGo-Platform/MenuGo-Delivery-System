# Session 08 — Verification checklist

Run after applying migrations 001–008 to a non-production Supabase project and configuring the driver app.

## Authentication and approval
- [ ] A driver can request an SMS OTP using an international phone number.
- [ ] A valid OTP signs the user in.
- [ ] A user with no driver record cannot enable availability or see offers.
- [ ] A pending, rejected, or suspended driver cannot enable availability or accept an offer.
- [ ] An approved driver can open the driver workspace.

## Availability
- [ ] An approved driver can switch from paused/offline to available.
- [ ] An approved driver can pause receiving new offers.
- [ ] A driver with an accepted active assignment remains busy.
- [ ] A user cannot update another driver's availability by calling the RPC directly.

## Offers
- [ ] An assigned driver can read their own offer and its order details.
- [ ] An unrelated driver cannot read or respond to the offer.
- [ ] The offer displays order number, restaurant, restaurant address, customer address, SYP delivery fee, driver notes, and response deadline.
- [ ] The driver can reject an unexpired offer.
- [ ] The driver can accept an unexpired offer only while available and only when the order is ready.
- [ ] An expired offer cannot be accepted and is marked expired when the response RPC is called.
- [ ] Two concurrent offer acceptances for the same driver cannot both succeed.
- [ ] A driver cannot accept an offer assigned to another driver.

## Delivery progress
- [ ] Accepted offer changes order status from `ready` to `assigned`.
- [ ] Driver can update `assigned` → `picked_up`.
- [ ] Driver can update `picked_up` → `on_the_way`.
- [ ] Driver can update `on_the_way` → `delivered`.
- [ ] Skipping or reversing a state is rejected.
- [ ] Completing delivery marks the assignment completed and returns the driver to available.
- [ ] Order status history records the status transitions.

## Manual app checks
- [ ] Driver workspace refreshes offers while open.
- [ ] Offer countdown updates visibly.
- [ ] Active task shows order items, notes, addresses, fee, and current status.
- [ ] Buttons are disabled while a request is being processed.
- [ ] Sign-out returns to the OTP login screen.
