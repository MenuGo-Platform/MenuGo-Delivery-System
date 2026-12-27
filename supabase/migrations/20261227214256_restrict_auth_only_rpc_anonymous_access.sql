-- These RPCs require an authenticated user and are not referenced by RLS policies.
-- Keep service_role access for trusted server-side workflows.
revoke execute on function public.create_customer_order(uuid, uuid, jsonb, text, text) from public, anon;
grant execute on function public.create_customer_order(uuid, uuid, jsonb, text, text) to authenticated, service_role;

revoke execute on function public.create_customer_order_with_notes(uuid, uuid, jsonb, text, text, text) from public, anon;
grant execute on function public.create_customer_order_with_notes(uuid, uuid, jsonb, text, text, text) to authenticated, service_role;

revoke execute on function public.get_order_contact_details(uuid) from public, anon;
grant execute on function public.get_order_contact_details(uuid) to authenticated, service_role;

revoke execute on function public.restaurant_update_order_status(uuid, text) from public, anon;
grant execute on function public.restaurant_update_order_status(uuid, text) to authenticated, service_role;

revoke execute on function public.review_restaurant_application(uuid, text, text) from public, anon;
grant execute on function public.review_restaurant_application(uuid, text, text) to authenticated, service_role;

revoke execute on function public.save_customer_address(text, text, text, text, text, text, text, text, double precision, double precision, boolean) from public, anon;
grant execute on function public.save_customer_address(text, text, text, text, text, text, text, text, double precision, double precision, boolean) to authenticated, service_role;

revoke execute on function public.submit_restaurant_application(text, text, text, text, text, text, double precision, double precision) from public, anon;
grant execute on function public.submit_restaurant_application(text, text, text, text, text, text, double precision, double precision) to authenticated, service_role;
