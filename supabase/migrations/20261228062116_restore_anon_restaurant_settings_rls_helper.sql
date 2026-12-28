-- Restaurant settings helper is also referenced by PUBLIC-scoped RLS policies.
-- It remains safe for anon because its ownership checks require auth.uid().
GRANT EXECUTE ON FUNCTION public.can_manage_restaurant_settings(uuid) TO anon;
