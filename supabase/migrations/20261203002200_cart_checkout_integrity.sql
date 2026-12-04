-- Session 22: cart and checkout integrity safeguards.
-- Existing orders and historical order items are not rewritten or deleted.

create or replace function public.guard_order_item_checkout_integrity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order_restaurant_id uuid;
  v_product_restaurant_id uuid;
  v_product_available boolean;
begin
  if new.quantity is null or new.quantity < 1 or new.quantity > 100 then
    raise exception 'كمية المنتج يجب أن تكون بين 1 و100' using errcode = '22023';
  end if;
  if new.unit_price_minor < 0 or new.line_total_minor < 0
     or new.line_total_minor <> new.unit_price_minor * new.quantity then
    raise exception 'إجمالي سطر المنتج غير متطابق مع سعر الوحدة والكمية' using errcode = '22023';
  end if;

  -- Product-less order items are intentionally retained for phone/manual orders.
  if new.product_id is null then
    return new;
  end if;

  select o.restaurant_id into v_order_restaurant_id
  from public.orders o where o.id = new.order_id;
  if not found then
    raise exception 'الطلب المرتبط بعنصر السلة غير موجود' using errcode = '23503';
  end if;

  select p.restaurant_id, p.is_available
    into v_product_restaurant_id, v_product_available
  from public.products p where p.id = new.product_id;

  if not found then
    raise exception 'المنتج المحدد غير موجود' using errcode = '23503';
  end if;
  if v_order_restaurant_id is null or v_product_restaurant_id is distinct from v_order_restaurant_id then
    raise exception 'لا يمكن إضافة منتجات مطعم آخر إلى الطلب نفسه' using errcode = '23514';
  end if;
  if not v_product_available then
    raise exception 'المنتج لم يعد متاحاً' using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_order_item_checkout_integrity on public.order_items;
create trigger trg_guard_order_item_checkout_integrity
before insert or update of order_id, product_id, quantity, unit_price_minor, line_total_minor
on public.order_items
for each row execute function public.guard_order_item_checkout_integrity();

revoke all on function public.guard_order_item_checkout_integrity() from public, anon, authenticated;

comment on function public.guard_order_item_checkout_integrity() is
  'Session 22: guards new/updated order item rows against cross-restaurant products, unavailable products, invalid quantities and inconsistent line totals. Historical rows are not modified.';
