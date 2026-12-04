-- Session 03: phone OTP identity bootstrap, fixed SYP currency, scoped order contact access.

-- Every newly authenticated account gets a profile and a customer role only.
-- Privileged roles (driver/restaurant/staff) are granted through reviewed workflows.
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text;
  v_name text;
  v_customer_role smallint;
begin
  v_phone := nullif(trim(coalesce(new.phone, '')), '');
  v_name := nullif(trim(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', '')), '');

  insert into public.profiles as p (id, full_name, phone)
  values (new.id, coalesce(v_name, ''), v_phone)
  on conflict (id) do update
    set phone = coalesce(excluded.phone, p.phone),
        full_name = case when p.full_name = '' then excluded.full_name else p.full_name end;

  insert into public.customers (id) values (new.id) on conflict (id) do nothing;
  select id into v_customer_role from public.roles where code = 'customer';
  if v_customer_role is not null then
    insert into public.user_roles (user_id, role_id)
    values (new.id, v_customer_role)
    on conflict (user_id, role_id) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
after insert on auth.users
for each row execute function public.handle_new_auth_user();

-- Enforce the single-currency business rule at database level, not only in the UI.
alter table public.orders
  add constraint orders_currency_syp_only check (currency_code = 'SYP');
alter table public.financial_transactions
  add constraint financial_transactions_currency_syp_only check (currency_code = 'SYP');

create or replace function public.get_order_contact_details(target_order_id uuid)
returns table (
  customer_name text,
  customer_phone text,
  driver_name text,
  driver_phone text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_customer_id uuid;
  v_driver_user_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select o.customer_id, d.user_id
    into v_customer_id, v_driver_user_id
  from public.orders o
  join public.delivery_assignments da on da.order_id = o.id
  join public.drivers d on d.id = da.driver_id
  where o.id = target_order_id
    and da.status = 'accepted'
    and o.status in ('assigned','picked_up','on_the_way')
  order by da.responded_at desc nulls last, da.created_at desc
  limit 1;

  if v_customer_id is null or not (
    auth.uid() = v_customer_id or auth.uid() = v_driver_user_id or public.is_company_staff()
  ) then
    raise exception 'Contact details are not available for this order' using errcode = '42501';
  end if;

  return query
    select cp.full_name, cp.phone, dp.full_name, dp.phone
    from public.profiles cp
    left join public.profiles dp on dp.id = v_driver_user_id
    where cp.id = v_customer_id;
end;
$$;

revoke all on function public.get_order_contact_details(uuid) from public;
grant execute on function public.get_order_contact_details(uuid) to authenticated;

comment on function public.get_order_contact_details(uuid) is
  'Returns customer and assigned driver phone numbers only to the order customer, currently assigned driver, or company staff while an accepted delivery is active.';
comment on column public.orders.currency_code is 'SYP only. All platform monetary amounts are stored as whole Syrian pounds.';
comment on column public.financial_transactions.currency_code is 'SYP only. All platform monetary amounts are stored as whole Syrian pounds.';

-- Keep legacy *_minor column names for migration compatibility; values are whole SYP.
comment on column public.products.price_minor is 'Whole Syrian pounds (SYP); legacy column name retained for compatibility.';
comment on column public.orders.subtotal_minor is 'Whole Syrian pounds (SYP); legacy column name retained for compatibility.';
comment on column public.orders.discount_minor is 'Whole Syrian pounds (SYP); legacy column name retained for compatibility.';
comment on column public.orders.delivery_fee_minor is 'Whole Syrian pounds (SYP); legacy column name retained for compatibility.';
comment on column public.orders.service_fee_minor is 'Whole Syrian pounds (SYP); legacy column name retained for compatibility.';
comment on column public.orders.total_minor is 'Whole Syrian pounds (SYP); legacy column name retained for compatibility.';
comment on column public.financial_transactions.amount_minor is 'Whole Syrian pounds (SYP); legacy column name retained for compatibility.';
comment on column public.driver_settlements.amount_minor is 'Whole Syrian pounds (SYP); platform currency is SYP.';
comment on column public.restaurant_settlements.gross_sales_minor is 'Whole Syrian pounds (SYP); platform currency is SYP.';
comment on column public.restaurant_settlements.commission_minor is 'Whole Syrian pounds (SYP); platform currency is SYP.';
comment on column public.restaurant_settlements.adjustments_minor is 'Whole Syrian pounds (SYP); platform currency is SYP.';
comment on column public.restaurant_settlements.net_payable_minor is 'Whole Syrian pounds (SYP); platform currency is SYP.';

-- Restrict self-service profile edits to harmless presentation fields only.
-- In particular, users cannot promote themselves by changing is_active or alter
-- the verified phone number used for order-to-order contact.
revoke update on public.profiles from authenticated;
grant update (full_name, avatar_url) on public.profiles to authenticated;

-- Keep the profile phone synchronized only after Supabase Auth changes the verified phone.
create or replace function public.sync_auth_user_phone_to_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.phone is distinct from old.phone then
    update public.profiles
      set phone = nullif(trim(new.phone), ''), updated_at = now()
      where id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_phone_updated on auth.users;
create trigger on_auth_user_phone_updated
after update of phone on auth.users
for each row execute function public.sync_auth_user_phone_to_profile();
