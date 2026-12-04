import { useEffect, useRef, useState } from 'react';

declare global {
  interface Window { L?: any; }
}

type Props = {
  latitude: string;
  longitude: string;
  onChange: (latitude: string, longitude: string, address?: string) => void;
  title?: string;
};

const DEFAULT_CENTER: [number, number] = [33.5138, 36.2765];

export default function MapPicker({ latitude, longitude, onChange, title = 'حدد الموقع على الخريطة' }: Props) {
  const mapElement = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const markerRef = useRef<any>(null);
  const [ready, setReady] = useState(false);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('انقر على الخريطة أو حرّك العلامة لتحديد الموقع بدقة.');

  useEffect(() => {
    let cancelled = false;
    const initialize = () => {
      if (cancelled || !window.L || !mapElement.current || mapRef.current) return;
      const L = window.L;
      const lat = Number(latitude), lng = Number(longitude);
      const center: [number, number] = latitude && longitude && Number.isFinite(lat) && Number.isFinite(lng)
        ? [lat, lng] : DEFAULT_CENTER;
      const map = L.map(mapElement.current, { scrollWheelZoom: true }).setView(center, 13);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap contributors',
      }).addTo(map);
      const marker = L.marker(center, { draggable: true }).addTo(map);
      const publish = async (point: any) => {
        const ll = point.getLatLng();
        onChange(ll.lat.toFixed(7), ll.lng.toFixed(7));
        setStatus(`الموقع المحدد: ${ll.lat.toFixed(5)}, ${ll.lng.toFixed(5)} — جارٍ جلب العنوان النصي...`);
        try {
          const response = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${ll.lat}&lon=${ll.lng}`);
          if (response.ok) {
            const result = await response.json();
            if (result.display_name) {
              onChange(ll.lat.toFixed(7), ll.lng.toFixed(7), result.display_name);
              setStatus(`الموقع المحدد: ${result.display_name}`);
              return;
            }
          }
        } catch { /* Coordinates remain valid even if reverse geocoding is unavailable. */ }
        setStatus(`الموقع المحدد: ${ll.lat.toFixed(5)}, ${ll.lng.toFixed(5)}. تعذر جلب العنوان النصي.`);
      };
      map.on('click', (event: any) => {
        marker.setLatLng(event.latlng);
        publish(marker);
      });
      marker.on('dragend', () => publish(marker));
      mapRef.current = map;
      markerRef.current = marker;
      setReady(true);
      if (latitude && longitude) publish(marker);
    };

    if (window.L) initialize();
    else {
      let script = document.querySelector<HTMLScriptElement>('script[data-leaflet-loader]');
      if (!script) {
        script = document.createElement('script');
        script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
        script.async = true;
        script.dataset.leafletLoader = 'true';
        document.head.appendChild(script);
      }
      script.addEventListener('load', initialize);
      script.addEventListener('error', () => setStatus('تعذر تحميل مكتبة الخريطة. يمكنك إدخال الإحداثيات يدوياً.'));
      if (window.L) initialize();
      return () => { cancelled = true; script?.removeEventListener('load', initialize); };
    }
    return () => { cancelled = true; if (mapRef.current) { mapRef.current.remove(); mapRef.current = null; markerRef.current = null; } };
  }, []);

  useEffect(() => {
    if (!ready || !mapRef.current || !markerRef.current) return;
    const lat = Number(latitude), lng = Number(longitude);
    if (latitude && longitude && Number.isFinite(lat) && Number.isFinite(lng)) {
      const current = markerRef.current.getLatLng();
      if (Math.abs(current.lat - lat) > 0.000001 || Math.abs(current.lng - lng) > 0.000001) {
        const point = [lat, lng];
        markerRef.current.setLatLng(point);
        mapRef.current.setView(point, Math.max(mapRef.current.getZoom(), 15));
      }
    }
  }, [latitude, longitude, ready]);

  async function searchAddress() {
    if (!query.trim()) return;
    setStatus('جارٍ البحث عن العنوان...');
    try {
      const response = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(query.trim())}`);
      if (!response.ok) throw new Error('search_failed');
      const results = await response.json();
      if (!results.length) { setStatus('لم نعثر على العنوان. جرّب كتابة اسم المنطقة والمدينة.'); return; }
      const result = results[0];
      const lat = Number(result.lat), lng = Number(result.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw new Error('invalid_coordinates');
      onChange(lat.toFixed(7), lng.toFixed(7), result.display_name);
      if (mapRef.current && markerRef.current) {
        markerRef.current.setLatLng([lat, lng]);
        mapRef.current.setView([lat, lng], 16);
      }
      setStatus(`تم العثور على: ${result.display_name}`);
    } catch {
      setStatus('تعذر البحث حالياً. تحقق من الاتصال أو حدد الموقع يدوياً على الخريطة.');
    }
  }

  function useCurrentLocation() {
    if (!navigator.geolocation) { setStatus('المتصفح لا يدعم تحديد الموقع.'); return; }
    setStatus('جارٍ تحديد موقع الجهاز...');
    navigator.geolocation.getCurrentPosition(position => {
      const lat = position.coords.latitude, lng = position.coords.longitude;
      onChange(lat.toFixed(7), lng.toFixed(7));
      if (mapRef.current && markerRef.current) {
        markerRef.current.setLatLng([lat, lng]);
        mapRef.current.setView([lat, lng], 17);
      }
      setStatus(`تم تحديد موقع الجهاز بدقة تقريبية ${Math.round(position.coords.accuracy)} متر.`);
    }, () => setStatus('لم نتمكن من تحديد الموقع. تحقق من إذن الموقع أو اختره يدوياً.'), {
      enableHighAccuracy: true, timeout: 12000, maximumAge: 30000,
    });
  }

  return <section className="map-picker" aria-label={title}>
    <strong>{title}</strong>
    <div className="map-picker-tools">
      <input value={query} onChange={event => setQuery(event.target.value)} placeholder="ابحث عن شارع أو حي أو مدينة..." />
      <button type="button" className="secondary" onClick={() => void searchAddress()}>بحث عن العنوان</button>
      <button type="button" className="secondary" onClick={useCurrentLocation}>موقعي الحالي</button>
    </div>
    <div ref={mapElement} className="map-picker-canvas" role="application" aria-label="خريطة تفاعلية لاختيار الموقع" />
    <p className="map-picker-status" aria-live="polite">{status}</p>
    <small>يمكنك النقر على الخريطة أو سحب العلامة. يلزم السماح بالموقع لاستخدام موقع الجهاز، ويعمل ذلك عبر HTTPS أو localhost.</small>
  </section>;
}
