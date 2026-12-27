create table if not exists public.driver_whatsapp_otp_sessions (
  id uuid primary key default gen_random_uuid(),
  phone text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  purpose text not null check (purpose in ('driver_registration','password_recovery')),
  provider_request_id text not null,
  status text not null default 'pending' check (status in ('pending','verified','consumed','expired')),
  attempts integer not null default 0 check (attempts between 0 and 10),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  verified_at timestamptz,
  consumed_at timestamptz
);
create index if not exists driver_whatsapp_otp_sessions_phone_purpose_idx
  on public.driver_whatsapp_otp_sessions(phone, purpose, created_at desc);
create index if not exists driver_whatsapp_otp_sessions_expiry_idx
  on public.driver_whatsapp_otp_sessions(expires_at)
  where status in ('pending','verified');
alter table public.driver_whatsapp_otp_sessions enable row level security;
revoke all on table public.driver_whatsapp_otp_sessions from anon, authenticated;
grant all on table public.driver_whatsapp_otp_sessions to service_role;
create unique index if not exists driver_applications_phone_unique
  on public.driver_applications(phone);
drop policy if exists driver_applications_submit_self on public.driver_applications;
create or replace function public.lookup_auth_user_id_by_phone(p_phone text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_id uuid;
begin
  if current_setting('request.jwt.claim.role', true) <> 'service_role' then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select u.id into v_id
  from auth.users u
  where regexp_replace(coalesce(u.phone,''), '^\+', '') = regexp_replace(p_phone, '^\+', '')
    and u.deleted_at is null
  limit 1;
  return v_id;
end;
$$;
revoke all on function public.lookup_auth_user_id_by_phone(text) from public, anon, authenticated;
grant execute on function public.lookup_auth_user_id_by_phone(text) to service_role;
