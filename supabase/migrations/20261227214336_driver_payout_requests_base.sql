-- Recreate the live driver payout request table in fresh local databases.
-- Production already has this table; IF NOT EXISTS keeps deployment non-destructive.
create table if not exists public.driver_payout_requests (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.drivers(id) on delete restrict,
  amount_syp bigint not null,
  payout_method text not null,
  payout_details text,
  driver_note text,
  status text not null default 'pending',
  review_note text,
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  paid_by uuid references public.profiles(id),
  paid_at timestamptz,
  financial_event_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint driver_payout_requests_amount_syp_check
    check (amount_syp >= 1 and amount_syp <= 9007199254740991),
  constraint driver_payout_requests_payout_method_check
    check (payout_method in ('cash_pickup', 'bank_transfer')),
  constraint driver_payout_requests_status_check
    check (status in ('pending', 'approved', 'rejected', 'paid', 'cancelled')),
  constraint driver_payout_details_length
    check (payout_details is null or (length(trim(payout_details)) >= 3 and length(trim(payout_details)) <= 500)),
  constraint driver_payout_note_length
    check (driver_note is null or length(trim(driver_note)) <= 1000),
  constraint driver_payout_review_note_length
    check (review_note is null or length(trim(review_note)) <= 1000)
);

create index if not exists driver_payout_requests_driver_created_idx
  on public.driver_payout_requests (driver_id, created_at desc);
create index if not exists driver_payout_requests_status_created_idx
  on public.driver_payout_requests (status, created_at);

alter table public.driver_payout_requests enable row level security;

drop policy if exists driver_payout_requests_driver_read on public.driver_payout_requests;
create policy driver_payout_requests_driver_read
  on public.driver_payout_requests
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.drivers d
      where d.id = driver_payout_requests.driver_id
        and d.user_id = auth.uid()
    )
  );

drop policy if exists driver_payout_requests_staff_read on public.driver_payout_requests;
create policy driver_payout_requests_staff_read
  on public.driver_payout_requests
  for select
  to authenticated
  using (
    public.has_role('owner'::text)
    or public.has_role('admin'::text)
    or public.has_role('accountant'::text)
  );

revoke all on table public.driver_payout_requests from public, anon, authenticated;
grant all on table public.driver_payout_requests to service_role;
