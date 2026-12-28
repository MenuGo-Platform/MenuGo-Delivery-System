-- Driver registration: add the governorate master list and persist the selected value.
create table if not exists public.governorates (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name_ar text not null unique,
  name_en text not null,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.governorates (slug, name_ar, name_en, sort_order)
values
  ('damascus', 'دمشق', 'Damascus', 1),
  ('rif-dimashq', 'ريف دمشق', 'Rif Dimashq', 2),
  ('aleppo', 'حلب', 'Aleppo', 3),
  ('homs', 'حمص', 'Homs', 4),
  ('hama', 'حماة', 'Hama', 5),
  ('latakia', 'اللاذقية', 'Latakia', 6),
  ('tartus', 'طرطوس', 'Tartus', 7),
  ('idlib', 'إدلب', 'Idlib', 8),
  ('raqqa', 'الرقة', 'Raqqa', 9),
  ('deir-ez-zor', 'دير الزور', 'Deir ez-Zor', 10),
  ('hasakah', 'الحسكة', 'Al-Hasakah', 11),
  ('daraa', 'درعا', 'Daraa', 12),
  ('suweida', 'السويداء', 'As-Suwayda', 13),
  ('quneitra', 'القنيطرة', 'Quneitra', 14)
on conflict (slug) do update
set name_ar = excluded.name_ar, name_en = excluded.name_en, sort_order = excluded.sort_order;

alter table public.driver_applications
  add column if not exists governorate text;

create index if not exists driver_applications_governorate_idx
  on public.driver_applications (governorate);

alter table public.governorates enable row level security;
revoke all on table public.governorates from anon, authenticated;
grant select on table public.governorates to anon, authenticated;

drop policy if exists "Anyone can read active governorates" on public.governorates;
create policy "Anyone can read active governorates"
  on public.governorates for select
  to anon, authenticated
  using (is_active = true);
