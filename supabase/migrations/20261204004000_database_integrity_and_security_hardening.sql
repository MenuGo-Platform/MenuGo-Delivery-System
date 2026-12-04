-- Session 40: database integrity, queue boundary validation, and append-only hardening.
-- This migration is additive and preserves existing business records and function contracts.
-- Apply after Session 39. It is intentionally separate from earlier migrations.

create or replace function public.worker_expand_advertising_campaigns(p_campaign_limit integer default 5,p_batch_size integer default 200)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_campaign public.advertising_campaigns%rowtype;
  v_user record;
  v_recipient_id uuid;
  v_notification_id uuid;
  v_added integer := 0;
  v_processed integer := 0;
  v_campaigns integer := 0;
  v_push_added integer;
  v_has_push boolean;
  v_has_web boolean;
  v_has_expo boolean;
  v_push_count integer;
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
  if p_campaign_limit is null or p_campaign_limit not between 1 and 20
     or p_batch_size is null or p_batch_size not between 1 and 1000 then
    raise exception 'Batch bounds are invalid' using errcode='22023';
  end if;
  for v_campaign in
    select * from public.advertising_campaigns c
    where c.status in ('scheduled','queued','sending') and coalesce(c.scheduled_at,now())<=now()
    order by c.scheduled_at nulls first,c.created_at
    for update skip locked limit p_campaign_limit
  loop
    v_campaigns:=v_campaigns+1;
    v_campaign.started_at := coalesce(v_campaign.started_at,now());
    update public.advertising_campaigns set status='sending',started_at=v_campaign.started_at,updated_at=now()
      where id=v_campaign.id;
    for v_user in
      select c.id as user_id from public.customers c
      join public.profiles p on p.id=c.id and p.is_active
      where c.created_at<=v_campaign.started_at
        and not exists(select 1 from public.advertising_campaign_recipients r where r.campaign_id=v_campaign.id and r.user_id=c.id)
        and (v_campaign.audience='all_customers'
          or (v_campaign.audience='customers_with_orders' and exists(select 1 from public.orders o where o.customer_id=c.id and o.created_at<=v_campaign.started_at))
          or (v_campaign.audience='customers_without_orders' and not exists(select 1 from public.orders o where o.customer_id=c.id and o.created_at<=v_campaign.started_at)))
      order by c.id limit p_batch_size
    loop
      v_recipient_id:=null; v_notification_id:=null;
      insert into public.advertising_campaign_recipients(campaign_id,user_id,push_status)
      values(v_campaign.id,v_user.user_id,case when v_campaign.send_push then 'skipped' else 'not_requested' end)
      on conflict(campaign_id,user_id) do nothing returning id into v_recipient_id;
      if v_recipient_id is null then continue; end if;
      insert into public.notifications(user_id,channel,title,body,data,event_key)
      values(v_user.user_id,'in_app',v_campaign.title,v_campaign.body,
        jsonb_build_object('notification_type','marketing_campaign','campaign_id',v_campaign.id,
          'image_url',v_campaign.image_url,'action_url',v_campaign.action_url,'action_label',v_campaign.action_label),
        'advertising_campaign:'||v_campaign.id::text||':'||v_user.user_id::text)
      returning id into v_notification_id;
      update public.advertising_campaign_recipients set in_app_notification_id=v_notification_id
        where id=v_recipient_id;
      v_added:=v_added+1;
      if v_campaign.send_push then
        select coalesce(pref.enabled,false) into v_has_push from (select 1) seed
        left join public.user_notification_preferences pref on pref.user_id=v_user.user_id and pref.channel='push';
        select exists(select 1 from public.web_push_subscriptions s where s.user_id=v_user.user_id and s.is_active),
          exists(select 1 from public.device_push_tokens t where t.user_id=v_user.user_id and t.is_active)
          into v_has_web,v_has_expo;
        select count(distinct d.campaign_id) into v_push_count from public.advertising_push_deliveries d
          where d.user_id=v_user.user_id and d.created_at>now()-interval '24 hours'
            and d.status in ('queued','sent','failed');
        v_push_added:=0;
        if coalesce(v_has_push,false) and v_push_count<3 then
          if v_has_web then
            insert into public.advertising_push_deliveries(campaign_id,user_id,transport)
            values(v_campaign.id,v_user.user_id,'web_push') on conflict do nothing;
            if found then v_push_added:=v_push_added+1; end if;
          end if;
          if v_has_expo then
            insert into public.advertising_push_deliveries(campaign_id,user_id,transport)
            values(v_campaign.id,v_user.user_id,'expo') on conflict do nothing;
            if found then v_push_added:=v_push_added+1; end if;
          end if;
        end if;
        update public.advertising_campaign_recipients set push_status=case when v_push_added>0 then 'queued' else 'skipped' end
          where id=v_recipient_id;
      end if;
    end loop;
    if not exists(
      select 1 from public.customers c join public.profiles p on p.id=c.id and p.is_active
      where c.created_at<=v_campaign.started_at
        and not exists(select 1 from public.advertising_campaign_recipients r where r.campaign_id=v_campaign.id and r.user_id=c.id)
        and (v_campaign.audience='all_customers'
          or (v_campaign.audience='customers_with_orders' and exists(select 1 from public.orders o where o.customer_id=c.id and o.created_at<=v_campaign.started_at))
          or (v_campaign.audience='customers_without_orders' and not exists(select 1 from public.orders o where o.customer_id=c.id and o.created_at<=v_campaign.started_at)))
    ) then
      update public.advertising_campaigns set status='sent',sent_at=coalesce(sent_at,now()),updated_at=now()
        where id=v_campaign.id and status='sending';
    end if;
  end loop;
  return jsonb_build_object('campaigns_processed',v_campaigns,'recipients_added',v_added);
