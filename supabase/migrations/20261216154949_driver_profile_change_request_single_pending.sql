create unique index if not exists driver_profile_change_requests_one_pending_per_user_idx on public.driver_profile_change_requests(user_id) where status = 'pending';
