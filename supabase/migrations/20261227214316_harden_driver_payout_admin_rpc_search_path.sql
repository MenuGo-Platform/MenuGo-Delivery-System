-- These payout RPCs were created by recovered production migrations without
-- SET search_path in their original declarations. The live project already has
-- an empty search_path; this migration makes the same hardening reproducible locally.
alter function public.admin_list_driver_payout_requests(text) set search_path = '';
alter function public.admin_review_driver_payout_request(uuid, text, text) set search_path = '';
