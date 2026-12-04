# Session 23 — Order Notes and Handover Details Checklist

## Customer entry
- [ ] Standard delivery order: enter general, restaurant, and driver notes separately.
- [ ] Self-pickup order: general and restaurant notes are saved; no driver note is required.
- [ ] WhatsApp order: all three notes are saved and included in the prepared WhatsApp message in separate labeled lines.
- [ ] Phone order: general, restaurant, and driver notes are stored independently.
- [ ] Direct delivery: general and driver notes are stored independently.
- [ ] General note over 1500 characters is rejected by the database wrapper.

## Persistence and history
- [ ] Each supplied note is stored in its own order column.
- [ ] Each non-empty note creates one `order_note_history` row with the correct note type.
- [ ] Empty notes do not create history rows.
- [ ] Failed order creation rolls back its note-history inserts.
- [ ] Historical `customer_notes`, `restaurant_notes`, and `driver_notes` values are not overwritten.
- [ ] Historical direct-delivery `customer_notes` is copied into `general_order_notes` only when the new field is empty.

## Display
- [ ] Customer tracking displays general, restaurant, driver, and saved-address notes separately.
- [ ] Customer tracking displays the note history in chronological order.
- [ ] Restaurant portal displays general and restaurant-preparation notes.
- [ ] Driver offer and active-task views display general and driver notes.
- [ ] Admin operations views display general notes for ready, WhatsApp, phone, and direct-delivery orders.

## RLS and append-only history
- [ ] Customer can read note history only for their own orders.
- [ ] Restaurant account can read note history only for orders of its linked restaurant.
- [ ] Assigned driver can read note history only for their related offer/assignment.
- [ ] Company staff can read note history according to `is_company_staff()`.
- [ ] Authenticated users cannot insert, update, or delete `order_note_history` directly.
- [ ] Unrelated customers, restaurants, and drivers cannot read note history.

## Regression
- [ ] Existing order creation RPCs remain present for compatibility.
- [ ] Existing restaurant and driver notes retain their original meaning.
- [ ] Pricing, currency, checkout quote validation, fulfillment type, dispatch, and WhatsApp acceptance behavior remain unchanged.
- [ ] Apply all migrations in order on a disposable Supabase project.
- [ ] Run `supabase test db`, workspace TypeScript checks, and production builds.
