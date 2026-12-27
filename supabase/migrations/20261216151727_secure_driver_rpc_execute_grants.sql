revoke all on function public.driver_respond_to_assignment(uuid, boolean) from public, anon;
grant execute on function public.driver_respond_to_assignment(uuid, boolean) to authenticated;

revoke all on function public.driver_set_availability(boolean) from public, anon;
grant execute on function public.driver_set_availability(boolean) to authenticated;

revoke all on function public.driver_update_delivery_status(uuid, text) from public, anon;
grant execute on function public.driver_update_delivery_status(uuid, text) to authenticated;
