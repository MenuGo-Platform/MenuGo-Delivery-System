-- Align the previously recorded payout-table migration with its prerequisite order.
-- The live table already existed before the payout RPC migration; this repairs only
-- migration metadata and does not modify application data or table definitions.
begin;

delete from supabase_migrations.schema_migrations
where version = '20261227214336'
  and name = 'driver_payout_requests_base';

insert into supabase_migrations.schema_migrations(version, name)
values ('20261226181000', 'driver_payout_requests_base')
on conflict (version) do update set name = excluded.name;

commit;
