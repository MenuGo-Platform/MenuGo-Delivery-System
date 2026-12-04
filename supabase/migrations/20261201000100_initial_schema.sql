-- Session 02: foundational schema for the single-company delivery platform.
-- All timestamps are stored as timestamptz; monetary values are integer whole Syrian pounds (SYP).
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists postgis with schema extensions;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  phone text,
  avatar_url text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_phone_not_blank check (phone is null or length(trim(phone)) > 0)
);

create table public.roles (
  id smallint generated always as identity primary key,
  code text not null unique,
  display_name text not null,
  constraint roles_code_valid check (code in ('owner','admin','operations','accountant','restaurant','driver','customer'))
);
insert into public.roles (code, display_name) values
  ('owner','مالك النظام'), ('admin','مدير'), ('operations','موظف عمليات'),
  ('accountant','محاسب'), ('restaurant','مطعم'), ('driver','سائق'), ('customer','عميل')
on conflict (code) do nothing;

create table public.user_roles (
  user_id uuid not null references public.profiles(id) on delete cascade,
  role_id smallint not null references public.roles(id) on delete restrict,
  assigned_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (user_id, role_id)
);

create table public.customers (
  id uuid primary key references public.profiles(id) on delete cascade,
  default_address_id uuid,
  created_at timestamptz not null default now()
);

create table public.customer_addresses (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  label text not null default 'المنزل',
  recipient_name text,
  recipient_phone text,
  address_line text not null,
  building text,
  floor text,
  apartment text,
  delivery_notes text,
  location extensions.geography(Point,4326),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint customer_address_line_not_blank check (length(trim(address_line)) > 0)
);
alter table public.customers add constraint customers_default_address_fk
  foreign key (default_address_id) references public.customer_addresses(id) on delete set null deferrable initially deferred;
create index customer_addresses_customer_idx on public.customer_addresses(customer_id);
create index customer_addresses_location_gix on public.customer_addresses using gist(location);

create table public.driver_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','under_review','approved','rejected')),
  full_name text not null,
  phone text not null,
  city text not null,
  experience_notes text,
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  rejection_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index driver_applications_status_idx on public.driver_applications(status, created_at desc);

