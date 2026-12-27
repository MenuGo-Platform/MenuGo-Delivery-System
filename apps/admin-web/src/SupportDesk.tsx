import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from './lib/supabase';

type TicketEvent = {
  id: number; event_type: string; message: string | null; actor_user_id: string | null;
  actor_name: string | null; old_status: string | null; new_status: string | null;
  old_assignee: string | null; new_assignee: string | null; is_internal: boolean; created_at: string;
};
type Ticket = {
  id: string; opened_by: string; order_id: string | null; order_number: number | null;
  subject: string; description: string; category: string; priority: string; status: string;
  assigned_to: string | null; assigned_name: string | null;
  restaurant_id: string | null; restaurant_name: string | null;
  driver_id: string | null; driver_name: string | null; driver_phone: string | null;
  customer_name: string; customer_phone: string | null; resolution_summary: string | null;
  created_at: string; updated_at: string; resolved_at: string | null; closed_at: string | null;
  events: TicketEvent[];
};
type Agent = { id: string; full_name: string; roles: string[] };
type RatingOverview = { restaurant: { count: number; average: number }; driver: { count: number; average: number }; delivery: { count: number; average: number }; recent: Array<{ kind: string; name: string; rating: number; comment: string | null; order_id: string; created_at: string }> };

const statusLabels: Record<string, string> = { open: 'مفتوحة', in_progress: 'قيد المعالجة', resolved: 'تم الحل', closed: 'مغلقة' };
const categoryLabels: Record<string, string> = { order_issue: 'مشكلة في الطلب', restaurant: 'المطعم', driver: 'السائق', delivery: 'التوصيل', payment: 'الدفع والتحصيل', other: 'أخرى' };
const priorityLabels: Record<string, string> = { low: 'منخفضة', normal: 'عادية', high: 'مرتفعة', urgent: 'عاجلة' };
const eventLabels: Record<string, string> = {
  ticket_created: 'إنشاء الشكوى', customer_reply: 'رد العميل', support_reply: 'رد الدعم',
  internal_note: 'ملاحظة داخلية', status_changed: 'تغيير الحالة', assigned: 'تعيين الموظف',
  priority_changed: 'تغيير الأولوية', manager_intervention: 'تدخل الإدارة', reopened: 'إعادة فتح الشكوى',
};

