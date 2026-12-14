-- Session 5: secure recovery-secret verification and per-phone throttling.
-- Password changes are performed by the Edge Function with the service role;
-- the service-role-only RPC never exposes stored hashes to clients.
create table if not exists public.driver_recovery_attempts (
  phone text primary key,
  failed_attempts integer not null default 0,
  window_started_at timestamptz not null default now(),
  locked_until timestamptz
);
alter table public.driver_recovery_attempts enable row level security;
revoke all on public.driver_recovery_attempts from public, anon, authenticated;

create or replace function public.verify_driver_recovery_secret(p_phone text, p_secret text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
  v_hash text;
  v_attempt public.driver_recovery_attempts%rowtype;
begin
  if nullif(trim(coalesce(p_phone,'')),'') is null or length(coalesce(p_secret,'')) < 8 then
    return null;
  end if;
  insert into public.driver_recovery_attempts(phone) values(trim(p_phone)) on conflict(phone) do nothing;
  select * into v_attempt from public.driver_recovery_attempts where phone=trim(p_phone) for update;
  if v_attempt.locked_until is not null and v_attempt.locked_until > now() then return null; end if;
  if v_attempt.window_started_at < now() - interval '30 minutes' then
    update public.driver_recovery_attempts set failed_attempts=0, window_started_at=now(), locked_until=null where phone=trim(p_phone);
  end if;
  select u.id, a.recovery_secret_hash into v_uid, v_hash
  from auth.users u join public.driver_applications a on a.user_id=u.id
  where u.phone=trim(p_phone) order by a.created_at desc limit 1;
  if v_uid is not null and v_hash is not null and extensions.crypt(p_secret,v_hash)=v_hash then
    delete from public.driver_recovery_attempts where phone=trim(p_phone);
    return v_uid;
  end if;
  update public.driver_recovery_attempts
    set failed_attempts=failed_attempts+1,
        locked_until=case when failed_attempts+1 >= 5 then now()+interval '30 minutes' else null end
    where phone=trim(p_phone);
  return null;
end;
$$;
revoke all on function public.verify_driver_recovery_secret(text,text) from public, anon, authenticated;
grant execute on function public.verify_driver_recovery_secret(text,text) to service_role;
