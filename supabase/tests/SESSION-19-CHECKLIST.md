# Session 19 — Phone-order test checklist

## Migration and access
- [ ] Apply `20261202001900_phone_restaurant_orders.sql` after migrations 1–18.
- [ ] Confirm `orders.order_channel` accepts `platform`, `whatsapp`, and `phone`.
- [ ] Confirm customers can read only their own phone-order details/events.
- [ ] Confirm an unrelated customer cannot read or approve another customer's phone order.
- [ ] Confirm only the assigned accepted driver can submit a restaurant quote or mark purchase.
- [ ] Confirm company staff and linked restaurant members can read the relevant audit details.

## Customer calls restaurant
- [ ] Create a phone order with `customer_called`, a non-empty request and an agreed amount.
- [ ] Verify own saved delivery address and current route quote are required.
- [ ] Verify route quote is consumed once and cannot be reused.
- [ ] Verify order item snapshot, restaurant amount, delivery fee, service fee and total are correct in SYP.
- [ ] Verify the order enters the normal dispatch queue and can be delivered.

## Driver calls restaurant
- [ ] Create a phone order with `driver_calls` and expected amount zero.
- [ ] Verify creation fails if restaurant phone is absent or invalid.
- [ ] Verify ready order enters dispatch and a driver can accept the offer.
- [ ] Verify only the accepted driver can submit a restaurant-confirmed amount.
- [ ] Verify a different amount creates `awaiting_customer_approval`.
- [ ] Verify driver can record restaurant unavailability; order and assignment are cancelled and customer is notified.
- [ ] Verify driver cannot mark the order picked up before approval and purchase.
- [ ] Verify customer sees the quoted amount and can approve or reject.
- [ ] Verify rejection cancels the order and active assignment.
- [ ] Verify approval notifies the driver and enables purchase confirmation.
- [ ] Verify purchase confirmation enables the existing pickup/delivery flow.
- [ ] Verify an amount equal to the expected amount is automatically approved.

## Interfaces
- [ ] Customer can register a phone order from the selected registered restaurant.
- [ ] Customer tracking displays request details, quote, and approval controls.
- [ ] Driver app displays request details, restaurant call action, quote entry and purchase action.
- [ ] Admin phone-orders view displays contact mode, request, prices, approval and delivery status.
- [ ] Existing electronic and WhatsApp ordering flows continue to work.

## Limits
- [ ] Test route quote service and expiry with the deployed API.
- [ ] Test calls on actual iOS/Android devices.
- [ ] Verify purchase confirmation is treated as a driver assertion, not a verified receipt.
