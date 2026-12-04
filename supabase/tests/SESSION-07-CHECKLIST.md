# Session 07 — Verification checklist

Run after applying migrations 001–007 to a non-production Supabase project.

## Customer checkout
- [ ] Submit an order with a restaurant note only; confirm it is saved to `restaurant_notes`.
- [ ] Submit an order with a driver note only; confirm it is saved to `driver_notes`.
- [ ] Submit both notes; confirm both remain separate and the legacy `customer_notes` mirrors the restaurant note.
- [ ] Confirm order amounts and currency remain whole SYP.

## Restaurant access and workflow
- [ ] A linked member can read orders for their restaurant.
- [ ] An unrelated restaurant member cannot read those orders.
- [ ] A linked member can move `placed` → `confirmed`.
- [ ] A linked member can move `confirmed` → `preparing`.
- [ ] A linked member can move `preparing` → `ready`.
- [ ] Skipping a state, moving backwards, or requesting `picked_up`/`delivered` is rejected.
- [ ] A user without membership cannot update the order.
- [ ] Status history records each state transition.

## Manual UI checks
- [ ] Customer checkout displays two distinct note fields.
- [ ] Restaurant inbox displays order items, notes, and SYP totals.
- [ ] The action button shown matches the current order status.
- [ ] Refreshing the inbox shows the latest state.
