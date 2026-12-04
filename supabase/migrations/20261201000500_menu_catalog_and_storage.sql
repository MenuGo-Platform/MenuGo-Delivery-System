-- Session 05: catalogue integrity, public menu access and restaurant-owned image storage.
-- Monetary values remain whole Syrian pounds (SYP); legacy *_minor names are retained for compatibility.

-- A category must belong to the same restaurant as its product.
create or replace function public.validate_product_category_restaurant()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.category_id is not null and not exists (
    select 1 from public.categories c
    where c.id = new.category_id and c.restaurant_id = new.restaurant_id
  ) then
    raise exception 'Product category must belong to the same restaurant' using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists products_category_restaurant_guard on public.products;
create trigger products_category_restaurant_guard
before insert or update of restaurant_id, category_id on public.products
for each row execute function public.validate_product_category_restaurant();

-- Validate option selection rules and prevent impossible single-choice configurations.
alter table public.product_options
  drop constraint if exists product_options_selection_rules,
  add constraint product_options_selection_rules check (
    min_selections <= max_selections
    and (not is_required or min_selections >= 1)
    and (option_type <> 'single' or max_selections = 1)
  );
alter table public.product_option_values
  drop constraint if exists product_option_values_price_nonnegative,
  add constraint product_option_values_price_nonnegative check (price_delta_minor >= 0);

create unique index if not exists product_option_values_name_unique
  on public.product_option_values(option_id, lower(name));
create index if not exists categories_restaurant_sort_idx
  on public.categories(restaurant_id, is_active, sort_order, name);
create index if not exists products_category_sort_idx
  on public.products(category_id, is_available, sort_order);
create index if not exists product_options_product_sort_idx
  on public.product_options(product_id, sort_order);
create index if not exists product_option_values_option_sort_idx
  on public.product_option_values(option_id, is_available, sort_order);

-- A public image bucket is used for menu photos. Object paths start with restaurant UUID.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('restaurant-menu-images', 'restaurant-menu-images', true, 5242880,
        array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

 drop policy if exists restaurant_menu_images_public_read on storage.objects;
create policy restaurant_menu_images_public_read on storage.objects
for select to anon, authenticated
using (bucket_id = 'restaurant-menu-images');

drop policy if exists restaurant_menu_images_member_insert on storage.objects;
create policy restaurant_menu_images_member_insert on storage.objects
for insert to authenticated
with check (
  bucket_id = 'restaurant-menu-images'
  and array_length(storage.foldername(name), 1) >= 1
  and public.can_manage_restaurant((storage.foldername(name))[1]::uuid)
);

drop policy if exists restaurant_menu_images_member_update on storage.objects;
create policy restaurant_menu_images_member_update on storage.objects
for update to authenticated
using (
  bucket_id = 'restaurant-menu-images'
  and public.can_manage_restaurant((storage.foldername(name))[1]::uuid)
)
with check (
  bucket_id = 'restaurant-menu-images'
  and public.can_manage_restaurant((storage.foldername(name))[1]::uuid)
);

drop policy if exists restaurant_menu_images_member_delete on storage.objects;
create policy restaurant_menu_images_member_delete on storage.objects
for delete to authenticated
using (
  bucket_id = 'restaurant-menu-images'
  and public.can_manage_restaurant((storage.foldername(name))[1]::uuid)
);

comment on column public.products.price_minor is 'Whole Syrian pounds (SYP). Legacy column name retained; no fractional currency units are used.';
comment on column public.product_option_values.price_delta_minor is 'Whole Syrian pounds (SYP) added to the product price.';
comment on table public.categories is 'Restaurant menu categories; public reads are limited to active restaurants and active categories.';
comment on table public.products is 'Menu products; price_minor stores whole SYP and public reads are limited to available products in active restaurants.';
comment on table public.product_options is 'Selectable product add-ons/options with required and selection-count rules.';
comment on table public.product_option_values is 'Selectable option values; price_delta_minor stores a whole-SYP surcharge.';
