-- Add the action-based support RPC used by the current admin UI.
-- The legacy seven-argument overload is preserved for backward compatibility.
create or replace function public.support_update_ticket(
  p_ticket_id uuid,
  p_action text,
  p_message text default null,
  p_status text default null,
  p_assigned_to uuid default null,
  p_priority text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ticket public.support_tickets%rowtype;
  v_uid uuid := auth.uid();
  v_new_status text;
  v_event_type text;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if not public.is_support_staff() then raise exception 'لا تملك صلاحية معالجة الشكاوى' using errcode = '42501'; end if;
  select * into v_ticket from public.support_tickets where id=p_ticket_id for update;
  if not found then raise exception 'الشكوى غير موجودة' using errcode = 'P0002'; end if;

  if p_action in ('reply','internal_note','manager_intervention') then
    if length(trim(coalesce(p_message,'')))<2 or length(trim(p_message))>5000 then
      raise exception 'الرسالة مطلوبة (2 إلى 5000 حرف)' using errcode = '22023';
    end if;
    if p_action='manager_intervention' and not (public.has_role('owner') or public.has_role('admin') or public.has_role('operations')) then
      raise exception 'التدخل الإداري متاح للمالك والمدير والعمليات فقط' using errcode = '42501';
    end if;
    v_event_type := case p_action when 'reply' then 'support_reply' when 'internal_note' then 'internal_note' else 'manager_intervention' end;
    insert into public.support_ticket_events(ticket_id,actor_user_id,event_type,message,is_internal)
    values(p_ticket_id,v_uid,v_event_type,trim(p_message),p_action in ('internal_note','manager_intervention'));
    if p_action='reply' then
      insert into public.notifications(user_id,channel,title,body,data)
      values(v_ticket.opened_by,'in_app','رد من فريق الدعم',left(trim(p_message),240),jsonb_build_object('ticket_id',p_ticket_id));
    end if;
  elsif p_action='status' then
    if p_status is null or p_status not in ('open','in_progress','resolved','closed') then raise exception 'حالة الشكوى غير صحيحة' using errcode = '22023'; end if;
    if p_status='closed' and not (public.has_role('owner') or public.has_role('admin') or public.has_role('operations')) then
      raise exception 'إغلاق الشكوى نهائياً يتطلب صلاحية المدير أو العمليات' using errcode = '42501';
    end if;
    v_new_status := p_status;
    update public.support_tickets set status=v_new_status,
      resolved_at=case when v_new_status='resolved' then now() when v_new_status in ('open','in_progress') then null else resolved_at end,
      closed_at=case when v_new_status='closed' then now() when v_new_status<>'closed' then null else closed_at end,
      resolution_summary=case when v_new_status='resolved' and nullif(trim(coalesce(p_message,'')),'') is not null then trim(p_message) else resolution_summary end
    where id=p_ticket_id;
    insert into public.support_ticket_events(ticket_id,actor_user_id,event_type,message,old_status,new_status)
    values(p_ticket_id,v_uid,'status_changed',nullif(trim(coalesce(p_message,'')),''),v_ticket.status,v_new_status);
  elsif p_action='assign' then
    if p_assigned_to is not null and not exists (
      select 1 from public.profiles p where p.id=p_assigned_to and p.is_active
        and exists(select 1 from public.user_roles ur join public.roles r on r.id=ur.role_id
          where ur.user_id=p.id and r.code in ('owner','admin','operations','support'))
    ) then raise exception 'موظف الدعم المحدد غير نشط أو لا يملك صلاحية الدعم' using errcode = '22023'; end if;
    update public.support_tickets set assigned_to=p_assigned_to where id=p_ticket_id;
    insert into public.support_ticket_events(ticket_id,actor_user_id,event_type,message,old_assignee,new_assignee)
    values(p_ticket_id,v_uid,'assigned',nullif(trim(coalesce(p_message,'')),''),v_ticket.assigned_to,p_assigned_to);
    if p_assigned_to is not null and p_assigned_to is distinct from v_ticket.assigned_to then
      insert into public.notifications(user_id,channel,title,body,data)
      values(p_assigned_to,'in_app','تم تعيين شكوى لك',left(v_ticket.subject,240),jsonb_build_object('ticket_id',p_ticket_id));
    end if;
  elsif p_action='priority' then
    if p_priority is null or p_priority not in ('low','normal','high','urgent') then raise exception 'درجة الأولوية غير صحيحة' using errcode = '22023'; end if;
    update public.support_tickets set priority=p_priority where id=p_ticket_id;
    insert into public.support_ticket_events(ticket_id,actor_user_id,event_type,message)
    values(p_ticket_id,v_uid,'priority_changed',p_priority);
  else
    raise exception 'إجراء الشكوى غير معروف' using errcode = '22023';
  end if;

  update public.support_tickets set updated_at=now() where id=p_ticket_id;
  insert into public.audit_logs(actor_user_id,action,entity_table,entity_id,before_data,after_data)
  values(v_uid,'support_ticket_'||p_action,'support_tickets',p_ticket_id::text,
    jsonb_build_object('status',v_ticket.status,'priority',v_ticket.priority,'assigned_to',v_ticket.assigned_to),
    jsonb_build_object('action',p_action,'status',coalesce(p_status,v_ticket.status),
      'priority',case when p_action='priority' then p_priority else v_ticket.priority end,
      'assigned_to',case when p_action='assign' then p_assigned_to else v_ticket.assigned_to end));
end;
$$;

revoke all on function public.support_update_ticket(uuid,text,text,text,uuid,text) from public, anon;
grant execute on function public.support_update_ticket(uuid,text,text,text,uuid,text) to authenticated;