create table public.vehicles (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references public.profiles(id) on delete cascade,
  vehicle_type text not null check (vehicle_type in ('bicycle','motorcycle','car','van','other')),
  make text,
  model text,
  color text,
  plate_number text,
  capacity integer check (capacity is null or capacity > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index vehicles_owner_idx on public.vehicles(owner_user_id);

create table public.drivers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  application_id uuid unique references public.driver_applications(id) on delete set null,
  vehicle_id uuid references public.vehicles(id) on delete set null,
  approval_status text not null default 'pending' check (approval_status in ('pending','approved','suspended','rejected')),
  availability_status text not null default 'offline' check (availability_status in ('offline','available','busy','paused')),
  service_zone_id uuid,
  approved_by uuid references public.profiles(id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index drivers_dispatch_idx on public.drivers(approval_status, availability_status);

create table public.driver_documents (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.drivers(id) on delete cascade,
  document_type text not null check (document_type in ('identity','driving_license','vehicle_registration','insurance','other')),
  storage_path text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','expired')),
  expires_at date,
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index driver_documents_driver_idx on public.driver_documents(driver_id);

create table public.delivery_zones (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  city text not null,
  boundary extensions.geography(MultiPolygon,4326),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index delivery_zones_boundary_gix on public.delivery_zones using gist(boundary);
alter table public.drivers add constraint drivers_service_zone_fk
  foreign key (service_zone_id) references public.delivery_zones(id) on delete set null;

create table public.restaurants (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  description text,
  phone text,
  address_line text not null,
  city text not null,
  location extensions.geography(Point,4326),
  logo_path text,
  cover_path text,
  status text not null default 'pending' check (status in ('pending','active','paused','rejected','suspended')),
  commission_basis_points integer not null default 1000 check (commission_basis_points between 0 and 10000),
  minimum_order_minor bigint not null default 0 check (minimum_order_minor >= 0),
  estimated_prep_minutes integer not null default 20 check (estimated_prep_minutes between 0 and 600),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index restaurants_status_city_idx on public.restaurants(status, city);
create index restaurants_location_gix on public.restaurants using gist(location);

create table public.restaurant_users (
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  access_level text not null default 'manager' check (access_level in ('owner','manager','staff')),
  created_at timestamptz not null default now(),
  primary key (restaurant_id, user_id)
);
create index restaurant_users_user_idx on public.restaurant_users(user_id);

create table public.restaurant_hours (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  opens_at time,
  closes_at time,
  is_closed boolean not null default false,
  unique (restaurant_id, weekday),
  check (is_closed or (opens_at is not null and closes_at is not null and opens_at <> closes_at))
);

create table public.restaurant_qr_codes (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null unique references public.restaurants(id) on delete cascade,
  public_code text not null unique default encode(extensions.gen_random_bytes(12),'hex'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.qr_scan_events (
  id bigint generated always as identity primary key,
  qr_code_id uuid not null references public.restaurant_qr_codes(id) on delete cascade,
  scanned_at timestamptz not null default now(),
  source text,
  -- Avoid storing raw IP addresses or other unnecessary identifying data.
  coarse_region text
);
create index qr_scan_events_code_date_idx on public.qr_scan_events(qr_code_id, scanned_at desc);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (restaurant_id, name)
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  category_id uuid references public.categories(id) on delete set null,
  name text not null,
  description text,
  image_path text,
  price_minor bigint not null check (price_minor >= 0),
  is_available boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index products_restaurant_available_idx on public.products(restaurant_id, is_available, sort_order);

create table public.product_options (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  name text not null,
  option_type text not null default 'single' check (option_type in ('single','multiple')),
  is_required boolean not null default false,
  min_selections integer not null default 0 check (min_selections >= 0),
  max_selections integer not null default 1 check (max_selections >= 1),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  check (min_selections <= max_selections)
);
create table public.product_option_values (
  id uuid primary key default gen_random_uuid(),
  option_id uuid not null references public.product_options(id) on delete cascade,
  name text not null,
  price_delta_minor bigint not null default 0,
  is_available boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table public.pricing_rules (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  zone_id uuid references public.delivery_zones(id) on delete set null,
  base_fee_minor bigint not null default 0 check (base_fee_minor >= 0),
  per_km_fee_minor bigint not null default 0 check (per_km_fee_minor >= 0),
  service_fee_minor bigint not null default 0 check (service_fee_minor >= 0),
  minimum_fee_minor bigint not null default 0 check (minimum_fee_minor >= 0),
  is_active boolean not null default true,
  valid_from timestamptz,
  valid_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (valid_until is null or valid_from is null or valid_until > valid_from)
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number bigint generated always as identity unique,
  customer_id uuid not null references public.customers(id) on delete restrict,
  restaurant_id uuid not null references public.restaurants(id) on delete restrict,
  address_id uuid references public.customer_addresses(id) on delete set null,
  delivery_address_snapshot jsonb not null,
  delivery_location extensions.geography(Point,4326),
  status text not null default 'placed' check (status in ('placed','confirmed','preparing','ready','assigned','picked_up','on_the_way','delivered','cancelled','failed')),
  payment_method text not null default 'cash' check (payment_method in ('cash','online','card','other')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid','pending','paid','refunded','failed')),
  currency_code char(3) not null default 'SYP',
  subtotal_minor bigint not null check (subtotal_minor >= 0),
  discount_minor bigint not null default 0 check (discount_minor >= 0),
  delivery_fee_minor bigint not null default 0 check (delivery_fee_minor >= 0),
  service_fee_minor bigint not null default 0 check (service_fee_minor >= 0),
  total_minor bigint not null check (total_minor >= 0),
  restaurant_commission_minor bigint not null default 0 check (restaurant_commission_minor >= 0),
  driver_payout_minor bigint not null default 0 check (driver_payout_minor >= 0),
  customer_notes text,
  placed_at timestamptz not null default now(),
  confirmed_at timestamptz,
  ready_at timestamptz,
  delivered_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (total_minor = subtotal_minor - discount_minor + delivery_fee_minor + service_fee_minor),
  check (discount_minor <= subtotal_minor)
);
create index orders_customer_date_idx on public.orders(customer_id, created_at desc);
create index orders_restaurant_status_idx on public.orders(restaurant_id, status, created_at desc);
create index orders_status_date_idx on public.orders(status, created_at);
create index orders_delivery_location_gix on public.orders using gist(delivery_location);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  product_id uuid references public.products(id) on delete set null,
  product_name_snapshot text not null,
  unit_price_minor bigint not null check (unit_price_minor >= 0),
  quantity integer not null check (quantity between 1 and 100),
  line_total_minor bigint not null check (line_total_minor >= 0),
  selected_options jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
create index order_items_order_idx on public.order_items(order_id);

create table public.order_status_history (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders(id) on delete restrict,
  old_status text,
  new_status text not null,
  changed_by uuid references public.profiles(id) on delete set null,
  note text,
  created_at timestamptz not null default now()
);
create index order_status_history_order_idx on public.order_status_history(order_id, created_at);

create table public.delivery_assignments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  driver_id uuid not null references public.drivers(id) on delete restrict,
  status text not null default 'offered' check (status in ('offered','accepted','rejected','expired','cancelled','completed')),
  offered_at timestamptz not null default now(),
  response_deadline timestamptz,
  responded_at timestamptz,
  assigned_at timestamptz,
  completed_at timestamptz,
  dispatch_rank integer,
  dispatch_metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index delivery_assignments_order_idx on public.delivery_assignments(order_id, created_at desc);
create index delivery_assignments_driver_status_idx on public.delivery_assignments(driver_id, status, created_at desc);
create unique index delivery_assignments_one_active_per_order
  on public.delivery_assignments(order_id) where status in ('offered','accepted');

create table public.driver_locations (
  id bigint generated always as identity primary key,
  driver_id uuid not null references public.drivers(id) on delete cascade,
  location extensions.geography(Point,4326) not null,
  accuracy_meters real,
  heading_degrees real,
  speed_mps real,
  recorded_at timestamptz not null default now(),
  received_at timestamptz not null default now(),
  check (accuracy_meters is null or accuracy_meters >= 0),
  check (heading_degrees is null or (heading_degrees >= 0 and heading_degrees < 360)),
  check (speed_mps is null or speed_mps >= 0)
);
create index driver_locations_driver_time_idx on public.driver_locations(driver_id, recorded_at desc);
create index driver_locations_location_gix on public.driver_locations using gist(location);

create table public.financial_transactions (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.orders(id) on delete restrict,
  restaurant_id uuid references public.restaurants(id) on delete restrict,
  driver_id uuid references public.drivers(id) on delete restrict,
  transaction_type text not null check (transaction_type in ('customer_payment','delivery_fee','service_fee','restaurant_commission','driver_payout','refund','adjustment')),
  direction text not null check (direction in ('credit','debit')),
  amount_minor bigint not null check (amount_minor > 0),
  currency_code char(3) not null default 'SYP',
  description text,
  reference text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index financial_transactions_order_idx on public.financial_transactions(order_id);
create index financial_transactions_restaurant_idx on public.financial_transactions(restaurant_id, created_at desc);
create index financial_transactions_driver_idx on public.financial_transactions(driver_id, created_at desc);

create table public.driver_settlements (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.drivers(id) on delete restrict,
  period_start date not null,
  period_end date not null,
  amount_minor bigint not null,
  status text not null default 'pending' check (status in ('pending','approved','paid','cancelled')),
  paid_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (period_end >= period_start)
);
create table public.restaurant_settlements (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete restrict,
  period_start date not null,
  period_end date not null,
  gross_sales_minor bigint not null default 0,
  commission_minor bigint not null default 0,
  adjustments_minor bigint not null default 0,
  net_payable_minor bigint not null,
  status text not null default 'pending' check (status in ('pending','approved','paid','cancelled')),
  paid_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (period_end >= period_start)
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  channel text not null check (channel in ('in_app','push','sms','email')),
  title text not null,
  body text not null,
  data jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_date_idx on public.notifications(user_id, created_at desc);

create table public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  opened_by uuid not null references public.profiles(id) on delete restrict,
  order_id uuid references public.orders(id) on delete set null,
  subject text not null,
  description text not null,
  status text not null default 'open' check (status in ('open','in_progress','resolved','closed')),
  assigned_to uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_user_id uuid references public.profiles(id) on delete set null,
  action text not null,
  entity_table text not null,
  entity_id text,
  before_data jsonb,
  after_data jsonb,
  ip_region text,
  created_at timestamptz not null default now()
);
create index audit_logs_entity_idx on public.audit_logs(entity_table, entity_id, created_at desc);
create index audit_logs_actor_idx on public.audit_logs(actor_user_id, created_at desc);

-- Keep updated_at consistent for mutable records.
do $$
declare t text;
begin
  foreach t in array array['profiles','customer_addresses','driver_applications','vehicles','drivers','delivery_zones','restaurants','restaurant_qr_codes','categories','products','pricing_rules','orders','support_tickets'] loop
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', 'trg_' || t || '_updated_at', t);
  end loop;
end $$;

-- Record status changes centrally. This is an audit aid, not a substitute for controlled status RPCs.
create or replace function public.log_order_status_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.order_status_history(order_id, old_status, new_status, changed_by)
    values (new.id, null, new.status, auth.uid());
  elsif new.status is distinct from old.status then
    insert into public.order_status_history(order_id, old_status, new_status, changed_by)
    values (new.id, old.status, new.status, auth.uid());
  end if;
  return new;
end;
$$;
create trigger trg_orders_status_history after insert or update of status on public.orders
for each row execute function public.log_order_status_change();

comment on table public.financial_transactions is 'Append-only financial ledger. Corrections should be new adjustment transactions, not edits or deletes.';
comment on table public.driver_locations is 'Location history; expose only to the driver, authorized operations staff, and the customer with an active related delivery.';
comment on column public.orders.total_minor is 'Total in whole Syrian pounds (SYP); legacy column name retained for compatibility.';
