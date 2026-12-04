-- Session 24: the platform has exactly one currency (SYP), stored as whole pounds.
-- Legacy *_minor names are retained for compatibility; they do not represent
-- fractional minor units. BIGINT guarantees integral storage, and the bounds
-- below additionally guarantee exact representation in JavaScript/JSON clients.

-- Keep the currency fixed at the database boundary, including future inserts.
alter table public.orders alter column currency_code set default 'SYP';
alter table public.orders alter column currency_code set not null;
alter table public.orders drop constraint if exists orders_currency_syp_only;
alter table public.orders
  add constraint orders_currency_syp_only check (currency_code = 'SYP');

alter table public.financial_transactions alter column currency_code set default 'SYP';
alter table public.financial_transactions alter column currency_code set not null;
alter table public.financial_transactions drop constraint if exists financial_transactions_currency_syp_only;
alter table public.financial_transactions
  add constraint financial_transactions_currency_syp_only check (currency_code = 'SYP');

-- Amounts sent to/from JavaScript must stay within Number.MAX_SAFE_INTEGER.
-- Signed bounds are intentional for settlement adjustments and net balances.
alter table public.restaurants
  add constraint restaurants_minimum_order_syp_safe check (minimum_order_minor between -9007199254740991 and 9007199254740991);

alter table public.products
  add constraint products_price_syp_safe check (price_minor between -9007199254740991 and 9007199254740991);

alter table public.product_option_values
  add constraint product_option_values_price_delta_syp_safe check (price_delta_minor between -9007199254740991 and 9007199254740991);

alter table public.pricing_rules
  add constraint pricing_rules_base_fee_syp_safe check (base_fee_minor between -9007199254740991 and 9007199254740991),
  add constraint pricing_rules_per_km_fee_syp_safe check (per_km_fee_minor between -9007199254740991 and 9007199254740991),
  add constraint pricing_rules_service_fee_syp_safe check (service_fee_minor between -9007199254740991 and 9007199254740991),
  add constraint pricing_rules_minimum_fee_syp_safe check (minimum_fee_minor between -9007199254740991 and 9007199254740991);

alter table public.orders
  add constraint orders_subtotal_syp_safe check (subtotal_minor between -9007199254740991 and 9007199254740991),
  add constraint orders_discount_syp_safe check (discount_minor between -9007199254740991 and 9007199254740991),
  add constraint orders_delivery_fee_syp_safe check (delivery_fee_minor between -9007199254740991 and 9007199254740991),
  add constraint orders_service_fee_syp_safe check (service_fee_minor between -9007199254740991 and 9007199254740991),
  add constraint orders_total_syp_safe check (total_minor between -9007199254740991 and 9007199254740991),
  add constraint orders_restaurant_commission_syp_safe check (restaurant_commission_minor between -9007199254740991 and 9007199254740991),
  add constraint orders_driver_payout_syp_safe check (driver_payout_minor between -9007199254740991 and 9007199254740991);

alter table public.order_items
  add constraint order_items_unit_price_syp_safe check (unit_price_minor between -9007199254740991 and 9007199254740991),
  add constraint order_items_line_total_syp_safe check (line_total_minor between -9007199254740991 and 9007199254740991);

alter table public.financial_transactions
  add constraint financial_transactions_amount_syp_safe check (amount_minor between -9007199254740991 and 9007199254740991);

alter table public.driver_settlements
  add constraint driver_settlements_amount_syp_safe check (amount_minor between -9007199254740991 and 9007199254740991);

alter table public.restaurant_settlements
  add constraint restaurant_settlements_gross_sales_syp_safe check (gross_sales_minor between -9007199254740991 and 9007199254740991),
  add constraint restaurant_settlements_commission_syp_safe check (commission_minor between -9007199254740991 and 9007199254740991),
  add constraint restaurant_settlements_adjustments_syp_safe check (adjustments_minor between -9007199254740991 and 9007199254740991),
  add constraint restaurant_settlements_net_payable_syp_safe check (net_payable_minor between -9007199254740991 and 9007199254740991);

alter table public.delivery_route_quotes
  add constraint delivery_route_quotes_delivery_fee_syp_safe check (delivery_fee_syp between -9007199254740991 and 9007199254740991),
  add constraint delivery_route_quotes_service_fee_syp_safe check (service_fee_syp between -9007199254740991 and 9007199254740991);

