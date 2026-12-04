# Session 18 — WhatsApp orders test checklist

## Customer flow
- [ ] Sign in as a customer and select an active restaurant with a valid international phone number.
- [ ] Add products and options from that restaurant to the cart.
- [ ] Try WhatsApp order with delivery: require a saved address and valid route quote.
- [ ] Try WhatsApp order with self-pickup: ensure no delivery address or driver notes are required.
- [ ] Confirm the order is created in `orders` and `order_items` with `order_channel = 'whatsapp'`.
- [ ] Confirm the order's `whatsapp_status` is initially `created`.
- [ ] Confirm the app opens a prefilled `wa.me` URL and records `whatsapp_opened_at`.
- [ ] Confirm the UI states that opening WhatsApp does not mean the message was sent or accepted.
- [ ] Confirm another customer's order cannot be opened through the mark-opened RPC.

## Restaurant flow
- [ ] Confirm the restaurant portal identifies WhatsApp orders.
- [ ] Accept an order and verify the existing status becomes `confirmed` and WhatsApp status becomes `confirmed`.
- [ ] Reject an awaiting WhatsApp order and verify it becomes `cancelled` / `rejected`.
- [ ] Mark an awaiting WhatsApp order unavailable and verify it becomes `cancelled` / `unavailable`.
- [ ] Confirm a restaurant user cannot respond to another restaurant's order.

## Operations and dispatch
- [ ] Confirm company staff can see the WhatsApp orders tab and event timeline timestamps.
- [ ] Confirm customers and linked restaurant users can read only related WhatsApp order events.
- [ ] Confirm a delivery WhatsApp order enters the existing dispatch path only when ready.
- [ ] Confirm a pickup WhatsApp order never creates a driver assignment.
- [ ] Confirm opening WhatsApp alone never changes the common order status to confirmed.

## Integration
- [ ] Apply migrations 13–18 in order on a test Supabase project.
- [ ] Run customer, restaurant, admin, and dispatch integration tests.
- [ ] Test deep links on iOS, Android, and desktop.
- [ ] Verify restaurant phone numbers are stored with country code.
