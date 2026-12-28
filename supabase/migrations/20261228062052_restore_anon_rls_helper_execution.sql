-- Restore the public helper grants required by existing PUBLIC RLS policies.
-- The functions return false for anonymous callers because auth.uid() is NULL.
GRANT EXECUTE ON FUNCTION public.can_manage_restaurant(uuid) TO anon;
GRANT EXECUTE ON FUNCTION public.has_role(text) TO anon;
GRANT EXECUTE ON FUNCTION public.is_company_staff() TO anon;
GRANT EXECUTE ON FUNCTION public.is_order_assigned_driver(uuid) TO anon;
GRANT EXECUTE ON FUNCTION public.is_order_customer(uuid) TO anon;
