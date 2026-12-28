-- Preserve anon execution for helpers referenced by PUBLIC RLS policies.
-- These helpers are safe for anon because they bind authorization to auth.uid(),
-- which is NULL for anonymous requests. Restrict only the internal profile helper
-- and the event-trigger function.

REVOKE EXECUTE ON FUNCTION public.can_manage_restaurant(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_manage_restaurant(uuid) TO anon, authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.can_manage_restaurant_settings(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_manage_restaurant_settings(uuid) TO anon, authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.has_role(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_role(text) TO anon, authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.is_company_staff() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_company_staff() TO anon, authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.is_non_customer_service_profile(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_non_customer_service_profile(uuid) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.is_order_assigned_driver(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_order_assigned_driver(uuid) TO anon, authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.is_order_customer(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_order_customer(uuid) TO anon, authenticated, service_role;

-- This event-trigger helper exists in production but is absent from clean installs.
DO $$
BEGIN
  IF to_regprocedure('public.rls_auto_enable()') IS NOT NULL THEN
    EXECUTE 'REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated, service_role';
  END IF;
END
$$;
