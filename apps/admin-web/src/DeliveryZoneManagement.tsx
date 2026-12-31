import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { supabase } from './lib/supabase';

type DeliveryZone = { id: string; name: string; city: string; is_active: boolean };

function polygonFromCoordinateLines(value: string) {
  const points = value.split('\n').map(line => line.trim()).filter(Boolean).map((line) => {
    const parts = line.split(',').map(part => Number(part.trim()));
    if (parts.length !== 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) {
      throw new Error('اكتب كل نقطة بصيغة: خط العرض,خط الطول.');
    }
    const [latitude, longitude] = parts;
    if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
      throw new Error('إحداثيات إحدى النقاط خارج النطاق الجغرافي الصحيح.');
    }
    return [longitude, latitude] as [number, number];
  });
  const distinct = new Set(points.map(point => point.join(',')));
  if (distinct.size < 3) throw new Error('تحتاج حدود المنطقة إلى ثلاث نقاط مختلفة على الأقل.');
  const ring = points.map(point => [...point]);
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) ring.push([...first]);
  return { type: 'Polygon' as const, coordinates: [ring] };
}

export default function DeliveryZoneManagement() {
  const [zones, setZones] = useState<DeliveryZone[]>([]);
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [coordinates, setCoordinates] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const loadZones = useCallback(async () => {
    if (!supabase) { setLoading(false); setMessage('إعدادات Supabase غير مكتملة.'); return; }
    setLoading(true);
    const { data, error } = await supabase.from('delivery_zones')
      .select('id,name,city,is_active')
      .order('city')
      .order('name');
    if (error) setMessage(`تعذر تحميل مناطق التوصيل: ${error.message}`);
    else setZones((data ?? []) as DeliveryZone[]);
    setLoading(false);
  }, []);

  useEffect(() => { void loadZones(); }, [loadZones]);

  async function saveZone(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) { setMessage('إعدادات Supabase غير مكتملة.'); return; }
    if (!name.trim() || !city.trim()) { setMessage('اسم المنطقة والمدينة مطلوبان.'); return; }
    let boundary: ReturnType<typeof polygonFromCoordinateLines>;
    try { boundary = polygonFromCoordinateLines(coordinates); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'حدود المنطقة غير صالحة.'); return; }

    setBusy(true); setMessage('');
    const { error } = await supabase.from('delivery_zones').insert({
      name: name.trim(),
      city: city.trim(),
      boundary,
      is_active: false,
    });
    setBusy(false);
    if (error) { setMessage(`تعذر حفظ المنطقة: ${error.message}`); return; }
    setName(''); setCity(''); setCoordinates('');
    setMessage('تمت إضافة المنطقة كغير فعالة. أضف قاعدة تسعير ثم فعّلها.');
    await loadZones();
  }

  async function toggleZone(zone: DeliveryZone) {
    if (!supabase) return;
    setBusy(true); setMessage('');
    const { error } = await supabase.from('delivery_zones')
      .update({ is_active: !zone.is_active })
      .eq('id', zone.id);
    setBusy(false);
    if (error) { setMessage(`تعذر تحديث المنطقة: ${error.message}`); return; }
    setMessage(zone.is_active ? 'تم إيقاف منطقة التوصيل.' : 'تم تفعيل منطقة التوصيل.');
    await loadZones();
  }

  return <details className="delivery-zone-manager">
    <summary>إدارة مناطق التوصيل</summary>
    <p className="muted">أضف حدود المنطقة كنقاط جغرافية. أدخل كل نقطة في سطر مستقل بصيغة خط العرض,خط الطول. تحفظ المنطقة غير فعالة أولاً؛ أضف قاعدة تسعير قبل تفعيلها.</p>
    <form className="delivery-zone-form" onSubmit={event => void saveZone(event)}>
      <label>اسم المنطقة<input value={name} onChange={event => setName(event.target.value)} placeholder="مثلاً: وسط المدينة" required /></label>
      <label>المدينة<input value={city} onChange={event => setCity(event.target.value)} placeholder="اسم المدينة" required /></label>
      <label className="delivery-zone-coordinates">نقاط حدود المنطقة<textarea value={coordinates} onChange={event => setCoordinates(event.target.value)} rows={5} placeholder={'33.5138,36.2765\n33.5200,36.2900\n33.5050,36.3000'} required /></label>
      <button type="submit" disabled={busy}>{busy ? 'جارٍ الحفظ...' : 'إضافة منطقة خدمة'}</button>
    </form>
    <h3>المناطق المسجلة</h3>
    {loading ? <p>جارٍ تحميل المناطق...</p> : zones.length === 0 ? <p className="empty">لا توجد مناطق توصيل مسجلة.</p> : <div className="delivery-zone-list">
      {zones.map(zone => <article key={zone.id}>
        <div><strong>{zone.name}</strong><small>{zone.city}</small><span className={zone.is_active ? 'pill active' : 'pill'}>{zone.is_active ? 'فعالة' : 'غير فعالة'}</span></div>
        <button type="button" className="secondary" disabled={busy} onClick={() => void toggleZone(zone)}>{zone.is_active ? 'إيقاف المنطقة' : 'تفعيل المنطقة'}</button>
      </article>)}
    </div>}
    {message && <p className="notification-preferences-message" role="status">{message}</p>}
  </details>;
}
