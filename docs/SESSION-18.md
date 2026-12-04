# Session 18 — WhatsApp-linked restaurant orders

## Starting point
Built directly on `Delivery-Management-System-Session-17.zip`. All previous sessions and files are retained.

## Scope delivered
- Added a WhatsApp order path alongside the existing in-platform checkout.
- Customers can choose a registered restaurant, products and options, cart quantities, delivery or self-pickup, saved delivery address, and restaurant/driver notes.
- The server creates the order in the existing `orders` and `order_items` model using the trusted Session 17 fulfillment RPC, then marks its channel as `whatsapp`.
- The customer app opens a prefilled WhatsApp chat to the restaurant's configured phone number.
- The message includes the order number, item names, options, quantities, prices, fulfillment choice, delivery address when applicable, restaurant notes, and total.
- The customer must press Send in WhatsApp. The platform explicitly does not treat opening WhatsApp as proof of message delivery or restaurant acceptance.
- A WhatsApp order has its own lifecycle: created, awaiting restaurant confirmation, confirmed, rejected, or unavailable. The WhatsApp lifecycle is stored separately from the common order status.
- The customer tracking page displays the WhatsApp state and disclaimer.
- The restaurant portal identifies WhatsApp orders, accepts them through the existing restaurant workflow, and can reject them or mark the restaurant unavailable.
- The admin/operations dashboard has a WhatsApp orders tab with created/opened/response timestamps and current status.
- WhatsApp order events are stored for audit and access is restricted to the customer, the linked restaurant, and company staff.

## Fulfillment and dispatch
- WhatsApp delivery orders retain the normal delivery address, pricing, and dispatch path.
- WhatsApp self-pickup orders use the Session 17 pickup flow and do not create driver assignments.
- Driver dispatch remains governed by the existing ready-order dispatch workflow; opening WhatsApp does not create a driver task.

## Security and correctness
- The creation RPC requires an authenticated customer and an active restaurant with a usable phone number.
- The restaurant response RPC checks that the signed-in user can manage the restaurant and that the order is still awaiting a response.
- The customer can only mark their own WhatsApp order as opened.
- The `whatsapp_status` is separate from `orders.status`; existing order status history and restaurant workflow remain intact.
- No WhatsApp Business API, webhook, automatic inbound response parsing, or message-delivery receipt is claimed or configured.

## Validation and limitations
- TypeScript/TSX syntax was checked for the customer, restaurant, and admin apps.
- Migration was statically reviewed against the Session 17 schema and existing RPC names.
- Full workspace build/typecheck and live Supabase integration tests were not run because project dependencies and a connected Supabase project are unavailable.
- WhatsApp deep-link behavior must be tested on actual mobile devices and desktop browsers.
- Restaurant phone numbers must be stored in international format for reliable `wa.me` routing.
