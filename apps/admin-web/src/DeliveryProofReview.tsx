import { useCallback, useEffect, useState } from 'react';
import { supabase } from './lib/supabase';

type ProofRow = {
  assignment_id: string;
  order_id: string;
  order_number: number;
  driver_name: string | null;
  verified_at: string;
  latitude: number | null;
  longitude: number | null;
  accuracy_meters: number | null;
  proof_storage_path: string | null;
};

export default function DeliveryProofReview() {
  const [rows, setRows] = useState<ProofRow[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    if (!supabase) { setMessage('إعدادات Supabase غير مكتملة.'); setLoading(false); return; }
    setLoading(true); setMessage('');
    const { data, error } = await supabase.rpc('admin_list_delivery_proofs');
    setLoading(false);
    if (error) { setMessage(`تعذر تحميل إثباتات التسليم: ${error.message}`); return; }
    setRows((data ?? []) as ProofRow[]);
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function openProof(row: ProofRow) {
    if (!supabase || !row.proof_storage_path) return;
    const { data, error } = await supabase.storage.from('delivery-proofs').createSignedUrl(row.proof_storage_path, 300);
    if (error || !data?.signedUrl) { setMessage(`تعذر فتح صورة الإثبات: ${error?.message ?? 'الرابط غير متاح'}`); return; }
    setUrls(current => ({ ...current, [row.assignment_id]: data.signedUrl }));
  }

  return <section className="panel delivery-proof-panel">
    <div className="section-heading">
      <div><h2>إثباتات التسليم</h2><p className="muted">عرض صور الإثبات ووقت وموقع تأكيد التسليم. روابط الصور مؤقتة وصالحة لمدة 5 دقائق.</p></div>
      <button className="secondary" onClick={() => void load()} disabled={loading}>تحديث</button>
    </div>
    {message && <p className="notice" role="status">{message}</p>}
    {loading ? <p className="muted">جارٍ تحميل السجلات...</p> : rows.length === 0 ? <div className="empty">لا توجد عمليات تسليم مؤكدة مسجلة بعد.</div> : rows.map(row =>
      <article className="delivery-proof-card" key={row.assignment_id}>
        <div className="delivery-proof-facts">
          <strong>الطلب #{row.order_number}</strong>
          <span>السائق: {row.driver_name || 'غير معروف'}</span>
          <span>وقت التسليم: {new Date(row.verified_at).toLocaleString('ar-SY-u-nu-latn')}</span>
          <span>دقة الموقع: {row.accuracy_meters == null ? 'غير متاحة' : `${Math.round(row.accuracy_meters)} متر`}</span>
          {row.latitude != null && row.longitude != null && <a href={`https://www.google.com/maps?q=${row.latitude},${row.longitude}`} target="_blank" rel="noreferrer">عرض موقع التسليم على الخريطة</a>}
        </div>
        {row.proof_storage_path ? <div className="delivery-proof-image">
          {urls[row.assignment_id] ? <a href={urls[row.assignment_id]} target="_blank" rel="noreferrer"><img src={urls[row.assignment_id]} alt={`إثبات تسليم الطلب ${row.order_number}`} /></a> : <button className="secondary" onClick={() => void openProof(row)}>عرض صورة الإثبات</button>}
        </div> : <span className="muted">لم تُرفق صورة لهذا التسليم.</span>}
      </article>
    )}
  </section>;
}
