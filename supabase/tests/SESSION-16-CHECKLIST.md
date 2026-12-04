# Session 16 integration checklist

- [ ] Apply migrations through `20261202001600_order_notifications.sql` to a test Supabase project.
- [ ] Confirm `notifications` is in `supabase_realtime` publication.
- [ ] Create an order and verify exactly one `order_placed` in-app notification for its customer and each restaurant user.
- [ ] Transition through confirmed, preparing, ready, assigned, picked_up, on_the_way, delivered and verify one notification per supported transition.
- [ ] Repeat an update/replay and confirm the unique event key prevents duplicates.
- [ ] Accept an assignment and verify customer and assigned driver receive their respective notifications.
- [ ] Cancel/fail an order and verify owner/admin/operations notifications.
- [ ] Verify a customer cannot read another user's notifications and cannot update another user's notification.
- [ ] Verify notification payloads contain no phone, address snapshot, or driver location.
- [ ] Verify customer-web unread count, realtime refresh, and mark-as-read.
- [ ] Verify operations alert list and mark-as-read in the admin portal.
- [ ] Add/verify restaurant-web and driver-app notification panels before treating those surfaces as complete.
- [ ] Configure and test a push provider/device-token workflow before enabling push.
- [ ] Configure and test an SMS provider and consent/rate-limit policy before enabling SMS.
- [ ] Add persisted driver-arrival/departure events before promising notifications for those milestones.
