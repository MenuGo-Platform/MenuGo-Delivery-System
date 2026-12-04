# Session 03 verification checklist (run against local Supabase before production)

- [ ] Apply migrations 001, 002, then 003 with `supabase db reset`.
- [ ] Create a test account using phone OTP; verify `profiles`, `customers`, and the `customer` role are created.
- [ ] Confirm a newly registered account cannot add `owner`, `admin`, `operations`, `accountant`, `restaurant`, or `driver` roles itself.
- [ ] Confirm a user can update `full_name` and `avatar_url`, but cannot update `phone` or `is_active` directly in `profiles`.
- [ ] Confirm non-SYP values are rejected by `orders` and `financial_transactions`.
- [ ] Create a test order with an accepted driver assignment and set order status to `assigned`; customer and assigned driver can call `get_order_contact_details(order_id)`.
- [ ] Confirm an unrelated customer and an unassigned driver receive permission denied from the contact RPC.
- [ ] Confirm the contact RPC stops returning phone numbers after the order leaves `assigned`, `picked_up`, or `on_the_way`.
- [ ] Confirm no service-role key is present in any `VITE_` or `EXPO_PUBLIC_` variable.
