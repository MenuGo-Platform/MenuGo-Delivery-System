import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { supabase } from './lib/supabase';

type DeliveryZone = { id: string; name: string; city: string; is_active: boolean };

type Coordinate = [number, number];

function polygonFromCoordinateLines(value: string) {
  const points: Coordinate[] = value.split('\n').map(line => line.trim()).filter(Boolean).map((line) => {
    const parts = line.split(',').map(part => part.trim());
    if (parts.length !== 2 || parts.some(part => part === '')) {
      throw new Error('اكتب كل نقطة بصيغة: خط العرض,خط الطول.');
    }
    const latitude = Number(parts[0]);
    const longitude = Number(parts[1]);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      throw new Error('إحدى النقاط تحتوي على إحداثيات غير رقمية.');
    }
    if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
      throw new Error('إحداثيات إحدى النقاط خارج النطاق الجغرافي الصحيح.');
    }
    return [longitude, latitude] as Coordinate;
  });
  const firstPoint = points[0];
  const lastPoint = points[points.length - 1];
  const isClosed = Boolean(firstPoint && lastPoint && firstPoint[0] === lastPoint[0] && firstPoint[1] === lastPoint[1]);
  const openPoints: Coordinate[] = isClosed ? points.slice(0, -1) : points;
  if (new Set(openPoints.map(point => point.join(','))).size !== openPoints.length) {
    throw new Error('احذف النقاط المكررة من حدود المنطقة.');
  }
  if (openPoints.length < 3) throw new Error('تحتاج حدود المنطقة إلى ثلاث نقاط مختلفة على الأقل.');
  if (openPoints.length > 300) throw new Error('حدود المنطقة تتجاوز الحد المسموح وهو 300 نقطة.');
  const area = openPoints.reduce((sum, point, index) => {
    const next = openPoints[(index + 1) % openPoints.length]!;
    return sum + point[0] * next[1] - next[0] * point[1];
  }, 0);
  if (Math.abs(area) < 1e-10) throw new Error('حدود المنطقة لا تشكل مساحة صالحة.');

  const cross = (a: Coordinate, b: Coordinate, point: Coordinate) => (b[0] - a[0]) * (point[1] - a[1]) - (b[1] - a[1]) * (point[0] - a[0]);
  const intersects = (a: Coordinate, b: Coordinate, d: Coordinate, e: Coordinate) => {
    const o1 = cross(a, b, d), o2 = cross(a, b, e), o3 = cross(d, e, a), o4 = cross(d, e, b);
    return o1 * o2 < 0 && o3 * o4 < 0;
  };
  for (let i = 0; i < openPoints.length; i++) {
    const a = openPoints[i]!;
    const b = openPoints[(i + 1) % openPoints.length]!;
    for (let j = i + 1; j < openPoints.length; j++) {
      if (j === i + 1 || (i === 0 && j === openPoints.length - 1)) continue;
      const d = openPoints[j]!;
      const e = openPoints[(j + 1) % openPoints.length]!;
      if (intersects(a, b, d, e)) throw new Error('حدود المنطقة تتقاطع مع نفسها؛ أعد ترتيب النقاط.');
    }
  }

  const ring: Coordinate[] = openPoints.map(point => [point[0], point[1]] as Coordinate);
  const first = ring[0];
  if (!first) throw new Error('حدود المنطقة غير مكتملة.');
  ring.push([first[0], first[1]]);
  return { type: 'Polygon' as const, coordinates: [ring] };
}

