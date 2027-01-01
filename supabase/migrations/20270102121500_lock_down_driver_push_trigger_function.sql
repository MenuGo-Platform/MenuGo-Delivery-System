-- Trigger-only helper: execution is through the SECURITY DEFINER trigger, not direct RPC.
revoke all on function public.enqueue_driver_background_push() from public, anon, authenticated;
