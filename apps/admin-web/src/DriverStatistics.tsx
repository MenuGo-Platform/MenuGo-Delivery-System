import { useCallback, useEffect, useMemo, useState } from 'react';
import { getStaffDriverOrderStatistics, type StaffDriverDailyOrderStatistic } from './lib/driver-statistics';

const isoDate = (date: Date) => date.toISOString().slice(0, 10);
const daysAgo = (days: number) => { const date = new Date(); date.setUTCDate(date.getUTCDate() - days); return isoDate(date); };
const today = () => isoDate(new Date());
const fmt = (n: number) => n.toLocaleString('ar-SY-u-nu-latn');

export default function DriverStatistics() {
  const [rows, setRows] = useState<StaffDriverDailyOrderStatistic[]>([]);
  const [fromDate, setFromDate] = useState(daysAgo(29));
  const [toDate, setToDate] = useState(today());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setRows(await getStaffDriverOrderStatistics(daysAgo(89), today())); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'تعذر تحميل إحصائيات السائقين.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, []);
  const summary = useMemo(() => {
    const day = today();
    const month = day.slice(0, 7);
    const byDriver = new Map<string, { name: string; today: number; month: number; total: number; period: number }>();
    for (const row of rows) {
      const item = byDriver.get(row.driver_id) ?? { name: row.driver_name, today: 0, month: 0, total: 0, period: 0 };
      item.total += row.accepted_orders;
      if (row.stat_date >= fromDate && row.stat_date <= toDate) item.period += row.accepted_orders;
      if (row.stat_date === day) item.today += row.accepted_orders;
      if (row.stat_date.startsWith(month)) item.month += row.accepted_orders;
      byDriver.set(row.driver_id, item);
    }
    const drivers = [...byDriver.entries()].map(([id, value]) => ({ id, ...value })).sort((a,b) => b.total - a.total);
    return { drivers, today: drivers.reduce((n,d) => n+d.today,0), month: drivers.reduce((n,d) => n+d.month,0), total: drivers.reduce((n,d) => n+d.period,0) };
  }, [rows, fromDate, toDate]);
  return <section className="panel driver-statistics-panel">
    <div className="section-heading"><div><p className="eyebrow">أداء التوصيل</p><h2>إحصائيات السائقين</h2><p className="muted">الطلبات المقبولة بحسب السائق، ضمن آخر 90 يوماً.</p></div><button className="secondary" onClick={() => void load()}>تحديث البيانات</button></div>
    <div className="list-tools driver-statistics-filters">
      <label>من تاريخ <input type="date" value={fromDate} max={toDate} min={daysAgo(89)} onChange={e => setFromDate(e.target.value)}/></label>
      <label>إلى تاريخ <input type="date" value={toDate} min={fromDate} max={today()} onChange={e => setToDate(e.target.value)}/></label>
      <button className="secondary" onClick={() => { const from=daysAgo(29), to=today(); setFromDate(from); setToDate(to);  }}>هذا الشهر</button>
      <button className="secondary" onClick={() => { const from=daysAgo(89), to=today(); setFromDate(from); setToDate(to);  }}>آخر 90 يوماً</button>
    </div>
    {loading ? <div className="empty" role="status">جارٍ تحميل إحصائيات السائقين...</div> : error ? <div className="notice error" role="alert">{error}<button className="secondary" onClick={() => void load()}>إعادة المحاولة</button></div> : <>
      <div className="stats-grid driver-statistics-summary">
        <article className="stat-card"><span>إجمالي اليوم</span><strong>{fmt(summary.today)}</strong></article>
        <article className="stat-card"><span>إجمالي الشهر الحالي</span><strong>{fmt(summary.month)}</strong></article>
        <article className="stat-card"><span>إجمالي الفترة المحددة</span><strong>{fmt(summary.total)}</strong></article>
        <article className="stat-card"><span>عدد السائقين</span><strong>{fmt(summary.drivers.length)}</strong></article>
      </div>
      {summary.drivers.length === 0 ? <div className="empty">لا توجد بيانات للسائقين في الفترة المحددة.</div> : <div className="table-wrap"><table>
        <thead><tr><th>السائق</th><th>طلبات اليوم</th><th>طلبات الشهر</th><th>طلبات الفترة</th></tr></thead>
        <tbody>{summary.drivers.map(driver => <tr key={driver.id}><td>{driver.name}</td><td>{fmt(driver.today)}</td><td>{fmt(driver.month)}</td><td><strong>{fmt(driver.period)}</strong></td></tr>)}</tbody>
      </table></div>}
      <p className="muted">الأرقام اليومية والشهرية محسوبة وفق التاريخ UTC المسجل في قاعدة البيانات. إجمالي الفترة يحترم نطاق التاريخ المحدد.</p>
    </>}
  </section>;
}