export default function DeliveryZoneManagement({ onChanged, refreshToken }: { onChanged?: () => void; refreshToken?: string }) {
  const [zones, setZones] = useState<DeliveryZone[]>([]);
  const [activePricingZoneIds, setActivePricingZoneIds] = useState<Set<string>>(new Set());
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [coordinates, setCoordinates] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const loadZones = useCallback(async () => {
    if (!supabase) { setLoading(false); setMessage('إعدادات Supabase غير مكتملة.'); return; }
    setLoading(true);
    const [zonesResult, pricingResult] = await Promise.all([
      supabase.from('delivery_zones').select('id,name,city,is_active').order('city').order('name'),
      supabase.from('pricing_rules').select('zone_id,is_active'),
    ]);
    if (zonesResult.error) setMessage(`تعذر تحميل مناطق التوصيل: ${zonesResult.error.message}`);
    else setZones((zonesResult.data ?? []) as DeliveryZone[]);
    if (pricingResult.error) {
      setActivePricingZoneIds(new Set());
      setMessage(`تعذر التحقق من قواعد التسعير: ${pricingResult.error.message}`);
    } else {
      setActivePricingZoneIds(new Set((pricingResult.data ?? []).filter(rule => rule.is_active && rule.zone_id).map(rule => rule.zone_id as string)));
    }
    setLoading(false);
  }, []);

  useEffect(() => { void loadZones(); }, [loadZones, refreshToken]);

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
    onChanged?.();
  }

  async function toggleZone(zone: DeliveryZone) {
    if (!supabase) return;
    if (!zone.is_active && !activePricingZoneIds.has(zone.id)) { setMessage('أضف قاعدة تسعير فعالة لهذه المنطقة قبل تفعيلها.'); return; }
    setBusy(true); setMessage('');
    const { error } = await supabase.from('delivery_zones')
      .update({ is_active: !zone.is_active })
      .eq('id', zone.id);
    setBusy(false);
    if (error) { setMessage(`تعذر تحديث المنطقة: ${error.message}`); return; }
    setMessage(zone.is_active ? 'تم إيقاف منطقة التوصيل.' : 'تم تفعيل منطقة التوصيل.');
    await loadZones();
    onChanged?.();
  }

  return <details className="delivery-zone-manager">
    <summary>إدارة مناطق التوصيل</summary>
    <p className="muted">أضف حدود المنطقة كنقاط جغرافية. أدخل كل نقطة في سطر مستقل بصيغة خط العرض,خط الطول. تحفظ المنطقة غير فعالة أولاً؛ أضف قاعدة تسعير قبل تفعيلها.</p>
    <form className="delivery-zone-form" onSubmit={event => void saveZone(event)}>
      <label>اسم المنطقة<input value={name} onChange={event => setName(event.target.value)} placeholder="مثلاً: وسط المدينة" required /></label>
      <label>المدينة<input value={city} onChange={event => setCity(event.target.value)} placeholder="اسم المدينة" required /></label>
      <label className="delivery-zone-coordinates">نقاط حدود المنطقة<textarea value={coordinates} onChange={event => setCoordinates(event.target.value)} rows={5} placeholder={'lat1,lng1\nlat2,lng2\nlat3,lng3'} required /></label>
      <button type="submit" disabled={busy}>{busy ? 'جارٍ الحفظ...' : 'إضافة منطقة خدمة'}</button>
    </form>
    <h3>المناطق المسجلة</h3>
    {loading ? <p>جارٍ تحميل المناطق...</p> : zones.length === 0 ? <p className="empty">لا توجد مناطق توصيل مسجلة.</p> : <div className="delivery-zone-list">
      {zones.map(zone => <article key={zone.id}>
        <div><strong>{zone.name}</strong><small>{zone.city}</small><span className={zone.is_active ? 'pill active' : 'pill'}>{zone.is_active ? 'فعالة' : 'غير فعالة'}</span>{!activePricingZoneIds.has(zone.id) && <small>لا توجد قاعدة تسعير فعالة</small>}</div>
        <button type="button" className="secondary" disabled={busy || (!zone.is_active && !activePricingZoneIds.has(zone.id))} onClick={() => void toggleZone(zone)}>{zone.is_active ? 'إيقاف المنطقة' : 'تفعيل المنطقة'}</button>
      </article>)}
    </div>}
    {message && <p className="notification-preferences-message" role="status">{message}</p>}
  </details>;
}
