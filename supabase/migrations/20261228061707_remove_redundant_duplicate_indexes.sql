-- Remove three exact duplicate indexes after confirming none backs a constraint.
-- Keep the indexes with observed use or the more specific restaurant inbox name.
DROP INDEX IF EXISTS public.notifications_user_created_idx;
DROP INDEX IF EXISTS public.orders_dashboard_delivered_at_idx;
DROP INDEX IF EXISTS public.orders_restaurant_status_idx;
