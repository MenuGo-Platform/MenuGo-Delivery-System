-- Deliver every in-app notification for an active driver to the driver's registered
-- Expo device(s), independently of the global admin Push channel verification gate.
-- Admin channel verification remains unchanged for non-driver notifications.

create or replace function public.enqueue_driver_background_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.channel <> 'in_app' then return new; end if;

  if not exists (
    select 1 from public.drivers d
    where d.user_id = new.user_id
      and d.approval_status = 'approved'
      and d.employment_status = 'active'
  ) then return new; end if;

  if not exists (
    select 1 from public.device_push_tokens t
    where t.user_id = new.user_id and t.is_active
  ) then return new; end if;

  insert into public.notifications(
    user_id, channel, title, body, data, event_key,
    delivery_status, provider, next_attempt_at
  )
  values (
    new.user_id, 'push', left(new.title, 160), left(new.body, 1200),
    coalesce(new.data, '{}'::jsonb) || jsonb_build_object(
      'driver_push_delivery', true,
      'source_notification_id', new.id
    ),
    coalesce(new.event_key, 'driver_notification:' || new.id::text),
    'queued', 'expo', now()
  )
  on conflict (user_id, channel, event_key) where event_key is not null do nothing;

  return new;
end;
$$;

drop trigger if exists trg_enqueue_driver_background_push on public.notifications;
create trigger trg_enqueue_driver_background_push
after insert on public.notifications
for each row execute function public.enqueue_driver_background_push();

-- The queue still requires a real active Expo token. Only driver-marked Push
-- rows bypass the global admin-channel verification and per-channel opt-in gate.
do $migration$
declare
  v_definition text;
begin
  select pg_get_functiondef('public.claim_notification_deliveries(integer)'::regprocedure)
    into v_definition;

  if position('driver_push_delivery' in v_definition) = 0 then
    v_definition := replace(
      v_definition,
      $old$and ((s.is_enabled and s.integration_status='verified')$old$,
      $new$and ((s.is_enabled and s.integration_status='verified') or (n.channel='push' and n.data->>'driver_push_delivery'='true')$new$
    );
    v_definition := replace(
      v_definition,
      $old$or (coalesce(n.data->>'is_test','false')<>'true' and not exists($old$,
      $new$or (coalesce(n.data->>'is_test','false')<>'true' and coalesce(n.data->>'driver_push_delivery','false')<>'true' and not exists($new$
    );
    v_definition := replace(
      v_definition,
      $old$and (n.data->>'is_test'='true' or exists($old$,
      $new$and (n.data->>'is_test'='true' or n.data->>'driver_push_delivery'='true' or exists($new$
    );
    if position('driver_push_delivery' in v_definition) = 0 then
      raise exception 'Could not safely patch claim_notification_deliveries';
    end if;
    execute v_definition;
  end if;
end;
$migration$;

comment on function public.enqueue_driver_background_push() is
  'Queues Expo background pushes for active drivers from every in-app notification without requiring the global admin push channel to be verified.';
