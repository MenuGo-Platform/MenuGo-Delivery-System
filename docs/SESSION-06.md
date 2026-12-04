# Session 06 — Customer addresses, delivery pricing and checkout

## Delivered
- Customer address form and saved-address selector in the customer web app.
- Address persistence is performed through `save_customer_address`, which validates coordinates and stores a PostGIS geography point.
- A single default address per customer is enforced by a partial unique index; pre-existing duplicate defaults are normalized by keeping the most recently updated address.
- Checkout is restricted to one restaurant per order. The cart blocks adding products from a second restaurant while it contains items.
- `create_customer_order` is an authenticated, security-definer database function. It validates address ownership, restaurant availability, delivery-zone coverage, configured pricing rule, current product availability/prices, option ownership/availability/selection limits, and minimum order amount.
- Delivery and service fees are computed server-side from the active pricing rule and straight-line PostGIS distance. This is a fee calculation baseline, not a road-route ETA; a routing provider will be integrated in the maps/dispatch phase.
- The order, item price snapshots and initial status-history record are created atomically. All amounts are whole Syrian pounds (`SYP`).
- Cash on delivery is the only accepted payment method in this stage. Online/card values are rejected until a payment provider is integrated.

## Required configuration before live checkout
1. Apply migrations 001–006 to the selected Supabase project.
2. Add active delivery zones whose boundaries cover both restaurant and destination.
3. Add an active pricing rule for each delivery zone (`base_fee_minor`, `per_km_fee_minor`, `minimum_fee_minor`, `service_fee_minor`). All values are whole SYP.
4. Ensure active restaurants have a PostGIS location and customers save latitude/longitude for delivery addresses.
5. Configure Supabase Auth SMS provider and environment variables.

## Verification and limitations
- Reviewed migration ordering and referenced table/column names against migrations 001–005.
- Checked that the customer app sends product and option IDs only; the database recalculates all prices and fees.
- Checked that checkout requires an authenticated user and owned address, and does not accept client-supplied prices or delivery fees.
- Static source checks and ZIP integrity are performed for this delivery. SQL has not been applied to a live PostgreSQL/Supabase instance and the web app has not been built against installed dependencies in this environment.
- Coordinates are entered manually in this session. Map pin selection, geocoding, route-based distance and live delivery tracking are later work.
