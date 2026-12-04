# Session 06 test checklist

- [ ] Apply migrations 001–006 in order on a clean Supabase project.
- [ ] Sign in as customer A and save an address with valid coordinates.
- [ ] Confirm customer B cannot read or use customer A's address.
- [ ] Confirm a customer can have only one default address.
- [ ] Confirm an address outside all active delivery zones cannot be checked out.
- [ ] Confirm checkout fails when the restaurant has no location or no active zone pricing rule.
- [ ] Change a product price after loading the cart; confirm checkout uses the current database price.
- [ ] Submit a product ID belonging to another restaurant; confirm checkout rejects it.
- [ ] Submit an unavailable product or option; confirm checkout rejects it.
- [ ] Submit invalid required/multiple option selections; confirm checkout rejects it.
- [ ] Confirm the total equals subtotal + delivery fee + service fee, all in whole SYP.
- [ ] Confirm the order, item snapshots and initial status history are created together.
- [ ] Confirm online/card payment methods are rejected until integration is implemented.
- [ ] Confirm cart rejects products from a second restaurant.
