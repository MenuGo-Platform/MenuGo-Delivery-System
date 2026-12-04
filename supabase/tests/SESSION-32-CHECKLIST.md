# Session 32 — Support, Complaints and Ratings Checklist

Run only against a disposable/staging Supabase project after applying all migrations through `20261203003300_support_complaints_and_ratings.sql` in order. Do not run destructive tests against production.

## Preparation and roles

- [ ] Confirm migration `20261203003300_support_complaints_and_ratings.sql` applied without errors.
- [ ] Confirm role `support` exists in `public.roles`.
- [ ] Assign `support` to a dedicated active staff account using an authorized owner/admin workflow.
- [ ] Confirm a support-only user sees the support desk only and does not load the operations, financial, driver or restaurant admin datasets.
- [ ] Confirm owner, admin and operations can access the support desk.
- [ ] Confirm a user with only the accountant role cannot read support tickets or rating comments through direct table queries or support RPCs.
- [ ] Confirm ordinary customers cannot call support-management RPCs.

## Customer ratings

- [ ] Use a delivered restaurant delivery order with a completed/accepted delivery assignment.
- [ ] Submit restaurant, driver and delivery-experience ratings independently; confirm each is stored once and shown in the customer order history.
- [ ] Submit only one rating type, then return later and submit another type for the same order.
- [ ] Confirm rating values outside 1–5 and empty submissions are rejected.
- [ ] Confirm duplicate rating for the same order/customer/category is rejected by the unique constraint.
- [ ] Confirm ratings cannot be submitted before the order is delivered.
- [ ] Confirm direct-delivery orders cannot receive a restaurant rating.
- [ ] Confirm pickup/self-collection orders cannot receive a delivery-experience rating.
- [ ] Confirm a driver rating is rejected unless an accepted/completed assignment identifies the driver.
- [ ] Confirm a customer cannot rate another customer's order.
- [ ] Confirm a customer can read only their own ratings; support can read the ratings needed for support handling; restaurant managers can read ratings for their own restaurant only.
- [ ] Confirm the support rating overview counts and averages match the underlying tables.

## Customer complaint lifecycle

- [ ] Submit a general support ticket without an order.
- [ ] Submit a ticket linked to the customer's own order.
- [ ] Confirm the server derives restaurant and driver links from the order and accepted/completed assignment.
- [ ] Confirm a customer cannot link a ticket to an order belonging to another customer.
- [ ] Confirm invalid category, short subject and short description are rejected.
- [ ] Confirm the ticket appears in the customer's complaint list and the support queue.
- [ ] Confirm customer sees only public events and cannot read internal notes or manager intervention events.
- [ ] Confirm customer can add a reply while the ticket is open/in progress/resolved.
- [ ] Confirm a customer reply on a resolved ticket reopens it and records a `reopened` event.
- [ ] Confirm a customer cannot reply to a closed ticket.
- [ ] Confirm the customer can view support replies and status changes but never internal notes.

## Support desk processing

- [ ] Confirm the queue displays customer name/phone, linked order, restaurant and driver where present.
- [ ] Search by customer name, customer phone, order number, restaurant and driver.
- [ ] Filter open, in-progress, resolved and closed tickets.
- [ ] Assign a ticket to an active support/operations/owner/admin user.
- [ ] Confirm assignment to inactive or non-support staff is rejected.
- [ ] Change priority to low, normal, high and urgent; confirm queue ordering.
- [ ] Start processing, resolve with a summary, and close with a management-level account.
- [ ] Confirm a support-only role cannot close a ticket or register a manager intervention.
- [ ] Send a public support reply and confirm the customer receives an in-app notification and sees the reply.
- [ ] Add an internal note and confirm it is visible to support but not the customer.
- [ ] Record a manager intervention and confirm it is restricted to owner/admin/operations and hidden from customer views.
- [ ] Confirm each important action adds a support event and audit log entry.
- [ ] Confirm support users receive new-ticket/reply notifications.

## Historical integrity and security

- [ ] Attempt UPDATE and DELETE against `support_ticket_events` as authenticated; confirm database trigger rejects them.
- [ ] Confirm authenticated clients cannot directly INSERT/UPDATE/DELETE tickets, event history or rating rows.
- [ ] Confirm only the RPCs write tickets and ratings after server-side validation.
- [ ] Confirm internal notes and manager intervention are not included in customer event queries.
- [ ] Confirm inactive customers cannot create tickets or ratings.
- [ ] Confirm deactivated support staff cannot be assigned tickets or returned by the support agent directory.
- [ ] Confirm notification RLS exposes only the current user's notifications.
- [ ] Confirm support-only role does not gain accounting, customer-management or restaurant-management privileges.
- [ ] Confirm Realtime updates ticket/event views where publication is enabled; confirm customer polling refreshes the complaint list when Realtime is unavailable.

## Release gate

- [ ] Run `pnpm install --frozen-lockfile` in the project workspace.
- [ ] Run `pnpm --filter @delivery/shared test`.
- [ ] Run the admin and customer app type checks/builds.
- [ ] Run `supabase db reset` and `supabase test db` locally or in staging.
- [ ] Review the diagnostic SQL output.
- [ ] Complete the manual customer/support role tests above before production.
