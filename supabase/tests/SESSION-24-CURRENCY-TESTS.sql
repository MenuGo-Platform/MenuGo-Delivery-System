-- Session 24 catalog assertions. Run after migration 20261203002400.
-- This is intentionally read-only and can be run on a disposable test database.
do $$
declare
  v_missing text;
begin
  select string_agg(format('%I.%I (expected BIGINT)', expected.table_name, expected.column_name), ', ')
    into v_missing
  from (values
    ('restaurants','minimum_order_minor'),
    ('products','price_minor'),
    ('product_option_values','price_delta_minor'),
    ('pricing_rules','base_fee_minor'),
    ('pricing_rules','per_km_fee_minor'),
    ('pricing_rules','minimum_fee_minor'),
    ('pricing_rules','service_fee_minor'),
    ('orders','subtotal_minor'),
    ('orders','discount_minor'),
    ('orders','delivery_fee_minor'),
    ('orders','service_fee_minor'),
    ('orders','total_minor'),
    ('orders','restaurant_commission_minor'),
    ('orders','driver_payout_minor'),
    ('order_items','unit_price_minor'),
    ('order_items','line_total_minor'),
    ('financial_transactions','amount_minor'),
    ('driver_settlements','amount_minor'),
    ('restaurant_settlements','gross_sales_minor'),
    ('restaurant_settlements','commission_minor'),
    ('restaurant_settlements','adjustments_minor'),
    ('restaurant_settlements','net_payable_minor'),
    ('delivery_route_quotes','delivery_fee_syp'),
    ('delivery_route_quotes','service_fee_syp'),
    ('direct_delivery_route_quotes','delivery_fee_syp'),
    ('direct_delivery_route_quotes','service_fee_syp'),
    ('direct_delivery_details','purchase_amount_syp'),
    ('phone_order_details','expected_restaurant_amount_syp'),
    ('phone_order_details','quoted_restaurant_amount_syp'),
    ('phone_order_details','customer_approved_amount_syp')
  ) as expected(table_name, column_name)
  left join information_schema.columns actual
    on actual.table_schema = 'public'
   and actual.table_name = expected.table_name
   and actual.column_name = expected.column_name
   and actual.data_type = 'bigint'
  where actual.column_name is null;

  if v_missing is not null then
    raise exception 'Session 24 currency schema check failed: %', v_missing;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.orders'::regclass
      and conname = 'orders_currency_syp_only'
      and contype = 'c'
  ) then
    raise exception 'Missing SYP-only check on public.orders.currency_code';
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.financial_transactions'::regclass
      and conname = 'financial_transactions_currency_syp_only'
      and contype = 'c'
  ) then
    raise exception 'Missing SYP-only check on public.financial_transactions.currency_code';
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and ((table_name = 'orders' and column_name = 'currency_code')
        or (table_name = 'financial_transactions' and column_name = 'currency_code'))
      and (is_nullable <> 'NO' or column_default is null or column_default not like '%SYP%')
  ) then
    raise exception 'Currency columns must be NOT NULL and default to SYP';
  end if;

  if exists (select 1 from public.orders where currency_code <> 'SYP') then
    raise exception 'Non-SYP order currency found';
  end if;

  if exists (select 1 from public.financial_transactions where currency_code <> 'SYP') then
    raise exception 'Non-SYP financial transaction currency found';
  end if;

  if exists (
    select 1
    from (values
      ('restaurants','restaurants_minimum_order_syp_safe'),
      ('products','products_price_syp_safe'),
      ('product_option_values','product_option_values_price_delta_syp_safe'),
      ('pricing_rules','pricing_rules_base_fee_syp_safe'),
      ('pricing_rules','pricing_rules_per_km_fee_syp_safe'),
      ('pricing_rules','pricing_rules_minimum_fee_syp_safe'),
      ('pricing_rules','pricing_rules_service_fee_syp_safe'),
      ('orders','orders_subtotal_syp_safe'),
      ('orders','orders_discount_syp_safe'),
      ('orders','orders_delivery_fee_syp_safe'),
      ('orders','orders_service_fee_syp_safe'),
      ('orders','orders_total_syp_safe'),
      ('orders','orders_restaurant_commission_syp_safe'),
      ('orders','orders_driver_payout_syp_safe'),
      ('order_items','order_items_unit_price_syp_safe'),
      ('order_items','order_items_line_total_syp_safe'),
      ('financial_transactions','financial_transactions_amount_syp_safe'),
      ('driver_settlements','driver_settlements_amount_syp_safe'),
      ('restaurant_settlements','restaurant_settlements_gross_sales_syp_safe'),
      ('restaurant_settlements','restaurant_settlements_commission_syp_safe'),
      ('restaurant_settlements','restaurant_settlements_adjustments_syp_safe'),
      ('restaurant_settlements','restaurant_settlements_net_payable_syp_safe'),
      ('delivery_route_quotes','delivery_route_quotes_delivery_fee_syp_safe'),
      ('delivery_route_quotes','delivery_route_quotes_service_fee_syp_safe'),
      ('direct_delivery_route_quotes','direct_delivery_route_quotes_delivery_fee_syp_safe'),
      ('direct_delivery_route_quotes','direct_delivery_route_quotes_service_fee_syp_safe'),
      ('direct_delivery_details','direct_delivery_purchase_amount_syp_safe'),
      ('phone_order_details','phone_order_expected_amount_syp_safe'),
      ('phone_order_details','phone_order_quoted_amount_syp_safe'),
      ('phone_order_details','phone_order_approved_amount_syp_safe')
    ) as expected(table_name, constraint_name)
    left join pg_constraint c
      on c.conrelid = format('public.%I', expected.table_name)::regclass
     and c.conname = expected.constraint_name
     and c.contype = 'c'
    where c.oid is null
  ) then
    raise exception 'One or more whole-SYP safe-range constraints are missing';
  end if;
end;
$$;