export default function SupportDesk() {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [ratingOverview, setRatingOverview] = useState<RatingOverview | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [reply, setReply] = useState('');
  const [internalNote, setInternalNote] = useState('');
  const [resolution, setResolution] = useState('');
  const [assignee, setAssignee] = useState('');
  const [priority, setPriority] = useState('normal');
  const [managerAccess, setManagerAccess] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    const filter = statusFilter === 'all' ? undefined : statusFilter;
    const [queue, agentRows, ratingRows] = await Promise.all([
      supabase.rpc('support_get_ticket_queue', { p_status: filter, p_limit: 200 }),
      supabase.rpc('support_get_agents'),
      supabase.rpc('support_get_rating_overview'),
    ]);
    setLoading(false);
    if (queue.error) { setError(`تعذر تحميل صندوق الدعم: ${queue.error.message}`); return; }
    if (agentRows.error) { setError(`تعذر تحميل موظفي الدعم: ${agentRows.error.message}`); return; }
    const rows = Array.isArray(queue.data) ? queue.data as Ticket[] : [];
    setTickets(rows);
    setAgents(Array.isArray(agentRows.data) ? agentRows.data as Agent[] : []);
    if (!ratingRows.error && ratingRows.data) setRatingOverview(ratingRows.data as RatingOverview);
    setSelectedId(current => current && rows.some(row => row.id === current) ? current : (rows[0]?.id ?? ''));
    setError('');
  }, [statusFilter]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    let active = true;
    const check = async () => {
      if (!supabase) return;
      const [owner, admin, operations] = await Promise.all([
        supabase.rpc('has_role', { role_code: 'owner' }),
        supabase.rpc('has_role', { role_code: 'admin' }),
        supabase.rpc('has_role', { role_code: 'operations' }),
      ]);
      if (active) setManagerAccess(Boolean(owner.data || admin.data || operations.data));
    };
    void check();
    const timer = window.setInterval(() => { void load(); }, 30000);
    return () => { active = false; window.clearInterval(timer); };
  }, [load]);

  const visible = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    if (!needle) return tickets;
    return tickets.filter(ticket => `${ticket.subject} ${ticket.customer_name} ${ticket.customer_phone ?? ''} ${ticket.order_number ?? ''} ${ticket.restaurant_name ?? ''} ${ticket.driver_name ?? ''}`.toLocaleLowerCase().includes(needle));
  }, [tickets, search]);
  const selected = tickets.find(ticket => ticket.id === selectedId) ?? null;

  useEffect(() => {
    setReply(''); setInternalNote(''); setResolution(''); setAssignee(selected?.assigned_to ?? '');
    setPriority(selected?.priority ?? 'normal');
  }, [selectedId]);

  async function updateTicket(action: 'status' | 'assign' | 'priority' | 'reply' | 'internal_note' | 'manager_intervention', extras: Record<string, unknown> = {}) {
    if (!supabase || !selected) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const isInternal = action === 'internal_note' || action === 'manager_intervention';
      const isPublicReply = action === 'reply';
      const isResolution = extras.status === 'resolved' && typeof extras.resolutionSummary === 'string';
      const { error: rpcError } = await supabase.rpc('support_update_ticket', {
        p_ticket_id: selected.id,
        p_message: isInternal || isPublicReply ? (typeof extras.message === 'string' ? extras.message : undefined) : undefined,
        p_status: typeof extras.status === 'string' ? extras.status : undefined,
        p_assigned_to: typeof extras.assignedTo === 'string' ? extras.assignedTo || undefined : undefined,
        p_priority: typeof extras.priority === 'string' ? extras.priority : undefined,
        p_is_internal: isInternal,
        p_resolution_summary: isResolution ? extras.resolutionSummary as string : undefined,
      });
      if (rpcError) {
        setError('تعذر حفظ الإجراء. تحقق من البيانات وحاول مرة أخرى.');
        return;
      }
      setNotice('تم حفظ الإجراء وإضافته إلى سجل معالجة الشكوى.');
      if (action === 'reply') setReply('');
      if (isInternal) setInternalNote('');
      if (isResolution) setResolution('');
      await load();
    } catch {
      setError('تعذر الاتصال بالخادم لحفظ الإجراء.');
    } finally {
      setBusy(false);
    }
  }

  return <section className="panel support-desk-panel">
    <div className="section-heading support-desk-heading">
      <div><p className="eyebrow">خدمة العملاء</p><h2>مركز الدعم والشكاوى</h2><p>متابعة البلاغات والردود والإجراءات مع سجل تاريخي موثق.</p></div>
      <button className="secondary" disabled={loading} onClick={() => void load()}>{loading ? 'جارٍ التحديث...' : 'تحديث الصندوق'}</button>
    </div>
    {error && <p className="danger-text" role="alert">{error}</p>}
    {notice && <p className="notice" role="status">{notice}</p>}
    <div className="support-metrics">
      {(['open','in_progress','resolved','closed'] as const).map(status => <article key={status}><small>{statusLabels[status]}</small><strong>{tickets.filter(ticket => ticket.status === status).length}</strong></article>)}
    </div>
    {ratingOverview && <div className="support-rating-overview">
      <div><small>تقييمات المطاعم</small><strong>{ratingOverview.restaurant.average}/5</strong><span>{ratingOverview.restaurant.count} تقييماً</span></div>
      <div><small>تقييمات السائقين</small><strong>{ratingOverview.driver.average}/5</strong><span>{ratingOverview.driver.count} تقييماً</span></div>
      <div><small>تجربة التوصيل</small><strong>{ratingOverview.delivery.average}/5</strong><span>{ratingOverview.delivery.count} تقييماً</span></div>
    </div>}
    <div className="support-toolbar">
      <label>الحالة<select value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option value="all">كل الشكاوى</option><option value="open">مفتوحة</option><option value="in_progress">قيد المعالجة</option><option value="resolved">تم الحل</option><option value="closed">مغلقة</option></select></label>
      <label>بحث<input value={search} onChange={event => setSearch(event.target.value)} placeholder="رقم الطلب، العميل، الهاتف، المطعم أو السائق" /></label>
    </div>
    <div className="support-desk-layout">
      <div className="support-ticket-list">
        {visible.length === 0 ? <p className="empty">لا توجد شكاوى مطابقة.</p> : visible.map(ticket => <button type="button" key={ticket.id} className={`support-ticket-item ${selectedId === ticket.id ? 'active' : ''}`} onClick={() => setSelectedId(ticket.id)}>
          <span><strong>{ticket.subject}</strong><small>{ticket.customer_name} · {ticket.order_number ? `طلب #${ticket.order_number}` : 'بلاغ عام'}</small></span>
          <span className={`support-status support-${ticket.status}`}>{statusLabels[ticket.status] ?? ticket.status}</span>
          <small>{categoryLabels[ticket.category] ?? ticket.category} · أولوية {priorityLabels[ticket.priority] ?? ticket.priority}</small>
          <small>{new Date(ticket.created_at).toLocaleString('ar-SY-u-nu-latn')}</small>
        </button>)}
      </div>
      <div className="support-ticket-detail">
        {!selected ? <div className="empty">اختر شكوى لعرض تفاصيلها ومعالجتها.</div> : <>
          <div className="support-ticket-title"><div><small>رقم الشكوى {selected.id.slice(0, 8)}</small><h3>{selected.subject}</h3></div><span className={`support-status support-${selected.status}`}>{statusLabels[selected.status]}</span></div>
          <div className="support-facts">
            <div><small>العميل</small><strong>{selected.customer_name}</strong><a dir="ltr" href={selected.customer_phone ? `tel:${selected.customer_phone}` : undefined}>{selected.customer_phone ?? 'لا يوجد هاتف'}</a></div>
            <div><small>الطلب</small><strong>{selected.order_number ? `#${selected.order_number}` : 'بلاغ عام'}</strong><small>{selected.order_id ?? '—'}</small></div>
            <div><small>المطعم</small><strong>{selected.restaurant_name ?? 'غير مرتبط بمطعم'}</strong></div>
            <div><small>السائق</small><strong>{selected.driver_name ?? 'غير مرتبط بسائق'}</strong>{selected.driver_phone && <a dir="ltr" href={`tel:${selected.driver_phone}`}>{selected.driver_phone}</a>}</div>
          </div>
          <article className="support-original-complaint"><small>{categoryLabels[selected.category] ?? selected.category} · {new Date(selected.created_at).toLocaleString('ar-SY-u-nu-latn')}</small><p>{selected.description}</p></article>
          <div className="support-controls">
            <label>تعيين لموظف<select value={assignee} onChange={event => setAssignee(event.target.value)}><option value="" disabled={Boolean(selected.assigned_to)}>غير معيّن</option>{agents.map(agent => <option value={agent.id} key={agent.id}>{agent.full_name} · {agent.roles.join('، ')}</option>)}</select></label>
            <button className="secondary" disabled={busy} onClick={() => void updateTicket('assign', { assignedTo: assignee })}>حفظ التعيين</button>
            <label>الأولوية<select value={priority} onChange={event => setPriority(event.target.value)}>{Object.entries(priorityLabels).map(([key,label]) => <option value={key} key={key}>{label}</option>)}</select></label>
            <button className="secondary" disabled={busy} onClick={() => void updateTicket('priority', { priority })}>حفظ الأولوية</button>
          </div>
          <div className="support-action-row">
            {selected.status !== 'in_progress' && selected.status !== 'closed' && <button disabled={busy} onClick={() => void updateTicket('status', { status: 'in_progress' })}>بدء المعالجة</button>}
            {selected.status !== 'resolved' && selected.status !== 'closed' && <><input aria-label="ملخص الحل" value={resolution} onChange={event => setResolution(event.target.value)} placeholder="ملخص الحل"/><button disabled={busy || resolution.trim().length < 3} onClick={() => void updateTicket('status', { status: 'resolved', resolutionSummary: resolution.trim() })}>تسجيل الحل</button></>}
            {managerAccess && selected.status !== 'closed' && <button className="danger-button" disabled={busy} onClick={() => void updateTicket('status', { status: 'closed' })}>إغلاق نهائي</button>}
          </div>
          <div className="support-thread"><h4>سجل المعالجة والردود</h4>
            {selected.events.map(event => <article className={event.is_internal ? 'internal' : ''} key={event.id}><strong>{eventLabels[event.event_type] ?? event.event_type} · {event.actor_name ?? 'مستخدم النظام'}</strong>{event.message && <p>{event.message}</p>}<small>{new Date(event.created_at).toLocaleString('ar-SY-u-nu-latn')}</small></article>)}
          </div>
          {selected.status !== 'closed' && <div className="support-response-box">
            <label>رد يظهر للعميل<textarea rows={3} value={reply} onChange={event => setReply(event.target.value)} placeholder="اكتب رد فريق الدعم..." /></label>
            <button disabled={busy || reply.trim().length < 2} onClick={() => void updateTicket('reply', { message: reply.trim() })}>إرسال الرد للعميل</button>
            <label>ملاحظة داخلية لا تظهر للعميل<textarea rows={2} value={internalNote} onChange={event => setInternalNote(event.target.value)} placeholder="معلومات داخلية للفريق..." /></label>
            <button className="secondary" disabled={busy || internalNote.trim().length < 2} onClick={() => void updateTicket('internal_note', { message: internalNote.trim() })}>حفظ ملاحظة داخلية</button>
            {managerAccess && <button className="warning" disabled={busy || internalNote.trim().length < 2} onClick={() => void updateTicket('manager_intervention', { message: internalNote.trim() })}>تسجيل تدخل الإدارة</button>}
          </div>}
        </>}
      </div>
    </div>
    {ratingOverview && <section className="support-recent-ratings"><h3>أحدث التقييمات</h3>
      {ratingOverview.recent.length === 0 ? <p className="empty">لا توجد تقييمات بعد.</p> : ratingOverview.recent.map((item, index) => <article key={`${item.kind}-${item.order_id}-${index}`}><div><strong>{item.name}</strong><small>{item.kind === 'restaurant' ? 'تقييم مطعم' : item.kind === 'driver' ? 'تقييم سائق' : 'تجربة توصيل'} · طلب #{item.order_id.slice(0,8)}</small></div><b>{'★'.repeat(Number(item.rating))}{'☆'.repeat(5-Number(item.rating))}</b>{item.comment && <p>{item.comment}</p>}<small>{new Date(item.created_at).toLocaleString('ar-SY-u-nu-latn')}</small></article>)}
    </section>}
  </section>;
}
