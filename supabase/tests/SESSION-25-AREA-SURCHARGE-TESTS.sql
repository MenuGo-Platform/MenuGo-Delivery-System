-- Session 25: read-only diagnostics. Run after migrations 001..026 on a test database.
-- Confirms active pricing rules expose a non-negative, whole-SYP area surcharge.
select id, name, zone_id, area_fee_minor
from public.pricing_rules
order by name;

-- Historical order surcharge must be non-negative and included exactly once in delivery_fee_minor.
-- Orders created before migration 026 retain area_fee_minor = 0.
select id, order_number, order_channel, fulfillment_type,
       delivery_fee_minor, area_fee_minor, service_fee_minor, total_minor,
       (delivery_fee_minor - area_fee_minor) as road_delivery_fee_syp
from public.orders
where area_fee_minor > 0
order by created_at desc
limit 100;

-- Delivered revenue totals by source; the area surcharge is reported separately,
-- while company_revenue_syp includes it only once through delivery_fee_minor.
select *
from public.admin_get_revenue_summary(null, null)
order by order_channel, fulfillment_type;
