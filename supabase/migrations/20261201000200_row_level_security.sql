-- Session 02: deny-by-default RLS and narrowly scoped read/write policies.
create or replace function public.has_role(role_code text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    join public.profiles p on p.id = ur.user_id
    where ur.user_id = auth.uid() and r.code = role_code and p.is_active
  );
$$;

create or replace function public.is_company_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select public.has_role('owner') or public.has_role('admin') or public.has_role('operations'); $$;

create or replace function public.can_manage_restaurant(target_restaurant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_role('owner') or public.has_role('admin') or exists (
    select 1 from public.restaurant_users ru
    where ru.restaurant_id = target_restaurant_id and ru.user_id = auth.uid()
  );
$$;

create or replace function public.is_order_customer(target_order_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.orders o where o.id = target_order_id and o.customer_id = auth.uid());
$$;

create or replace function public.is_order_assigned_driver(target_order_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.delivery_assignments da
    join public.drivers d on d.id = da.driver_id
    where da.order_id = target_order_id and d.user_id = auth.uid() and da.status in ('offered','accepted')
  );
$$;

-- Enable RLS on every application table.
do $$
declare t text;
begin
  foreach t in array array[
    'profiles','roles','user_roles','customers','customer_addresses','driver_applications','vehicles','drivers','driver_documents',
    'delivery_zones','restaurants','restaurant_users','restaurant_hours','restaurant_qr_codes','qr_scan_events','categories','products',
    'product_options','product_option_values','pricing_rules','orders','order_items','order_status_history','delivery_assignments',
    'driver_locations','financial_transactions','driver_settlements','restaurant_settlements','notifications','support_tickets','audit_logs'
  ] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- Profiles and role assignments.
create policy profiles_read_self_or_staff on public.profiles for select
  using (id = auth.uid() or public.is_company_staff());
create policy profiles_update_self on public.profiles for update
  using (id = auth.uid()) with check (id = auth.uid());
create policy roles_read_authenticated on public.roles for select to authenticated using (true);
create policy user_roles_read_self_or_staff on public.user_roles for select
  using (user_id = auth.uid() or public.is_company_staff());
create policy user_roles_staff_manage on public.user_roles for all
  using (public.has_role('owner') or public.has_role('admin'))
  with check (public.has_role('owner') or public.has_role('admin'));

-- Customer profile and addresses.
create policy customers_read_self_or_staff on public.customers for select
  using (id = auth.uid() or public.is_company_staff());
create policy customers_insert_self on public.customers for insert to authenticated
  with check (id = auth.uid());
create policy customers_update_self on public.customers for update
  using (id = auth.uid()) with check (id = auth.uid());
create policy addresses_owner_all on public.customer_addresses for all
  using (customer_id = auth.uid() or public.is_company_staff())
  with check (customer_id = auth.uid() or public.is_company_staff());

-- Driver applications and driver records.
create policy driver_applications_read_owner_or_staff on public.driver_applications for select
  using (user_id = auth.uid() or public.is_company_staff());
create policy driver_applications_submit_self on public.driver_applications for insert to authenticated
  with check (user_id = auth.uid());
create policy driver_applications_staff_update on public.driver_applications for update
  using (public.has_role('owner') or public.has_role('admin') or public.has_role('operations'))
  with check (public.has_role('owner') or public.has_role('admin') or public.has_role('operations'));
create policy vehicles_owner_or_staff_all on public.vehicles for all
  using (owner_user_id = auth.uid() or public.is_company_staff())
  with check (owner_user_id = auth.uid() or public.is_company_staff());
create policy drivers_read_self_or_staff on public.drivers for select
  using (user_id = auth.uid() or public.is_company_staff());
create policy drivers_staff_manage on public.drivers for all
  using (public.has_role('owner') or public.has_role('admin') or public.has_role('operations'))
  with check (public.has_role('owner') or public.has_role('admin') or public.has_role('operations'));
create policy driver_documents_read_owner_or_staff on public.driver_documents for select
  using (exists (select 1 from public.drivers d where d.id = driver_id and d.user_id = auth.uid()) or public.is_company_staff());
create policy driver_documents_owner_insert on public.driver_documents for insert to authenticated
  with check (exists (select 1 from public.drivers d where d.id = driver_id and d.user_id = auth.uid()));
create policy driver_documents_staff_manage on public.driver_documents for all
  using (public.has_role('owner') or public.has_role('admin') or public.has_role('operations'))
  with check (public.has_role('owner') or public.has_role('admin') or public.has_role('operations'));

-- Public catalogue: only active restaurants and active products are visible to visitors.
create policy delivery_zones_public_read on public.delivery_zones for select using (is_active or public.is_company_staff());
create policy delivery_zones_staff_manage on public.delivery_zones for all
  using (public.has_role('owner') or public.has_role('admin') or public.has_role('operations'))
  with check (public.has_role('owner') or public.has_role('admin') or public.has_role('operations'));
create policy restaurants_public_read_active on public.restaurants for select using (status = 'active' or public.is_company_staff() or public.can_manage_restaurant(id));
create policy restaurants_staff_manage on public.restaurants for all
  using (public.has_role('owner') or public.has_role('admin') or public.has_role('operations'))
  with check (public.has_role('owner') or public.has_role('admin') or public.has_role('operations'));
create policy restaurant_users_read_related on public.restaurant_users for select
  using (user_id = auth.uid() or public.is_company_staff() or public.can_manage_restaurant(restaurant_id));
create policy restaurant_users_admin_manage on public.restaurant_users for all
  using (public.has_role('owner') or public.has_role('admin'))
  with check (public.has_role('owner') or public.has_role('admin'));
create policy restaurant_hours_public_read on public.restaurant_hours for select
  using (exists (select 1 from public.restaurants r where r.id = restaurant_id and r.status = 'active') or public.can_manage_restaurant(restaurant_id) or public.is_company_staff());
create policy restaurant_hours_restaurant_manage on public.restaurant_hours for all
  using (public.can_manage_restaurant(restaurant_id)) with check (public.can_manage_restaurant(restaurant_id));
create policy restaurant_qr_public_read on public.restaurant_qr_codes for select
  using (exists (select 1 from public.restaurants r where r.id = restaurant_id and r.status = 'active') or public.can_manage_restaurant(restaurant_id) or public.is_company_staff());
create policy restaurant_qr_manage on public.restaurant_qr_codes for all
  using (public.can_manage_restaurant(restaurant_id)) with check (public.can_manage_restaurant(restaurant_id));
create policy qr_scans_staff_or_restaurant_read on public.qr_scan_events for select
  using (public.is_company_staff() or exists (select 1 from public.restaurant_qr_codes q where q.id = qr_code_id and public.can_manage_restaurant(q.restaurant_id)));
create policy categories_public_read on public.categories for select
  using (is_active and exists (select 1 from public.restaurants r where r.id = restaurant_id and r.status = 'active') or public.can_manage_restaurant(restaurant_id) or public.is_company_staff());
create policy categories_restaurant_manage on public.categories for all
  using (public.can_manage_restaurant(restaurant_id)) with check (public.can_manage_restaurant(restaurant_id));
create policy products_public_read on public.products for select
  using (is_available and exists (select 1 from public.restaurants r where r.id = restaurant_id and r.status = 'active') or public.can_manage_restaurant(restaurant_id) or public.is_company_staff());
create policy products_restaurant_manage on public.products for all
  using (public.can_manage_restaurant(restaurant_id)) with check (public.can_manage_restaurant(restaurant_id));
create policy product_options_public_read on public.product_options for select
  using (exists (select 1 from public.products p join public.restaurants r on r.id = p.restaurant_id where p.id = product_id and p.is_available and r.status = 'active')
    or exists (select 1 from public.products p where p.id = product_id and public.can_manage_restaurant(p.restaurant_id)) or public.is_company_staff());
create policy product_options_restaurant_manage on public.product_options for all
  using (exists (select 1 from public.products p where p.id = product_id and public.can_manage_restaurant(p.restaurant_id)))
  with check (exists (select 1 from public.products p where p.id = product_id and public.can_manage_restaurant(p.restaurant_id)));
create policy product_option_values_public_read on public.product_option_values for select
  using (is_available and exists (select 1 from public.product_options po join public.products p on p.id = po.product_id join public.restaurants r on r.id = p.restaurant_id where po.id = option_id and p.is_available and r.status = 'active')
    or exists (select 1 from public.product_options po join public.products p on p.id = po.product_id where po.id = option_id and public.can_manage_restaurant(p.restaurant_id)) or public.is_company_staff());
create policy product_option_values_restaurant_manage on public.product_option_values for all
  using (exists (select 1 from public.product_options po join public.products p on p.id = po.product_id where po.id = option_id and public.can_manage_restaurant(p.restaurant_id)))
  with check (exists (select 1 from public.product_options po join public.products p on p.id = po.product_id where po.id = option_id and public.can_manage_restaurant(p.restaurant_id)));
create policy pricing_rules_staff_read on public.pricing_rules for select using (public.is_company_staff());
create policy pricing_rules_admin_manage on public.pricing_rules for all
  using (public.has_role('owner') or public.has_role('admin')) with check (public.has_role('owner') or public.has_role('admin'));

-- Orders: customer can see their own, restaurant can see its orders, assigned driver sees their delivery.
create policy orders_read_related on public.orders for select
  using (customer_id = auth.uid() or public.can_manage_restaurant(restaurant_id) or public.is_company_staff() or public.is_order_assigned_driver(id));
-- Direct order inserts are intentionally disabled. A trusted API/RPC must validate the
-- restaurant, address ownership, current menu prices, options, fees, and total atomically.
create policy order_items_read_related on public.order_items for select
  using (public.is_order_customer(order_id) or public.is_order_assigned_driver(order_id) or exists (select 1 from public.orders o where o.id = order_id and public.can_manage_restaurant(o.restaurant_id)) or public.is_company_staff());
create policy order_status_history_read_related on public.order_status_history for select
  using (public.is_order_customer(order_id) or public.is_order_assigned_driver(order_id) or exists (select 1 from public.orders o where o.id = order_id and public.can_manage_restaurant(o.restaurant_id)) or public.is_company_staff());
create policy delivery_assignments_read_related on public.delivery_assignments for select
  using (exists (select 1 from public.drivers d where d.id = driver_id and d.user_id = auth.uid()) or public.is_order_customer(order_id) or exists (select 1 from public.orders o where o.id = order_id and public.can_manage_restaurant(o.restaurant_id)) or public.is_company_staff());
create policy delivery_assignments_staff_manage on public.delivery_assignments for all
  using (public.has_role('owner') or public.has_role('admin') or public.has_role('operations'))
  with check (public.has_role('owner') or public.has_role('admin') or public.has_role('operations'));

-- Location visibility is limited to driver, staff, and customer while an active assignment exists.
create policy driver_locations_read_related on public.driver_locations for select
  using (
    exists (select 1 from public.drivers d where d.id = driver_id and d.user_id = auth.uid())
    or public.is_company_staff()
    or exists (
      select 1 from public.delivery_assignments da
      join public.orders o on o.id = da.order_id
      where da.driver_id = driver_locations.driver_id and o.customer_id = auth.uid()
        and da.status = 'accepted' and o.status in ('assigned','picked_up','on_the_way')
    )
  );
create policy driver_locations_driver_insert on public.driver_locations for insert to authenticated
  with check (exists (select 1 from public.drivers d where d.id = driver_id and d.user_id = auth.uid() and d.approval_status = 'approved'));

-- Financial and operational records.
create policy financial_transactions_staff_read on public.financial_transactions for select
  using (public.has_role('owner') or public.has_role('admin') or public.has_role('accountant'));
create policy driver_settlements_driver_or_accountant_read on public.driver_settlements for select
  using (exists (select 1 from public.drivers d where d.id = driver_id and d.user_id = auth.uid()) or public.has_role('owner') or public.has_role('admin') or public.has_role('accountant'));
create policy driver_settlements_accountant_manage on public.driver_settlements for all
  using (public.has_role('owner') or public.has_role('admin') or public.has_role('accountant'))
  with check (public.has_role('owner') or public.has_role('admin') or public.has_role('accountant'));
create policy restaurant_settlements_restaurant_or_accountant_read on public.restaurant_settlements for select
  using (public.can_manage_restaurant(restaurant_id) or public.has_role('owner') or public.has_role('admin') or public.has_role('accountant'));
create policy restaurant_settlements_accountant_manage on public.restaurant_settlements for all
  using (public.has_role('owner') or public.has_role('admin') or public.has_role('accountant'))
  with check (public.has_role('owner') or public.has_role('admin') or public.has_role('accountant'));
create policy notifications_owner_read on public.notifications for select using (user_id = auth.uid() or public.is_company_staff());
create policy notifications_owner_update on public.notifications for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy support_tickets_related_read on public.support_tickets for select
  using (opened_by = auth.uid() or public.is_company_staff());
create policy support_tickets_customer_create on public.support_tickets for insert to authenticated
  with check (opened_by = auth.uid());
create policy support_tickets_staff_update on public.support_tickets for update
  using (public.is_company_staff()) with check (public.is_company_staff());
create policy audit_logs_staff_read on public.audit_logs for select
  using (public.has_role('owner') or public.has_role('admin') or public.has_role('accountant'));

-- No client-facing policies are intentionally provided for inserting/updating/deleting ledger entries,
-- audit logs, order line items, order status history, or dispatch assignments. Use trusted API/RPC paths.
