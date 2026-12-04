-- Session 04: restaurant onboarding, controlled approval, stable QR identity and menu safeguards.
-- Monetary values remain whole Syrian pounds (SYP) as established in Session 03.

-- Keep a restaurant's public QR identity stable even if its display name or slug changes.
create or replace function public.ensure_restaurant_qr_code()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.restaurant_qr_codes (restaurant_id)
  values (new.id)
  on conflict (restaurant_id) do nothing;
  return new;
end;
$$;

drop trigger if exists restaurants_create_qr_code on public.restaurants;
create trigger restaurants_create_qr_code
after insert on public.restaurants
for each row execute function public.ensure_restaurant_qr_code();

-- Backfill QR records for restaurants created before this migration.
insert into public.restaurant_qr_codes (restaurant_id)
select r.id from public.restaurants r
on conflict (restaurant_id) do nothing;

-- An applicant may submit a restaurant profile, but cannot activate it or grant roles.
create or replace function public.submit_restaurant_application(
  p_name text,
  p_slug text,
  p_description text,
  p_phone text,
  p_address_line text,
  p_city text,
  p_latitude double precision default null,
  p_longitude double precision default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_restaurant_id uuid;
  v_slug text := lower(trim(coalesce(p_slug, '')));
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if nullif(trim(coalesce(p_name, '')), '') is null
     or nullif(trim(coalesce(p_phone, '')), '') is null
     or nullif(trim(coalesce(p_address_line, '')), '') is null
     or nullif(trim(coalesce(p_city, '')), '') is null then
    raise exception 'Name, phone, address and city are required' using errcode = '22023';
  end if;
  if v_slug !~ '^[a-z0-9]+([a-z0-9-]*[a-z0-9])?$' or length(v_slug) < 3 or length(v_slug) > 60 then
    raise exception 'Slug must contain 3-60 lowercase letters, numbers or hyphens' using errcode = '22023';
  end if;
  if (p_latitude is null) <> (p_longitude is null)
     or (p_latitude is not null and (p_latitude < -90 or p_latitude > 90))
     or (p_longitude is not null and (p_longitude < -180 or p_longitude > 180)) then
    raise exception 'Invalid coordinates' using errcode = '22023';
  end if;
  if exists (select 1 from public.restaurant_users ru where ru.user_id = v_user_id) then
    raise exception 'This account is already linked to a restaurant' using errcode = '23505';
  end if;

  insert into public.restaurants (
    name, slug, description, phone, address_line, city, location, status
  ) values (
    trim(p_name), v_slug, nullif(trim(coalesce(p_description, '')), ''), trim(p_phone),
    trim(p_address_line), trim(p_city),
    case when p_latitude is null then null
      else extensions.st_setsrid(extensions.st_makepoint(p_longitude, p_latitude), 4326)::extensions.geography end,
    'pending'
  ) returning id into v_restaurant_id;

  insert into public.restaurant_users (restaurant_id, user_id, access_level)
  values (v_restaurant_id, v_user_id, 'owner');

  return v_restaurant_id;
end;
$$;
revoke all on function public.submit_restaurant_application(text,text,text,text,text,text,double precision,double precision) from public;
grant execute on function public.submit_restaurant_application(text,text,text,text,text,text,double precision,double precision) to authenticated;

-- Only owner/admin may approve. Approval grants the restaurant role; applicants cannot do this themselves.
create or replace function public.review_restaurant_application(
  p_restaurant_id uuid,
  p_decision text,
  p_rejection_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role_id smallint;
  v_owner_user_id uuid;
begin
  if auth.uid() is null or not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'Only owner or admin can review restaurant applications' using errcode = '42501';
  end if;
  if p_decision not in ('approved','rejected') then
    raise exception 'Decision must be approved or rejected' using errcode = '22023';
  end if;

  update public.restaurants
    set status = case when p_decision = 'approved' then 'active' else 'rejected' end,
        updated_at = now()
    where id = p_restaurant_id and status = 'pending';
  if not found then
    raise exception 'Pending restaurant application not found' using errcode = 'P0002';
  end if;

  if p_decision = 'approved' then
    select ru.user_id into v_owner_user_id
      from public.restaurant_users ru
      where ru.restaurant_id = p_restaurant_id and ru.access_level = 'owner'
      order by ru.created_at asc limit 1;
    select id into v_role_id from public.roles where code = 'restaurant';
    if v_owner_user_id is not null and v_role_id is not null then
      insert into public.user_roles (user_id, role_id, assigned_by)
      values (v_owner_user_id, v_role_id, auth.uid())
      on conflict (user_id, role_id) do nothing;
    end if;
  end if;

  insert into public.audit_logs (actor_user_id, action, entity_table, entity_id, after_data)
  values (auth.uid(), 'restaurant_application_' || p_decision, 'restaurants', p_restaurant_id::text,
    jsonb_build_object('rejection_note', nullif(trim(coalesce(p_rejection_note, '')), '')));
end;
$$;
revoke all on function public.review_restaurant_application(uuid,text,text) from public;
grant execute on function public.review_restaurant_application(uuid,text,text) to authenticated;

-- Add restaurant role to additional restaurant managers only through owner/admin-controlled RPC.
create or replace function public.set_restaurant_member(
  p_restaurant_id uuid,
  p_user_id uuid,
  p_access_level text,
  p_enabled boolean default true
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role_id smallint;
begin
  if auth.uid() is null or not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'Only owner or admin can manage restaurant membership' using errcode = '42501';
  end if;
  if p_access_level not in ('owner','manager','staff') then
    raise exception 'Invalid access level' using errcode = '22023';
  end if;
  if not exists (select 1 from public.restaurants r where r.id = p_restaurant_id and r.status = 'active') then
    raise exception 'Restaurant must be active' using errcode = '23514';
  end if;
  if p_enabled then
    insert into public.restaurant_users (restaurant_id,user_id,access_level)
    values (p_restaurant_id,p_user_id,p_access_level)
    on conflict (restaurant_id,user_id) do update set access_level = excluded.access_level;
    select id into v_role_id from public.roles where code = 'restaurant';
    if v_role_id is not null then
      insert into public.user_roles (user_id,role_id,assigned_by)
      values (p_user_id,v_role_id,auth.uid()) on conflict do nothing;
    end if;
  else
    delete from public.restaurant_users where restaurant_id = p_restaurant_id and user_id = p_user_id;
    if not exists (select 1 from public.restaurant_users where user_id = p_user_id) then
      delete from public.user_roles ur using public.roles r
        where ur.role_id = r.id and r.code = 'restaurant' and ur.user_id = p_user_id;
    end if;
  end if;
end;
$$;
revoke all on function public.set_restaurant_member(uuid,uuid,text,boolean) from public;
grant execute on function public.set_restaurant_member(uuid,uuid,text,boolean) to authenticated;

-- Public QR resolver exposes only the active restaurant's public page identity.
create or replace function public.resolve_restaurant_qr(p_public_code text)
returns table (restaurant_id uuid, restaurant_name text, restaurant_slug text)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.name, r.slug
  from public.restaurant_qr_codes q
  join public.restaurants r on r.id = q.restaurant_id
  where q.public_code = p_public_code and r.status = 'active'
  limit 1;
$$;
revoke all on function public.resolve_restaurant_qr(text) from public;
grant execute on function public.resolve_restaurant_qr(text) to anon, authenticated;

-- QR scans are recorded without collecting raw IP addresses.
create or replace function public.record_restaurant_qr_scan(
  p_public_code text,
  p_source text default null,
  p_coarse_region text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_qr_id uuid;
begin
  select q.id into v_qr_id
    from public.restaurant_qr_codes q
    join public.restaurants r on r.id = q.restaurant_id
    where q.public_code = p_public_code and r.status = 'active';
  if v_qr_id is null then return false; end if;
  insert into public.qr_scan_events (qr_code_id, source, coarse_region)
  values (v_qr_id, left(nullif(trim(coalesce(p_source,'')),''), 40), left(nullif(trim(coalesce(p_coarse_region,'')),''), 80));
  return true;
end;
$$;
revoke all on function public.record_restaurant_qr_scan(text,text,text) from public;
grant execute on function public.record_restaurant_qr_scan(text,text,text) to anon, authenticated;

-- Prevent a restaurant member from changing approval status or commission through direct table updates.
revoke insert, delete on public.restaurants from authenticated;
revoke update on public.restaurants from authenticated;
grant update (name, description, phone, address_line, city, location, logo_path, cover_path, minimum_order_minor, estimated_prep_minutes)
  on public.restaurants to authenticated;

-- Keep the QR public code immutable and prevent direct client mutation of QR records.
revoke insert, update, delete on public.restaurant_qr_codes from authenticated;
revoke insert, update, delete on public.qr_scan_events from anon, authenticated;

-- Restaurant staff can maintain hours and catalogue only for restaurants explicitly linked to their account.
-- Existing policies are retained; this additional check prevents inactive/rejected restaurants being edited.
drop policy if exists restaurant_hours_restaurant_manage on public.restaurant_hours;
create policy restaurant_hours_restaurant_manage on public.restaurant_hours for all
  using (public.can_manage_restaurant(restaurant_id) and exists (select 1 from public.restaurants r where r.id = restaurant_id and r.status = 'active'))
  with check (public.can_manage_restaurant(restaurant_id) and exists (select 1 from public.restaurants r where r.id = restaurant_id and r.status = 'active'));

drop policy if exists categories_restaurant_manage on public.categories;
create policy categories_restaurant_manage on public.categories for all
  using (public.can_manage_restaurant(restaurant_id) and exists (select 1 from public.restaurants r where r.id = restaurant_id and r.status = 'active'))
  with check (public.can_manage_restaurant(restaurant_id) and exists (select 1 from public.restaurants r where r.id = restaurant_id and r.status = 'active'));

drop policy if exists products_restaurant_manage on public.products;
create policy products_restaurant_manage on public.products for all
  using (public.can_manage_restaurant(restaurant_id) and exists (select 1 from public.restaurants r where r.id = restaurant_id and r.status = 'active'))
  with check (public.can_manage_restaurant(restaurant_id) and exists (select 1 from public.restaurants r where r.id = restaurant_id and r.status = 'active'));

comment on table public.restaurant_users is 'Restaurant membership and access level. Membership is assigned only by trusted owner/admin RPC.';
comment on table public.restaurant_qr_codes is 'Stable per-restaurant QR public code; it is not derived from restaurant name or slug.';
comment on function public.submit_restaurant_application(text,text,text,text,text,text,double precision,double precision) is 'Creates a pending restaurant application and links the authenticated applicant; it never activates the restaurant or grants privileged roles.';

-- Linked restaurant owners/managers may edit only the explicitly granted profile columns while active.
create policy restaurants_linked_profile_update on public.restaurants for update
  using (public.can_manage_restaurant(id) and status = 'active')
  with check (public.can_manage_restaurant(id) and status = 'active');

drop policy if exists product_options_restaurant_manage on public.product_options;
create policy product_options_restaurant_manage on public.product_options for all
  using (exists (select 1 from public.products p join public.restaurants r on r.id = p.restaurant_id
    where p.id = product_id and public.can_manage_restaurant(p.restaurant_id) and r.status = 'active'))
  with check (exists (select 1 from public.products p join public.restaurants r on r.id = p.restaurant_id
    where p.id = product_id and public.can_manage_restaurant(p.restaurant_id) and r.status = 'active'));

drop policy if exists product_option_values_restaurant_manage on public.product_option_values;
create policy product_option_values_restaurant_manage on public.product_option_values for all
  using (exists (select 1 from public.product_options po join public.products p on p.id = po.product_id
    join public.restaurants r on r.id = p.restaurant_id
    where po.id = option_id and public.can_manage_restaurant(p.restaurant_id) and r.status = 'active'))
  with check (exists (select 1 from public.product_options po join public.products p on p.id = po.product_id
    join public.restaurants r on r.id = p.restaurant_id
    where po.id = option_id and public.can_manage_restaurant(p.restaurant_id) and r.status = 'active'));