end;
$$;

revoke all on function public.worker_expand_advertising_campaigns(integer,integer) from public,anon,authenticated;
grant execute on function public.worker_expand_advertising_campaigns(integer,integer) to service_role;

create or replace function public.worker_claim_advertising_push_deliveries(p_limit integer default 50)
returns table(
  delivery_id uuid,campaign_id uuid,user_id uuid,transport text,title text,body text,
  image_url text,action_url text,attempt_number integer,web_push_subscriptions jsonb,expo_push_tokens text[]
)
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
  if p_limit is null or p_limit not between 1 and 100 then raise exception 'Batch size is invalid' using errcode='22023'; end if;
  -- Keep queued deliveries while a campaign is paused so the owner/admin can resume it.
  -- Only permanently cancel pending deliveries for campaigns that cannot be resumed.
  update public.advertising_push_deliveries d set status='skipped',last_error='campaign_cancelled',locked_at=null
    from public.advertising_campaigns c
    where c.id=d.campaign_id and c.status='cancelled' and d.status in ('queued','failed');
  update public.advertising_push_deliveries d set status='skipped',
    last_error='user_opted_out_or_push_subscription_unavailable',locked_at=null
  where d.status in ('queued','failed') and (
    not exists(select 1 from public.user_notification_preferences p where p.user_id=d.user_id and p.channel='push' and p.enabled)
    or (d.transport='web_push' and not exists(select 1 from public.web_push_subscriptions s where s.user_id=d.user_id and s.is_active))
    or (d.transport='expo' and not exists(select 1 from public.device_push_tokens t where t.user_id=d.user_id and t.is_active))
  );
  return query
  with due as (
    select d.id from public.advertising_push_deliveries d
    join public.advertising_campaigns c on c.id=d.campaign_id and c.status in ('sending','sent')
    where d.status in ('queued','failed') and d.attempts<5 and d.next_attempt_at<=now()
      and (d.locked_at is null or d.locked_at<now()-interval '5 minutes')
      and exists(select 1 from public.user_notification_preferences p where p.user_id=d.user_id and p.channel='push' and p.enabled)
      and ((d.transport='web_push' and exists(select 1 from public.web_push_subscriptions s where s.user_id=d.user_id and s.is_active))
        or (d.transport='expo' and exists(select 1 from public.device_push_tokens t where t.user_id=d.user_id and t.is_active)))
    order by d.created_at,d.id for update of d skip locked limit p_limit
  ), claimed as (
    update public.advertising_push_deliveries d set attempts=d.attempts+1,locked_at=now(),last_error=null
      from due where d.id=due.id
      returning d.id,d.campaign_id,d.user_id,d.transport,d.attempts
  )
  select cl.id,cl.campaign_id,cl.user_id,cl.transport,c.title,c.body,c.image_url,c.action_url,cl.attempts,
    coalesce((select jsonb_agg(jsonb_build_object('endpoint',s.endpoint,'p256dh',s.p256dh,'auth',s.auth_key))
      from public.web_push_subscriptions s where s.user_id=cl.user_id and s.is_active),'[]'::jsonb),
    coalesce((select array_agg(t.push_token) from public.device_push_tokens t where t.user_id=cl.user_id and t.is_active),'{}'::text[])
  from claimed cl join public.advertising_campaigns c on c.id=cl.campaign_id;
