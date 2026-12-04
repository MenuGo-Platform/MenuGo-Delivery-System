-- Session 34: security hardening, append-only audit history, and deny-by-default RLS.
-- No business data is deleted or rewritten by this migration.

-- Defense in depth: enable RLS on every ordinary/partitioned table currently in public.
-- Tables without a matching policy become inaccessible to API roles by default.
-- Do not FORCE RLS here: trusted SECURITY DEFINER RPCs and the service role need
-- their existing owner/BYPASSRLS semantics. Review each policy separately instead.
do $$
declare
  v_table record;
begin
  for v_table in
    select n.nspname as schema_name, c.relname as table_name
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r','p')
      and not c.relrowsecurity
  loop
    execute format('alter table %I.%I enable row level security', v_table.schema_name, v_table.table_name);
  end loop;
end;
$$;

comment on function public.has_role(text) is
  'Checks whether the signed-in active profile has the requested role. Authorization must still be enforced by RLS/RPCs.';

-- Append-only event/history rows are protected both by table grants and database triggers.
-- SECURITY DEFINER functions/triggers owned by the database owner continue to append rows.
create or replace function public.prevent_append_only_history_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'هذا سجل تاريخي؛ لا يسمح بتعديله أو حذفه أو تفريغه. أنشئ قيداً أو حدثاً تصحيحياً جديداً.'
    using errcode = '55000';
end;
$$;

-- Some history tables already have their own immutability trigger. The following list
-- contains the append-only tables that did not previously have a database-level guard.
do $$
declare
  v_table text;
  v_tables text[] := array[
    'audit_logs',
    'order_status_history',
    'driver_status_history',
    'order_note_history',
    'delivery_operations_events',
    'direct_delivery_events',
    'phone_order_events',
    'whatsapp_order_events',
    'system_setting_audit',
    'platform_revenue_settings_audit',
    'restaurant_commission_audit',
    'qr_scan_events'
  ];
begin
  foreach v_table in array v_tables loop
    if to_regclass(format('public.%I', v_table)) is not null then
      execute format(
        'revoke insert, update, delete, truncate on table public.%I from public, anon, authenticated',
        v_table
      );
      execute format('drop trigger if exists %I on public.%I', 'trg_' || v_table || '_append_only_rows', v_table);
      execute format(
        'create trigger %I before update or delete on public.%I for each row execute function public.prevent_append_only_history_mutation()',
        'trg_' || v_table || '_append_only_rows', v_table
      );
      execute format('drop trigger if exists %I on public.%I', 'trg_' || v_table || '_append_only_truncate', v_table);
      execute format(
        'create trigger %I before truncate on public.%I for each statement execute function public.prevent_append_only_history_mutation()',
        'trg_' || v_table || '_append_only_truncate', v_table
      );
    end if;
  end loop;
end;
$$;

-- support_ticket_events already had a dedicated immutable-row trigger; explicitly
-- remove direct client DML/TRUNCATE privileges as an additional grant-level guard.
revoke insert, update, delete, truncate on public.support_ticket_events from public, anon, authenticated;

-- Prevent client-side writes to WhatsApp activity history. Writes continue through
-- the existing SECURITY DEFINER order workflow functions.
revoke insert, update, delete, truncate on public.whatsapp_order_events from public, anon, authenticated;

-- Explicitly retain authenticated read access only where existing RLS policies scope it.
-- This does not add any new SELECT policy or widen the current visibility rules.
grant select on public.audit_logs,
  public.order_status_history,
  public.driver_status_history,
  public.order_note_history,
  public.delivery_operations_events,
  public.direct_delivery_events,
  public.phone_order_events,
  public.whatsapp_order_events,
  public.support_ticket_events,
  public.qr_scan_events
to authenticated;

comment on function public.prevent_append_only_history_mutation() is
  'Database trigger guard for append-only audit, operational, QR and order history tables.';
