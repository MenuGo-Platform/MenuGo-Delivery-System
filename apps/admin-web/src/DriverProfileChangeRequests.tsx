import { useCallback, useEffect, useState } from 'react';
import { supabase } from './lib/supabase';

type RequestRow = {
  id: string;
  user_id: string;
  driver_id: string | null;
  requested_changes: Record<string, string | null>;
  previous_values?: Record<string, string | null>;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
  profile?: { full_name: string; phone: string | null } | null;
};

const labels: Record<string, string> = {
  full_name: 'الاسم الكامل', email: 'البريد الإلكتروني', phone: 'رقم الهاتف', city: 'المدينة',
  vehicle_type: 'نوع المركبة', plate_number: 'رقم اللوحة', make: 'الشركة المصنعة',
  model: 'الموديل', color: 'اللون',
};
const vehicleLabels: Record<string, string> = {
  bicycle: 'دراجة هوائية', motorcycle: 'دراجة نارية', car: 'سيارة', van: 'فان', other: 'أخرى',
};

export default function DriverProfileChangeRequests() {
  const [rows, setRows] = useState<RequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    if (!supabase) { setMessage('إعدادات Supabase غير مكتملة.'); setLoading(false); return; }
    setLoading(true);
    const { data, error } = await supabase.from('driver_profile_change_requests')
      .select('id,user_id,driver_id,requested_changes,previous_values,status,created_at')
      .eq('status', 'pending').order('created_at', { ascending: true });
    setLoading(false);
    if (error) { setMessage(`تعذر تحميل طلبات تعديل الملفات: ${error.message}`); return; }
    const requestRows = (data ?? []) as RequestRow[];
    const userIds = [...new Set(requestRows.map(row => row.user_id))];
    const { data: profiles } = userIds.length
      ? await supabase.from('profiles').select('id,full_name,phone').in('id', userIds)
      : { data: [] };
    const profileById = new Map((profiles ?? []).map(profile => [profile.id, profile]));
    setRows(requestRows.map(row => ({ ...row, profile: profileById.get(row.user_id) ?? null })));
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function review(id: string, decision: 'approved' | 'rejected') {
    if (!supabase) return;
    setSaving(id); setMessage('');
    const { error } = await supabase.rpc('admin_review_driver_profile_change_request', {
      p_request_id: id, p_decision: decision,
      p_rejection_reason: decision === 'rejected' ? 'لم تتم الموافقة على التعديل من الإدارة.' : null,
    });
    setSaving(null);
    if (error) { setMessage(`تعذر مراجعة الطلب: ${error.message}`); return; }
    setMessage(decision === 'approved' ? 'تمت الموافقة وتحديث بيانات السائق.' : 'تم رفض طلب التعديل.');
    await load();
  }

  return <section className="panel">
    <div className="section-heading">
      <div><h2>طلبات تعديل ملفات السائقين</h2><p className="muted">لا تتغير البيانات الأساسية إلا بعد موافقة الإدارة، بما فيها رقم الهاتف.</p></div>
      <button className="secondary" onClick={() => void load()} disabled={loading}>تحديث</button>
    </div>
    {message && <p className="notice" role="status">{message}</p>}
    {loading ? <p className="muted">جارٍ تحميل الطلبات...</p> : rows.length === 0 ? <div className="empty">لا توجد طلبات تعديل معلّقة.</div> : rows.map(row =>
      <article className="application-card" key={row.id}>
        <div>
          <strong>{row.profile?.full_name || 'سائق'}</strong><p>{row.profile?.phone || 'رقم الهاتف غير متاح'}</p>
          <p className="muted">{new Date(row.created_at).toLocaleString('ar-SY-u-nu-latn')}</p>
          <dl>{Object.entries(row.requested_changes).map(([key, value]) => {
            const previous = row.previous_values?.[key] ?? null;
            const display = (raw: string | null | undefined) => key === 'vehicle_type'
              ? vehicleLabels[String(raw)] ?? raw ?? '—'
              : raw || '—';
            return <div key={key}>
              <dt>{labels[key] ?? key}</dt>
              <dd><span className="muted">السابق: {display(previous)}</span><br/><strong>الجديد: {display(value)}</strong></dd>
            </div>;
          })}</dl>
        </div>
        <div className="compact-actions">
          <button disabled={saving === row.id} onClick={() => void review(row.id, 'approved')}>{saving === row.id ? 'جارٍ الحفظ...' : 'موافقة وتحديث'}</button>
          <button className="danger" disabled={saving === row.id} onClick={() => void review(row.id, 'rejected')}>رفض الطلب</button>
        </div>
      </article>
    )}
  </section>;
}