end;
$$;

revoke all on function public.worker_claim_advertising_push_deliveries(integer) from public,anon,authenticated;
grant execute on function public.worker_claim_advertising_push_deliveries(integer) to service_role;

create or replace function public.worker_complete_advertising_push_delivery(
  p_delivery_id uuid,p_outcome text,p_provider_message_id text default null,
  p_error_code text default null,p_retry_seconds integer default 60
)
returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.advertising_push_deliveries%rowtype; v_status text; v_next timestamptz;
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
  if p_outcome is null or p_outcome not in ('sent','failed','skipped')
     or p_retry_seconds is null or p_retry_seconds not between 10 and 3600 then
    raise exception 'Push delivery result invalid' using errcode='22023';
  end if;
  select * into v_row from public.advertising_push_deliveries where id=p_delivery_id for update;
  if not found then raise exception 'Push delivery not found' using errcode='P0002'; end if;
  if p_outcome='sent' then v_status:='sent'; v_next:=null;
  elsif p_outcome='skipped' then v_status:='skipped'; v_next:=null;
  elsif v_row.attempts>=5 then v_status:='failed'; v_next:=null;
  else v_status:='queued'; v_next:=now()+make_interval(secs=>p_retry_seconds); end if;
  update public.advertising_push_deliveries set status=v_status,
    provider_message_id=case when p_outcome='sent' then p_provider_message_id else provider_message_id end,
    last_error=case when p_outcome in ('failed','skipped') then left(coalesce(p_error_code,'push_delivery_failed'),160) else null end,
    sent_at=case when p_outcome='sent' then now() else sent_at end,
    next_attempt_at=coalesce(v_next,now()),locked_at=null where id=p_delivery_id;
  insert into public.advertising_push_attempts(delivery_id,attempt_number,outcome,provider_message_id,error_code)
  values(p_delivery_id,greatest(v_row.attempts,1),p_outcome,p_provider_message_id,
    case when p_outcome<>'sent' then left(coalesce(p_error_code,'push_delivery_failed'),120) else null end)
  on conflict(delivery_id,attempt_number) do nothing;
  update public.advertising_campaign_recipients r set push_status=case
    when exists(select 1 from public.advertising_push_deliveries d where d.campaign_id=v_row.campaign_id and d.user_id=v_row.user_id and d.status='queued') then 'queued'
    when exists(select 1 from public.advertising_push_deliveries d where d.campaign_id=v_row.campaign_id and d.user_id=v_row.user_id and d.status='sent') then 'sent'
    when exists(select 1 from public.advertising_push_deliveries d where d.campaign_id=v_row.campaign_id and d.user_id=v_row.user_id and d.status='failed') then 'failed'
    else 'skipped' end
  where r.campaign_id=v_row.campaign_id and r.user_id=v_row.user_id;
end;
$$;

revoke all on function public.worker_complete_advertising_push_delivery(uuid,text,text,text,integer) from public,anon,authenticated;
grant execute on function public.worker_complete_advertising_push_delivery(uuid,text,text,text,integer) to service_role;

