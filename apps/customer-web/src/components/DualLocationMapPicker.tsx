import { useEffect, useRef, useState } from 'react';

type Point = { latitude: string; longitude: string; address: string };
type Props = {
  pickup: Point;
  dropoff: Point;
  onPickupChange: (latitude: string, longitude: string, address?: string) => void;
  onDropoffChange: (latitude: string, longitude: string, address?: string) => void;
};

declare global { interface Window { L?: any } }
const DEFAULT_CENTER: [number, number] = [33.5138, 36.2765];

export default function DualLocationMapPicker({ pickup, dropoff, onPickupChange, onDropoffChange }: Props) {
  const element = useRef<HTMLDivElement | null>(null);
  const map = useRef<any>(null);
  const pickupMarker = useRef<any>(null);
  const dropoffMarker = useRef<any>(null);
  const connectorLine = useRef<any>(null);
  const active = useRef<'pickup' | 'dropoff'>('pickup');
  const callbacks = useRef({ onPickupChange, onDropoffChange });
  const [ready, setReady] = useState(false);
  const [selected, setSelected] = useState<'pickup' | 'dropoff'>('pickup');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('اختر موقع الاستلام أو التسليم، ثم انقر على الخريطة أو اسحب العلامة.');
  callbacks.current = { onPickupChange, onDropoffChange };
  active.current = selected;

  useEffect(() => {
    let cancelled = false;
    const initialize = () => {
      if (cancelled || !window.L || !element.current || map.current) return;
      const L = window.L;
      const instance = L.map(element.current, { scrollWheelZoom: true }).setView(DEFAULT_CENTER, 12);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(instance);
      const makeIcon = (color: string, label: string) => L.divIcon({ className: 'dual-map-marker', html: `<span style="display:grid;place-items:center;width:34px;height:34px;border:3px solid white;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:${color};box-shadow:0 2px 8px #0005;color:white;font-weight:800"><b style="transform:rotate(45deg)">${label}</b></span>`, iconSize: [34, 34], iconAnchor: [17, 34] });
      const refreshConnector = () => {
        if (pickupMarker.current && dropoffMarker.current) {
          const positions = [pickupMarker.current.getLatLng(), dropoffMarker.current.getLatLng()];
          if (!connectorLine.current) connectorLine.current = L.polyline(positions, { color: '#6550a5', weight: 4, opacity: 0.8, dashArray: '7 7' }).addTo(instance);
          else connectorLine.current.setLatLngs(positions);
        }
      };
      const syncPoint = (kind: 'pickup' | 'dropoff', marker: any) => {
        const ll = marker.getLatLng();
        refreshConnector();
        const callback = kind === 'pickup' ? callbacks.current.onPickupChange : callbacks.current.onDropoffChange;
        callback(ll.lat.toFixed(7), ll.lng.toFixed(7));
        setStatus(`تم تحديد ${kind === 'pickup' ? 'موقع الاستلام' : 'موقع التسليم'}، جارٍ جلب العنوان...`);
        void fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${ll.lat}&lon=${ll.lng}`).then(response => response.ok ? response.json() : null).then(result => {
          if (result?.display_name) {
            callback(ll.lat.toFixed(7), ll.lng.toFixed(7), result.display_name);
            setStatus(`${kind === 'pickup' ? 'الاستلام' : 'التسليم'}: ${result.display_name}`);
          } else setStatus('تم حفظ الإحداثيات، لكن تعذر جلب العنوان النصي.');
        }).catch(() => setStatus('تم حفظ الإحداثيات، لكن تعذر جلب العنوان النصي.'));
      };
      const ensureMarker = (kind: 'pickup' | 'dropoff', point: Point) => {
        const lat = Number(point.latitude), lng = Number(point.longitude);
        if (!point.latitude || !point.longitude || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
        const markerRef = kind === 'pickup' ? pickupMarker : dropoffMarker;
        if (!markerRef.current) markerRef.current = L.marker([lat, lng], { draggable: true, icon: makeIcon(kind === 'pickup' ? '#16834a' : '#2563eb', kind === 'pickup' ? 'ا' : 'ت') }).addTo(instance);
        else markerRef.current.setLatLng([lat, lng]);
        markerRef.current.off('dragend');
        markerRef.current.on('dragend', () => syncPoint(kind, markerRef.current));
        return markerRef.current;
      };
      const initialPickup = ensureMarker('pickup', pickup);
      const initialDropoff = ensureMarker('dropoff', dropoff);
      if (initialPickup && initialDropoff) connectorLine.current = L.polyline([initialPickup.getLatLng(), initialDropoff.getLatLng()], { color: '#6550a5', weight: 4, opacity: 0.8, dashArray: '7 7' }).addTo(instance);
      if (initialPickup && initialDropoff) instance.fitBounds(L.featureGroup([initialPickup, initialDropoff]).getBounds().pad(0.25));
      else if (initialPickup || initialDropoff) instance.setView((initialPickup || initialDropoff).getLatLng(), 14);
      instance.on('click', (event: any) => {
        const kind = active.current;
        const markerRef = kind === 'pickup' ? pickupMarker : dropoffMarker;
        const marker = markerRef.current || L.marker(event.latlng, { draggable: true, icon: makeIcon(kind === 'pickup' ? '#16834a' : '#2563eb', kind === 'pickup' ? 'ا' : 'ت') }).addTo(instance);
        markerRef.current = marker;
        marker.setLatLng(event.latlng);
        marker.off('dragend').on('dragend', () => syncPoint(kind, marker));
        if (pickupMarker.current && dropoffMarker.current) {
          const positions = [pickupMarker.current.getLatLng(), dropoffMarker.current.getLatLng()];
          if (!connectorLine.current) connectorLine.current = L.polyline(positions, { color: '#6550a5', weight: 4, opacity: 0.8, dashArray: '7 7' }).addTo(instance);
          else connectorLine.current.setLatLngs(positions);
        }
        syncPoint(kind, marker);
      });
      map.current = instance;
      setReady(true);
    };
    if (window.L) initialize();
    else {
      let script = document.querySelector<HTMLScriptElement>('script[data-leaflet-loader]');
      if (!script) { script = document.createElement('script'); script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'; script.async = true; script.dataset.leafletLoader = 'true'; document.head.appendChild(script); }
      script.addEventListener('load', initialize);
      script.addEventListener('error', () => setStatus('تعذر تحميل الخريطة. يمكنك إعادة المحاولة لاحقاً.'));
      return () => { cancelled = true; script?.removeEventListener('load', initialize); };
    }
    return () => { cancelled = true; map.current?.remove(); map.current = null; pickupMarker.current = null; dropoffMarker.current = null; connectorLine.current = null; };
  }, []);

  useEffect(() => {
    if (!ready || !map.current) return;
    const L = window.L;
    const points = [pickup, dropoff].filter(point => point.latitude && point.longitude).map(point => [Number(point.latitude), Number(point.longitude)]);
    if (points.length === 2) {
      if (!connectorLine.current) connectorLine.current = L.polyline(points, { color: '#6550a5', weight: 4, opacity: 0.8, dashArray: '7 7' }).addTo(map.current);
      else connectorLine.current.setLatLngs(points);
      map.current.fitBounds(L.latLngBounds(points).pad(0.25));
    }
  }, [ready, pickup.latitude, pickup.longitude, dropoff.latitude, dropoff.longitude]);

  async function searchAddress() {
    if (!query.trim()) return;
    setStatus('جارٍ البحث عن العنوان...');
    try {
      const response = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(query.trim())}`);
      if (!response.ok) throw new Error('search_failed');
      const results = await response.json();
      if (!results.length) { setStatus('لم نعثر على العنوان. جرّب كتابة اسم المنطقة والمدينة.'); return; }
      const result = results[0], lat = Number(result.lat), lng = Number(result.lon);
      const callback = selected === 'pickup' ? callbacks.current.onPickupChange : callbacks.current.onDropoffChange;
      callback(lat.toFixed(7), lng.toFixed(7), result.display_name);
      const markerRef = selected === 'pickup' ? pickupMarker : dropoffMarker;
      if (map.current) {
        if (!markerRef.current) {
          const L = window.L;
          const icon = L.divIcon({ className: 'dual-map-marker', html: `<span style="display:grid;place-items:center;width:34px;height:34px;border:3px solid white;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:${selected === 'pickup' ? '#16834a' : '#2563eb'};color:white;font-weight:800">${selected === 'pickup' ? 'ا' : 'ت'}</span>`, iconSize: [34, 34], iconAnchor: [17, 34] });
          markerRef.current = L.marker([lat, lng], { draggable: true, icon }).addTo(map.current);
        } else markerRef.current.setLatLng([lat, lng]);
        markerRef.current.off('dragend').on('dragend', () => {
          const ll = markerRef.current.getLatLng();
          callback(ll.lat.toFixed(7), ll.lng.toFixed(7));
        });
        map.current.setView([lat, lng], 16);
      }
      setStatus(`تم تحديد ${selected === 'pickup' ? 'الاستلام' : 'التسليم'}: ${result.display_name}`);
    } catch { setStatus('تعذر البحث حالياً. تحقق من الاتصال وحاول مجدداً.'); }
  }

  function useCurrentLocation() {
    if (!navigator.geolocation) { setStatus('المتصفح لا يدعم تحديد الموقع.'); return; }
    setStatus('جارٍ تحديد موقع الجهاز...');
    navigator.geolocation.getCurrentPosition(position => {
      const { latitude, longitude } = position.coords;
      const callback = selected === 'pickup' ? callbacks.current.onPickupChange : callbacks.current.onDropoffChange;
      callback(latitude.toFixed(7), longitude.toFixed(7));
      const markerRef = selected === 'pickup' ? pickupMarker : dropoffMarker;
      const L = window.L;
      if (map.current) {
        if (!markerRef.current) {
          const color = selected === 'pickup' ? '#16834a' : '#2563eb';
          const icon = L.divIcon({ className: 'dual-map-marker', html: `<span style="display:grid;place-items:center;width:34px;height:34px;border:3px solid white;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:${color};color:white;font-weight:800">${selected === 'pickup' ? 'ا' : 'ت'}</span>`, iconSize: [34, 34], iconAnchor: [17, 34] });
          markerRef.current = L.marker([latitude, longitude], { draggable: true, icon }).addTo(map.current);
        } else markerRef.current.setLatLng([latitude, longitude]);
        markerRef.current.off('dragend').on('dragend', () => {
          const ll = markerRef.current.getLatLng();
          callback(ll.lat.toFixed(7), ll.lng.toFixed(7));
        });
        map.current.setView([latitude, longitude], 17);
      }
      setStatus(`تم تحديد موقع ${selected === 'pickup' ? 'الاستلام' : 'التسليم'} من جهازك.`);
    }, () => setStatus('تعذر تحديد الموقع. تحقق من إذن الموقع أو اختره يدوياً.'), { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 });
  }

  return <section className="map-picker dual-location-map" aria-label="خريطة الاستلام والتسليم">
    <strong>حدد موقعي الاستلام والتسليم على الخريطة نفسها</strong>
    <div className="dual-map-switch" role="group" aria-label="اختر الموقع الذي تريد تحديده">
      <button type="button" className={selected === 'pickup' ? 'active pickup' : 'pickup'} onClick={() => setSelected('pickup')}>● تحديد الاستلام</button>
      <button type="button" className={selected === 'dropoff' ? 'active dropoff' : 'dropoff'} onClick={() => setSelected('dropoff')}>● تحديد التسليم</button>
    </div>
    <div className="map-picker-tools"><input value={query} onChange={event => setQuery(event.target.value)} placeholder={`ابحث عن عنوان ${selected === 'pickup' ? 'الاستلام' : 'التسليم'}...`} /><button type="button" className="secondary" onClick={() => void searchAddress()}>بحث عن العنوان</button><button type="button" className="secondary" onClick={useCurrentLocation}>موقعي الحالي</button></div>
    <div ref={element} className="map-picker-canvas" role="application" aria-label="خريطة واحدة بعلامتي استلام وتسليم" />
    <p className="map-picker-status" aria-live="polite">{status}</p>
    <div className="dual-map-legend"><span><i className="pickup-dot"/> الاستلام: {pickup.latitude && pickup.longitude ? 'تم التحديد' : 'لم يحدد بعد'}</span><span><i className="dropoff-dot"/> التسليم: {dropoff.latitude && dropoff.longitude ? 'تم التحديد' : 'لم يحدد بعد'}</span></div>
    <small>اختر الاستلام أو التسليم أولاً، ثم انقر على الخريطة أو اسحب العلامة. يمكنك تحديد الموقعين بشكل مستقل.</small>
  </section>;
}
