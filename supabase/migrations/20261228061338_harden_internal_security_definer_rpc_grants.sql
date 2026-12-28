-- Restrict internal SECURITY DEFINER helpers to authenticated application sessions.
-- Public website RPCs (restaurant discovery, QR resolution, and analytics) remain public.

REVOKE EXECUTE ON FUNCTION public.can_manage_restaurant(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_restaurant(uuid) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.can_manage_restaurant_settings(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_restaurant_settings(uuid) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.has_role(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(text) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.is_company_staff() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_company_staff() TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.is_non_customer_service_profile(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_non_customer_service_profile(uuid) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.is_order_assigned_driver(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_order_assigned_driver(uuid) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.is_order_customer(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_order_customer(uuid) TO authenticated, service_role;

-- This event-trigger helper exists in production but is absent from clean installs.
DO $$
BEGIN
  IF to_regprocedure('public.rls_auto_enable()') IS NOT NULL THEN
    EXECUTE 'REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated, service_role';
  END IF;
END
$$;