create or replace function public.complete_notification_delivery(
  p_notification_id uuid,p_outcome text,p_provider text default null,
  p_provider_message_id text default null,p_error_code text default null,p_retry_seconds integer default 60
)
returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.notifications%rowtype; v_status text; v_next timestamptz;
begin
  if coalesce(auth.role(),'')<>'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  if p_outcome is null or p_outcome not in ('sent','failed','skipped')
     or p_retry_seconds is null or p_retry_seconds not between 10 and 3600 then
    raise exception 'Delivery result is invalid' using errcode='22023';
  end if;
  select * into v_row from public.notifications where id=p_notification_id for update;
  if not found then raise exception 'Notification not found' using errcode='P0002'; end if;
  if p_outcome='sent' then
    v_status:='sent'; v_next:=null;
  elsif p_outcome='skipped' then
    v_status:='skipped'; v_next:=null;
  elsif v_row.attempts>=5 then
    v_status:='failed'; v_next:=null;
  else
    v_status:='queued'; v_next:=now()+make_interval(secs=>p_retry_seconds);
  end if;
  update public.notifications set delivery_status=v_status,provider=coalesce(p_provider,provider),
    provider_message_id=case when p_outcome='sent' then p_provider_message_id else provider_message_id end,
    sent_at=case when p_outcome='sent' then now() else sent_at end,
    last_error=case when p_outcome in ('failed','skipped') then left(coalesce(p_error_code,'provider_delivery_failed'),250) else null end,
    failed_at=case when v_status='failed' then now() else null end,
    next_attempt_at=v_next,locked_at=null
  where id=p_notification_id;
  insert into public.notification_delivery_attempts(notification_id,attempt_number,outcome,provider,provider_message_id,error_code)
  values(p_notification_id,greatest(v_row.attempts,1),p_outcome,p_provider,p_provider_message_id,
    case when p_outcome='failed' then left(coalesce(p_error_code,'provider_delivery_failed'),120) else null end)
  on conflict(notification_id,attempt_number) do nothing;
end;
$$;

revoke all on function public.complete_notification_delivery(uuid,text,text,text,text,integer) from public,anon,authenticated;
grant execute on function public.complete_notification_delivery(uuid,text,text,text,text,integer) to service_role;

-- The legacy financial_transactions table is documented as append-only.
-- Keep reads governed by its existing RLS policy and remove direct client-side writes.
revoke insert, update, delete, truncate on public.financial_transactions from public, anon, authenticated;
grant select on public.financial_transactions to authenticated;

-- Rating rows, financial history, and provider-attempt logs are write-once records.
-- Trusted RPCs may INSERT; no client role may mutate or truncate them.
revoke insert, update, delete, truncate on public.driver_ratings,
  public.restaurant_ratings, public.delivery_experience_ratings,
  public.advertising_push_attempts, public.notification_delivery_attempts
from public, anon, authenticated;
grant select on public.driver_ratings, public.restaurant_ratings,
  public.delivery_experience_ratings, public.notification_delivery_attempts
to authenticated;

-- Add row-level immutability guards to append-only tables that previously relied
-- only on grants/RLS. Inserts remain supported for the existing trusted RPCs.
do $$
declare
  v_table text;
begin
  foreach v_table in array array[
    'financial_transactions',
    'driver_ratings',
    'restaurant_ratings',
    'delivery_experience_ratings',
    'advertising_push_attempts'
  ] loop
    if to_regclass(format('public.%I', v_table)) is not null then
      execute format('drop trigger if exists %I on public.%I', v_table || '_append_only_rows', v_table);
      execute format(
        'create trigger %I before update or delete on public.%I for each row execute function public.prevent_append_only_history_mutation()',
        v_table || '_append_only_rows', v_table
      );
    end if;
  end loop;
end;
$$;

-- Protect whole-table truncation. Tables that already have specialized UPDATE/DELETE
-- triggers retain them; the preceding block installs row guards where they were missing.
do $$
declare
  v_table text;
begin
  foreach v_table in array array[
    'financial_transactions',
    'financial_order_postings',
    'financial_account_entries',
    'order_payment_transactions',
    'company_expense_ledger',
    'support_ticket_events',
    'driver_ratings',
    'restaurant_ratings',
    'delivery_experience_ratings',
    'advertising_push_attempts',
    'notification_delivery_attempts'
  ] loop
    if to_regclass(format('public.%I', v_table)) is not null then
      execute format('drop trigger if exists %I on public.%I', v_table || '_append_only_truncate', v_table);
      execute format(
        'create trigger %I before truncate on public.%I for each statement execute function public.prevent_append_only_history_mutation()',
        v_table || '_append_only_truncate', v_table
      );
    end if;
  end loop;
end;
$$;

comment on function public.worker_complete_advertising_push_delivery(uuid,text,text,text,integer) is
  'Records campaign Push outcomes with bounded retries; terminal states keep next_attempt_at non-null and cannot be reclaimed.';
comment on table public.financial_transactions is
  'Legacy append-only financial ledger. Client roles have read access only where RLS allows; corrections must be new entries.';
