-- Session 25: configurable platform revenue sources and revenue source reporting.
-- All monetary amounts are whole Syrian pounds (SYP).

alter table public.restaurants
  add column if not exists commission_is_custom boolean not null default false;

create table if not exists public.platform_revenue_settings (
  singleton boolean primary key default true check (singleton),
  default_restaurant_commission_basis_points integer not null default 1000
    check (default_restaurant_commission_basis_points between 0 and 10000),
  restaurant_subscriptions_enabled boolean not null default false,
  promotions_enabled boolean not null default false,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.platform_revenue_settings(singleton)
values (true) on conflict (singleton) do nothing;

create table if not exists public.platform_revenue_settings_audit (
  id bigint generated always as identity primary key,
  old_settings jsonb not null,
  new_settings jsonb not null,
  changed_by uuid references public.profiles(id) on delete set null,
  changed_at timestamptz not null default now()
);

-- Preserve any pre-existing non-default restaurant rate as a custom rate.
-- The initial schema default was 1000 basis points (10%); do not overwrite other values.
update public.restaurants set commission_is_custom=true where commission_basis_points <> 1000;

-- Keep current restaurant-specific rates. The global default is applied only to restaurants
-- that have not been explicitly marked as having a custom commission.
update public.restaurants r
set commission_basis_points = s.default_restaurant_commission_basis_points
from public.platform_revenue_settings s
where s.singleton and not r.commission_is_custom;

alter table public.platform_revenue_settings enable row level security;
alter table public.platform_revenue_settings_audit enable row level security;
revoke all on public.platform_revenue_settings from anon, authenticated;
revoke all on public.platform_revenue_settings_audit from anon, authenticated;

create or replace function public.admin_get_revenue_settings()
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_settings public.platform_revenue_settings%rowtype;
begin
  if not (public.has_role('owner') or public.has_role('admin') or public.has_role('accountant')) then
    raise exception 'غير مصرح بعرض إعدادات الإيرادات' using errcode='42501';
  end if;
  select * into v_settings from public.platform_revenue_settings where singleton;
  return jsonb_build_object(
    'default_restaurant_commission_basis_points',v_settings.default_restaurant_commission_basis_points,
    'restaurant_subscriptions_enabled',v_settings.restaurant_subscriptions_enabled,
    'promotions_enabled',v_settings.promotions_enabled,
    'updated_at',v_settings.updated_at,
    'audit',(select coalesce(jsonb_agg(jsonb_build_object(
      'id',a.id,'old_settings',a.old_settings,'new_settings',a.new_settings,
      'changed_at',a.changed_at,'actor_name',p.full_name
    ) order by a.changed_at desc),'[]'::jsonb)
      from (select * from public.platform_revenue_settings_audit order by changed_at desc limit 30) a
      left join public.profiles p on p.id=a.changed_by)
  );
end;
$$;
revoke all on function public.admin_get_revenue_settings() from public, anon;
grant execute on function public.admin_get_revenue_settings() to authenticated;

create or replace function public.admin_update_revenue_settings(
  p_default_commission_basis_points integer,
  p_restaurant_subscriptions_enabled boolean,
  p_promotions_enabled boolean
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_old jsonb; v_new jsonb;
begin
  if not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'يلزم حساب المالك أو المدير لتعديل مصادر الدخل' using errcode='42501';
  end if;
  if p_default_commission_basis_points is null or p_default_commission_basis_points not between 0 and 10000
    or p_restaurant_subscriptions_enabled is null or p_promotions_enabled is null then
    raise exception 'إعدادات الإيرادات غير صالحة' using errcode='22023';
  end if;
  select to_jsonb(s) - 'updated_by' into v_old from public.platform_revenue_settings s where singleton for update;
  update public.platform_revenue_settings set
    default_restaurant_commission_basis_points=p_default_commission_basis_points,
    restaurant_subscriptions_enabled=p_restaurant_subscriptions_enabled,
    promotions_enabled=p_promotions_enabled,
    updated_by=auth.uid(),updated_at=now()
  where singleton;
  update public.restaurants set commission_basis_points=p_default_commission_basis_points
    where not commission_is_custom;
  select to_jsonb(s) - 'updated_by' into v_new from public.platform_revenue_settings s where singleton;
  insert into public.platform_revenue_settings_audit(old_settings,new_settings,changed_by)
    values(coalesce(v_old,'{}'::jsonb),coalesce(v_new,'{}'::jsonb),auth.uid());
end;
$$;
revoke all on function public.admin_update_revenue_settings(integer,boolean,boolean) from public, anon;
grant execute on function public.admin_update_revenue_settings(integer,boolean,boolean) to authenticated;

-- Revenue is reported separately by source and order channel. Only delivered, non-cancelled
-- orders are counted as realized operational revenue; historical orders remain untouched.
create or replace function public.admin_get_revenue_summary(p_from timestamptz default null,p_to timestamptz default null)
returns table(
  order_channel text,
  fulfillment_type text,
  delivered_orders bigint,
  restaurant_commission_syp bigint,
  delivery_fees_syp bigint,
  service_fees_syp bigint,
  company_revenue_syp bigint
)
language plpgsql security definer set search_path = ''
as $$
begin
  if not (public.has_role('owner') or public.has_role('admin') or public.has_role('accountant')) then
    raise exception 'غير مصرح بعرض تقرير الإيرادات' using errcode='42501';
  end if;
  return query
  select coalesce(o.order_channel,'platform'),coalesce(o.fulfillment_type,'delivery'),count(*)::bigint,
    coalesce(sum(o.restaurant_commission_minor),0)::bigint,
    coalesce(sum(case when o.fulfillment_type='delivery' then o.delivery_fee_minor else 0 end),0)::bigint,
    coalesce(sum(o.service_fee_minor),0)::bigint,
    coalesce(sum(o.restaurant_commission_minor +
      case when o.fulfillment_type='delivery' then o.delivery_fee_minor else 0 end + o.service_fee_minor),0)::bigint
  from public.orders o
  where o.status='delivered'
    and (p_from is null or o.delivered_at >= p_from)
    and (p_to is null or o.delivered_at < p_to)
  group by coalesce(o.order_channel,'platform'),coalesce(o.fulfillment_type,'delivery')
  order by 1,2;
end;
$$;
revoke all on function public.admin_get_revenue_summary(timestamptz,timestamptz) from public, anon;
grant execute on function public.admin_get_revenue_summary(timestamptz,timestamptz) to authenticated;

comment on table public.platform_revenue_settings is 'Owner/admin controlled platform revenue settings. Subscription and promotion switches prepare future revenue modules; they do not bill users in this session.';
comment on column public.restaurants.commission_is_custom is 'When true, global default commission changes do not overwrite this restaurant rate.';

create or replace function public.apply_default_restaurant_commission()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not new.commission_is_custom then
    select s.default_restaurant_commission_basis_points into new.commission_basis_points
    from public.platform_revenue_settings s where s.singleton;
  end if;
  return new;
end;
$$;
drop trigger if exists restaurants_apply_default_commission on public.restaurants;
create trigger restaurants_apply_default_commission
before insert on public.restaurants
for each row execute function public.apply_default_restaurant_commission();

create or replace function public.admin_get_restaurant_commissions()
returns table(restaurant_id uuid,restaurant_name text,commission_basis_points integer,commission_is_custom boolean)
language plpgsql security definer set search_path = ''
as $$
begin
  if not (public.has_role('owner') or public.has_role('admin') or public.has_role('accountant')) then
    raise exception 'غير مصرح بعرض عمولات المطاعم' using errcode='42501';
  end if;
  return query select r.id,r.name,r.commission_basis_points,r.commission_is_custom
    from public.restaurants r order by r.name;
end;
$$;
revoke all on function public.admin_get_restaurant_commissions() from public, anon;
grant execute on function public.admin_get_restaurant_commissions() to authenticated;

create table if not exists public.restaurant_commission_audit (
  id bigint generated always as identity primary key,
  restaurant_id uuid not null references public.restaurants(id) on delete restrict,
  old_commission_basis_points integer not null,
  new_commission_basis_points integer not null,
  old_is_custom boolean not null,
  new_is_custom boolean not null,
  changed_by uuid references public.profiles(id) on delete set null,
  changed_at timestamptz not null default now()
);
alter table public.restaurant_commission_audit enable row level security;
revoke all on public.restaurant_commission_audit from anon, authenticated;

create or replace function public.admin_set_restaurant_commission(
  p_restaurant_id uuid,p_commission_basis_points integer,p_is_custom boolean
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_default integer; v_old_rate integer; v_old_custom boolean; v_new_rate integer;
begin
  if not (public.has_role('owner') or public.has_role('admin')) then
    raise exception 'يلزم حساب المالك أو المدير لتعديل عمولة المطعم' using errcode='42501';
  end if;
  if p_restaurant_id is null or p_commission_basis_points is null
    or p_commission_basis_points not between 0 and 10000 or p_is_custom is null then
    raise exception 'بيانات عمولة المطعم غير صالحة' using errcode='22023';
  end if;
  select default_restaurant_commission_basis_points into v_default
    from public.platform_revenue_settings where singleton;
  select commission_basis_points,commission_is_custom into v_old_rate,v_old_custom
    from public.restaurants where id=p_restaurant_id for update;
  if not found then raise exception 'المطعم غير موجود' using errcode='P0002'; end if;
  v_new_rate := case when p_is_custom then p_commission_basis_points else v_default end;
  update public.restaurants set commission_is_custom=p_is_custom,
    commission_basis_points=v_new_rate,updated_at=now()
  where id=p_restaurant_id;
  insert into public.restaurant_commission_audit(
    restaurant_id,old_commission_basis_points,new_commission_basis_points,
    old_is_custom,new_is_custom,changed_by
  ) values(p_restaurant_id,v_old_rate,v_new_rate,v_old_custom,p_is_custom,auth.uid());
end;
$$;
revoke all on function public.admin_set_restaurant_commission(uuid,integer,boolean) from public, anon;
grant execute on function public.admin_set_restaurant_commission(uuid,integer,boolean) to authenticated;
