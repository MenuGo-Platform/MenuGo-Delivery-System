# Session 39 — advertising campaigns and Web Push acceptance checklist

## Authorization
- [ ] owner can create, edit drafts, schedule, publish, pause and resume campaigns.
- [ ] admin can create, edit drafts, schedule, publish, pause and resume campaigns.
- [ ] operations, accountant, support, restaurant, driver and customer cannot execute campaign-management RPCs.
- [ ] users cannot insert/update/delete campaign, recipient, delivery or attempt records directly.

## Campaign authoring
- [ ] blank/too-short title and body are rejected.
- [ ] non-HTTPS image URLs are rejected.
- [ ] action URLs accept HTTPS or a single-slash internal path only.
- [ ] invalid audience or action label without URL is rejected.
- [ ] campaign cannot be edited after recipient distribution starts.
- [ ] a draft is not distributed until manager publishes it.
- [ ] scheduled campaign does not distribute before scheduled_at.

## Audience and in-app delivery
- [ ] all_customers targets active profiles with a customer record.
- [ ] customers_with_orders targets only customers with an order.
- [ ] customers_without_orders targets only customers without orders.
- [ ] no customer created after campaign.started_at is added during subsequent batches.
- [ ] the same customer is never inserted twice for one campaign.
- [ ] previous-order audience membership is evaluated using orders created at or before campaign start time.
- [ ] one in-app notification is created per recipient.
- [ ] the manager can enable a public website banner only for the all_customers audience.
- [ ] the public campaign RPC exposes active display fields only, without recipient data or private audience metrics.
- [ ] anonymous site visitors can dismiss the banner; targeted customer segments never appear publicly.
- [ ] marketing notification fan-out does not enqueue SMS, email or WhatsApp.
- [ ] opening/read and clicking are attributed only to the authenticated recipient.

## Push consent and frequency
- [ ] Push subscription registration requires an authenticated customer, valid key material, and a trusted HTTPS provider endpoint (FCM, Mozilla, Apple, or Windows Push).
- [ ] untrusted/custom endpoints are rejected before the Worker makes an outbound request.
- [ ] a Push endpoint cannot be reassigned from another user.
- [ ] enabling Push requires an active browser or Expo device.
- [ ] campaigns queue Push only for opted-in users with active subscriptions.
- [ ] no more than three advertising Push deliveries are created per customer per rolling 24 hours.
- [ ] disabling preference or removing subscription prevents future Push claims.
- [ ] absent VAPID configuration results in a skipped Push record, not an endless retry.
- [ ] 404/410 endpoints are deactivated.

## Worker and tracking
- [ ] only service_role can expand campaigns and claim/complete advertising Push deliveries.
- [ ] batch claiming uses row locks and skips already-locked jobs.
- [ ] each Push delivery has bounded retries (maximum five) and an append-only attempt record.
- [ ] pause stops new audience expansion and future Push claims; pending Push jobs remain queued and resume continues without duplicate recipients.
- [ ] permanently cancelled campaigns skip only jobs that are still pending.
- [ ] the dashboard counts recipients, opened, clicked, Push accepted, pending, failed and skipped.
- [ ] Push accepted is not described as device display or user read.

## Device/browser tests (when a test environment is available)
- [ ] Android Chrome: grant permission, subscribe, receive a campaign Push, open its action URL.
- [ ] installed PWA: receive a Push while app window is closed.
- [ ] iOS/iPadOS: test only on a supported installed web app and OS version.
- [ ] deny permission and verify that in-app campaign still appears without Push.
- [ ] unsubscribe and verify that subsequent campaigns do not send Push.
- [ ] verify campaign image/action URL rendering and mobile layout.