alter table public.direct_delivery_route_quotes
  add constraint direct_delivery_route_quotes_delivery_fee_syp_safe check (delivery_fee_syp between -9007199254740991 and 9007199254740991),
  add constraint direct_delivery_route_quotes_service_fee_syp_safe check (service_fee_syp between -9007199254740991 and 9007199254740991);

alter table public.direct_delivery_details
  add constraint direct_delivery_purchase_amount_syp_safe
    check (purchase_amount_syp is null or purchase_amount_syp between -9007199254740991 and 9007199254740991);

alter table public.phone_order_details
  add constraint phone_order_expected_amount_syp_safe
    check (expected_restaurant_amount_syp between -9007199254740991 and 9007199254740991),
  add constraint phone_order_quoted_amount_syp_safe
    check (quoted_restaurant_amount_syp is null or quoted_restaurant_amount_syp between -9007199254740991 and 9007199254740991),
  add constraint phone_order_approved_amount_syp_safe
    check (customer_approved_amount_syp is null or customer_approved_amount_syp between -9007199254740991 and 9007199254740991);

-- Document that all persisted monetary columns are whole SYP, even where an
-- earlier migration kept the old *_minor identifier for API compatibility.
comment on column public.restaurants.minimum_order_minor is 'Whole Syrian pounds (SYP). Legacy *_minor name only; no fractional units.';
comment on column public.products.price_minor is 'Whole Syrian pounds (SYP). Legacy *_minor name only; no fractional units.';
comment on column public.product_option_values.price_delta_minor is 'Whole Syrian pounds (SYP). Legacy *_minor name only; no fractional units.';
comment on column public.pricing_rules.base_fee_minor is 'Whole Syrian pounds (SYP). Legacy *_minor name only; no fractional units.';
comment on column public.pricing_rules.per_km_fee_minor is 'Whole Syrian pounds (SYP). Legacy *_minor name only; no fractional units.';
comment on column public.pricing_rules.minimum_fee_minor is 'Whole Syrian pounds (SYP). Legacy *_minor name only; no fractional units.';
comment on column public.pricing_rules.service_fee_minor is 'Whole Syrian pounds (SYP). Legacy *_minor name only; no fractional units.';
comment on column public.orders.subtotal_minor is 'Whole Syrian pounds (SYP). Legacy *_minor name only; no fractional units.';
comment on column public.orders.discount_minor is 'Whole Syrian pounds (SYP). Legacy *_minor name only; no fractional units.';
comment on column public.orders.delivery_fee_minor is 'Whole Syrian pounds (SYP). Legacy *_minor name only; no fractional units.';
comment on column public.orders.service_fee_minor is 'Whole Syrian pounds (SYP). Legacy *_minor name only; no fractional units.';
comment on column public.orders.total_minor is 'Whole Syrian pounds (SYP). Legacy *_minor name only; no fractional units.';
comment on column public.orders.restaurant_commission_minor is 'Whole Syrian pounds (SYP). Legacy *_minor name only; no fractional units.';
comment on column public.orders.driver_payout_minor is 'Whole Syrian pounds (SYP). Legacy *_minor name only; no fractional units.';
comment on column public.order_items.unit_price_minor is 'Whole Syrian pounds (SYP). Legacy *_minor name only; no fractional units.';
comment on column public.order_items.line_total_minor is 'Whole Syrian pounds (SYP). Legacy *_minor name only; no fractional units.';
comment on column public.financial_transactions.amount_minor is 'Whole Syrian pounds (SYP). Legacy *_minor name only; no fractional units.';
comment on column public.driver_settlements.amount_minor is 'Whole Syrian pounds (SYP). Legacy *_minor name only; no fractional units.';
comment on column public.restaurant_settlements.gross_sales_minor is 'Whole Syrian pounds (SYP). Legacy *_minor name only; no fractional units.';
comment on column public.restaurant_settlements.commission_minor is 'Whole Syrian pounds (SYP). Legacy *_minor name only; no fractional units.';
comment on column public.restaurant_settlements.adjustments_minor is 'Whole Syrian pounds (SYP). Legacy *_minor name only; no fractional units.';
comment on column public.restaurant_settlements.net_payable_minor is 'Whole Syrian pounds (SYP). Legacy *_minor name only; no fractional units.';
