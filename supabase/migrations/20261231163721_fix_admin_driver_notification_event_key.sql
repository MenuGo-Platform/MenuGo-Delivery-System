-- Give every administrator announcement a distinct event key.
-- The unique index on (user_id, channel, event_key) remains in place to
-- prevent duplicate delivery of the same event while allowing later messages.
create or replace function public.admin_send_driver_notification(
  p_title text,
  p_body text,
  p_target_user_id uuid default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sender uuid := auth.uid();
  v_count integer := 0;
  v_event_key text := 'admin_message:' || gen_random_uuid()::text;
begin
  if v_sender is null or not (
    public.has_role('owner') or public.has_role('admin') or public.has_role('operations')
  ) then
    raise exception 'غير مصرح لك بإرسال إشعارات للسائقين';
  end if;

  if p_title is null or length(btrim(p_title)) < 1 or length(btrim(p_title)) > 160 then
    raise exception 'عنوان الإشعار يجب أن يكون بين 1 و160 حرفاً';
  end if;
  if p_body is null or length(btrim(p_body)) < 1 or length(btrim(p_body)) > 1200 then
    raise exception 'نص الإشعار يجب أن يكون بين 1 و1200 حرف';
  end if;

  if p_target_user_id is not null and not exists (
    select 1 from public.drivers d
    where d.user_id = p_target_user_id
      and d.approval_status = 'approved'
      and d.employment_status = 'active'
  ) then
    raise exception 'السائق المحدد غير موجود أو غير نشط';
  end if;

  insert into public.notifications(
    user_id, channel, title, body, data, event_key, delivery_status, sent_at
  )
  select
    d.user_id,
    'in_app',
    btrim(p_title),
    btrim(p_body),
    jsonb_build_object(
      'sender_user_id', v_sender,
      'audience', case when p_target_user_id is null then 'all_drivers' else 'single_driver' end,
      'event_key', v_event_key
    ),
    v_event_key,
    'sent',
    now()
  from public.drivers d
  where d.approval_status = 'approved'
    and d.employment_status = 'active'
    and (p_target_user_id is null or d.user_id = p_target_user_id);

  get diagnostics v_count = row_count;
  if v_count = 0 then
    raise exception 'لم يتم العثور على سائقين نشطين لاستلام الإشعار';
  end if;
  return v_count;
end;
$$;

revoke all on function public.admin_send_driver_notification(text,text,uuid) from public, anon;
grant execute on function public.admin_send_driver_notification(text,text,uuid) to authenticated;
