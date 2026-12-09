# MenuGo — Session 2 changelog

## Implemented
- Replaced the two direct-delivery map widgets with one shared Leaflet map for pickup and drop-off.
- Added independent pickup/drop-off selection controls, distinct green/blue markers, separate address search/current-location actions, draggable markers, and a visual connector between selected points.
- Kept the existing pickup/drop-off address, contact, quote, and order submission state and payload paths.
- Made the customer complaints area collapsed by default using an accessible disclosure control; all existing form fields, ticket history, replies, and refresh action remain inside it.
- Kept the customer top navigation sticky at the top on desktop and mobile.
- Made the admin header/navigation sticky while scrolling.
- Added a manager-context query when navigating from the admin portal to the public site, and show a return-to-dashboard link only when that context is present.

## Preserved
- Existing MapPicker component for other address-selection flows.
- Existing direct-delivery quote calculation and order creation RPC/worker calls.
- Existing support-ticket submission, history, and reply logic.
- Existing customer/admin authentication and authorization flows.
- No database migrations or live Supabase changes were made.
