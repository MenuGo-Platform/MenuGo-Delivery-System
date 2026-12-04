# Session 22 — Cart and Checkout Test Checklist

## Cart UI
- [ ] Add products from one restaurant.
- [ ] Attempt to add a product from a second restaurant; UI must reject it.
- [ ] Increase and decrease quantity.
- [ ] Decrease quantity to zero; line must disappear.
- [ ] Remove a line explicitly.
- [ ] Clear the cart.
- [ ] Confirm any cart mutation invalidates the previously calculated delivery quote.
- [ ] Verify selected option names and per-line totals.

## Checkout display
- [ ] Delivery: show subtotal, delivery fee, service fee, and estimated total.
- [ ] Pickup: show zero delivery fee and zero service fee.
- [ ] Delivery confirmation requires a selected address and valid route quote.
- [ ] Pickup does not require a delivery address or route quote.
- [ ] Restaurant and driver notes remain separate.

## Server/database
- [ ] Current product price is re-read by the checkout RPC.
- [ ] Current product availability is re-checked by the checkout RPC.
- [ ] Invalid/unavailable option values are rejected.
- [ ] Expired or consumed route quote is rejected.
- [ ] Changed address coordinates or pricing rule invalidate old route quote.
- [ ] Cross-restaurant order item insertion is rejected by the new trigger.
- [ ] Unavailable product insertion is rejected by the new trigger.
- [ ] Invalid quantity and inconsistent line total are rejected.
- [ ] Historical order items remain unchanged.
- [ ] Pickup order creates no driver dispatch and has zero delivery/service fees.
- [ ] WhatsApp order creation is separate from proof of WhatsApp send or restaurant acceptance.

## Environment checks
- [ ] Apply migrations in timestamp order on a test Supabase project.
- [ ] Run workspace install, TypeScript checks, and production build.
- [ ] Run end-to-end checkout tests against test data.
- [ ] Do not mark production-ready until all above checks pass.
