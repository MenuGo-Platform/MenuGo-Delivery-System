import { useCallback, useEffect, useState } from 'react';
import { getAdminDriverOrderStatistics, type AdminDriverStatistics } from './lib/driver-statistics';

const isoDate = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const daysAgo = (days: number) => { const date = new Date(); date.setDate(date.getDate() - days); return isoDate(date); };
const today = () => isoDate(new Date());
const fmt = (n: number) => n.toLocaleString('ar-SY-u-nu-latn');

export default function DriverStatistics() {
  const [statistics, setStatistics] = useState<AdminDriverStatistics | null>(null);
  const [fromDate, setFromDate] = useState(daysAgo(29));
  const [toDate, setToDate] = useState(today());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setLoading(true); setError(''); setStatistics(null);
    try { setStatistics(await getAdminDriverOrderStatistics(fromDate, toDate)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'تعذر تحميل إحصائيات السائقين.'); }
    finally { setLoading(false); }
  }, [fromDate, toDate]);
  useEffect(() => { void load(); }, [load]);
  return <section className="panel driver-statistics-panel">
    <div className="section-heading"><div><p className="eyebrow">أداء التوصيل</p><h2>إحصائيات السائقين</h2><p className="muted">الطلبات المقبولة بحسب السائق.</p></div><button className="secondary" onClick={() => void load()} disabled={loading}>تحديث البيانات</button></div>
    <div className="list-tools driver-statistics-filters">
      <label>من تاريخ <input type="date" value={fromDate} max={toDate} onChange={e => setFromDate(e.target.value)}/></label>
      <label>إلى تاريخ <input type="date" value={toDate} min={fromDate} max={today()} onChange={e => setToDate(e.target.value)}/></label>
      <button className="secondary" onClick={() => { setFromDate(daysAgo(29)); setToDate(today()); }}>آخر 30 يوماً</button>
      <button className="secondary" onClick={() => { setFromDate(daysAgo(89)); setToDate(today()); }}>آخر 90 يوماً</button>
    </div>
    {loading ? <div className="empty" role="status">جارٍ تحميل إحصائيات السائقين...</div> : error ? <div className="notice error" role="alert">{error}<button className="secondary" onClick={() => void load()}>إعادة المحاولة</button></div> : statistics && <>
      <div className="stats-grid driver-statistics-summary">
        <article className="stat-card"><span>إجمالي اليوم</span><strong>{fmt(statistics.today_accepted_orders)}</strong></article>
        <article className="stat-card"><span>إجمالي الشهر الحالي</span><strong>{fmt(statistics.month_accepted_orders)}</strong></article>
        <article className="stat-card"><span>إجمالي الفترة المحددة</span><strong>{fmt(statistics.period_accepted_orders)}</strong></article>
        <article className="stat-card"><span>عدد السائقين</span><strong>{fmt(statistics.drivers.length)}</strong></article>
      </div>
      {statistics.drivers.length === 0 ? <div className="empty">لا توجد بيانات للسائقين في الفترة المحددة.</div> : <div className="table-wrap"><table>
        <thead><tr><th>السائق</th><th>طلبات اليوم</th><th>طلبات الشهر</th><th>طلبات الفترة</th></tr></thead>
        <tbody>{statistics.drivers.map(driver => <tr key={driver.driver_id}><td>{driver.driver_name}</td><td>{fmt(driver.today_accepted_orders)}</td><td>{fmt(driver.month_accepted_orders)}</td><td><strong>{fmt(driver.period_accepted_orders)}</strong></td></tr>)}</tbody>
      </table></div>}
    </>}
  </section>;
}
