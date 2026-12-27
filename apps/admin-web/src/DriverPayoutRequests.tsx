import { useCallback, useEffect, useState } from 'react';
import { formatSyp } from '@delivery/shared';
import { supabase } from './lib/supabase';
import { useAppFeedback } from '@delivery/ui';

type PayoutRequest = {
  request_id: string; driver_id: string; driver_name: string; driver_phone: string | null;
  amount_syp: number; payout_method: 'cash_pickup' | 'bank_transfer'; payout_details: string | null;
  driver_note: string | null; status: 'pending' | 'approved' | 'rejected' | 'paid' | 'cancelled';
  review_note: string | null; created_at: string; reviewed_at: string | null; paid_at: string | null;
};

const statusLabels: Record<string, string> = { pending: 'بانتظار المراجعة', approved: 'موافق عليه — بانتظار الدفع', rejected: 'مرفوض', paid: 'تم الدفع', cancelled: 'ملغي' };

export default function DriverPayoutRequests() {
  const { confirm: confirmAction } = useAppFeedback();
  const [rows, setRows] = useState<PayoutRequest[]>([]);
  const [filter, setFilter] = useState('pending');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    const { data, error } = await supabase.rpc('admin_list_driver_payout_requests', { p_status: filter === 'all' ? undefined : filter });
    if (error) setMessage(error.message);
    else { setRows((data ?? []) as PayoutRequest[]); setMessage(''); }
    setLoading(false);
  }, [filter]);

  useEffect(() => { void load(); }, [load]);

  const review = async (row: PayoutRequest, decision: 'approve' | 'reject' | 'pay') => {
    if (!supabase) return;
    const note = (notes[row.request_id] ?? '').trim();
    if (decision === 'reject' && note.length < 3) { setMessage('اكتب سبب الرفض قبل المتابعة.'); return; }
    const label = decision === 'approve' ? 'الموافقة على الطلب' : decision === 'reject' ? 'رفض الطلب' : 'تأكيد دفع المبلغ';
    const approved = await confirmAction({ title: 'تأكيد إجراء طلب السحب', message: `هل تريد ${label} بقيمة ${formatSyp(Number(row.amount_syp))} للسائق ${row.driver_name}؟`, confirmLabel: 'تأكيد', danger: decision !== 'approve' });
    if (!approved) return;
    setBusyId(row.request_id); setMessage('');
    const { error } = await supabase.rpc('admin_review_driver_payout_request', {
      p_request_id: row.request_id, p_decision: decision, p_review_note: note || undefined,
    });
    if (error) setMessage(error.message);
    else setMessage(decision === 'pay' ? 'تم تسجيل الدفع وإقفال طلب السحب.' : decision === 'approve' ? 'تمت الموافقة على طلب السحب.' : 'تم رفض طلب السحب.');
    setBusyId(null);
    await load();
  };

  return <section className="panel">
    <div className="section-heading">
      <div><p className="eyebrow">محفظة السائقين</p><h2>طلبات سحب الأرباح</h2><p className="muted">الموافقة لا تخصم الرصيد. يتم إنشاء قيد دفع غير قابل للتعديل فقط عند تأكيد التسديد الفعلي.</p></div>
      <button className="secondary" disabled={loading} onClick={() => void load()}>{loading ? 'جارٍ التحديث...' : 'تحديث الطلبات'}</button>
    </div>
    <div className="compact-actions">
      {(['pending','approved','rejected','paid','all'] as const).map(value => <button key={value} className={filter === value ? '' : 'secondary'} onClick={() => setFilter(value)}>{({pending:'قيد المراجعة',approved:'بانتظار الدفع',rejected:'مرفوضة',paid:'مدفوعة',all:'الكل'} as Record<string,string>)[value]}</button>)}
    </div>
    {message && <p className="notice" role="status">{message}</p>}
    {!rows.length ? <p className="empty-state">{loading ? 'جارٍ تحميل الطلبات...' : 'لا توجد طلبات ضمن هذه الحالة.'}</p> : <div className="settings-list">
      {rows.map(row => <article className="settings-row" key={row.request_id}>
        <div className="settings-copy">
          <strong>{row.driver_name} · {formatSyp(Number(row.amount_syp))}</strong>
          <p>{row.driver_phone || 'لا يوجد هاتف مسجل'} · {row.payout_method === 'cash_pickup' ? 'استلام نقدي' : 'تحويل بنكي'}</p>
          {row.payout_details && <p>بيانات الدفع: {row.payout_details}</p>}
          {row.driver_note && <p>ملاحظة السائق: {row.driver_note}</p>}
          <small>{new Date(row.created_at).toLocaleString('ar-SY-u-nu-latn')} · {statusLabels[row.status] ?? row.status}</small>
          {row.review_note && <small>ملاحظة الإدارة: {row.review_note}</small>}
          {['pending','approved'].includes(row.status) && <label className="finance-wide-label">ملاحظة / مرجع الدفع<input value={notes[row.request_id] ?? ''} onChange={event => setNotes(current => ({ ...current, [row.request_id]: event.target.value }))} placeholder={row.status === 'pending' ? 'سبب الرفض أو ملاحظة الموافقة (اختياري)' : 'رقم الإيصال أو ملاحظة الدفع (اختياري)'} /></label>}
        </div>
        <div className="compact-actions">
          {row.status === 'pending' && <>
            <button disabled={busyId === row.request_id} onClick={() => void review(row,'approve')}>موافقة</button>
            <button className="secondary" disabled={busyId === row.request_id} onClick={() => void review(row,'reject')}>رفض</button>
          </>}
          {row.status === 'approved' && <button disabled={busyId === row.request_id} onClick={() => void review(row,'pay')}>تأكيد الدفع</button>}
        </div>
      </article>)}
    </div>}
  </section>;
}
