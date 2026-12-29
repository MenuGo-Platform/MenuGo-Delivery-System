import { useEffect, useRef } from 'react';

declare global { interface Window { L?: any } }

export type OperationsMapDriver = {
  driver_id: string;
  driver_name: string;
  availability_status: string;
  location_latitude: number | null;
  location_longitude: number | null;
  location_received_at: string | null;
  location_fresh: boolean;
  active_order_number: number | null;
};

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character] ?? character);
}

const statusLabel: Record<string, string> = {
  available: 'متاح', busy: 'مشغول', offered: 'لديه عرض بانتظار الرد', paused: 'متوقف مؤقتاً', offline: 'غير متصل',
};

export default function OperationsMap({ drivers }: { drivers: OperationsMapDriver[] }) {
  const element = useRef<HTMLDivElement | null>(null);
  const map = useRef<any>(null);
  const markers = useRef<any[]>([]);
  const driversRef = useRef(drivers);
  driversRef.current = drivers;

  useEffect(() => {
    let cancelled = false;
    const renderMarkers = () => {
      if (!map.current || !window.L) return;
      markers.current.forEach((marker) => marker.remove());
      markers.current = [];
      const L = window.L;
      const eligible = driversRef.current.filter((driver) => {
        if (!['available', 'busy', 'offered', 'paused', 'offline'].includes(driver.availability_status)
          || driver.location_latitude === null || driver.location_longitude === null || !driver.location_received_at) return false;
        const age = Date.now() - new Date(driver.location_received_at).getTime();
        return age >= -30000 && age <= 24 * 60 * 60 * 1000;
      });
      eligible.forEach((driver) => {
        const ageMs = Math.max(0, Date.now() - new Date(driver.location_received_at!).getTime());
        const fresh = driver.location_fresh && ageMs <= 90000;
        const color = !fresh || driver.availability_status === 'offline' ? '#68727e'
          : driver.availability_status === 'available' ? '#16834a'
            : driver.availability_status === 'busy' ? '#3157a4' : '#a16b12';
        const marker = L.circleMarker([driver.location_latitude, driver.location_longitude], {
          radius: 9, color, weight: 2, fillColor: color, fillOpacity: fresh ? 0.85 : 0.45,
        }).addTo(map.current);
        const order = driver.active_order_number ? ` · الطلب #${driver.active_order_number}` : '';
        const freshness = fresh ? 'موقع حديث' : `آخر موقع معروف · منذ ${Math.max(1, Math.floor(ageMs / 60000))} دقيقة`;
        marker.bindPopup(`<strong>${escapeHtml(driver.driver_name || 'سائق')}</strong><br>${escapeHtml(statusLabel[driver.availability_status] ?? driver.availability_status)}${escapeHtml(order)}<br><small>${escapeHtml(freshness)} · ${escapeHtml(new Date(driver.location_received_at!).toLocaleTimeString('ar-SY-u-nu-latn'))}</small>`);
        markers.current.push(marker);
      });
      if (markers.current.length === 1) map.current.setView(markers.current[0].getLatLng(), 13);
      else if (markers.current.length > 1) map.current.fitBounds(L.featureGroup(markers.current).getBounds().pad(0.18), { maxZoom: 14 });
    };
    const initialize = () => {
      if (cancelled || !window.L || !element.current || map.current) return;
      const L = window.L;
      map.current = L.map(element.current).setView([33.5138, 36.2765], 6);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19, attribution: '&copy; OpenStreetMap contributors',
      }).addTo(map.current);
      renderMarkers();
    };

    if (!document.querySelector('link[data-live-leaflet]')) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
      link.dataset.liveLeaflet = 'true';
      document.head.appendChild(link);
    }
    if (window.L) initialize();
    else {
      let script = document.querySelector<HTMLScriptElement>('script[data-live-leaflet]');
      if (!script) {
        script = document.createElement('script');
        script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
        script.dataset.liveLeaflet = 'true';
        document.body.appendChild(script);
      }
      script.addEventListener('load', initialize);
    }
    return () => {
      cancelled = true;
      markers.current.forEach((marker) => marker.remove());
      markers.current = [];
      if (map.current) { map.current.remove(); map.current = null; }
    };
  }, []);

  useEffect(() => {
    if (!map.current || !window.L) return;
    markers.current.forEach((marker) => marker.remove());
    markers.current = [];
    const L = window.L;
    const eligible = drivers.filter((driver) => {
        if (!['available', 'busy', 'offered', 'paused', 'offline'].includes(driver.availability_status)
          || driver.location_latitude === null || driver.location_longitude === null || !driver.location_received_at) return false;
      const age = Date.now() - new Date(driver.location_received_at).getTime();
      return age >= -30000 && age <= 24 * 60 * 60 * 1000;
      });
    eligible.forEach((driver) => {
      const ageMs = Math.max(0, Date.now() - new Date(driver.location_received_at!).getTime());
      const fresh = driver.location_fresh && ageMs <= 90000;
      const color = !fresh || driver.availability_status === 'offline' ? '#68727e'
          : driver.availability_status === 'available' ? '#16834a'
            : driver.availability_status === 'busy' ? '#3157a4' : '#a16b12';
      const marker = L.circleMarker([driver.location_latitude, driver.location_longitude], {
        radius: 9, color, weight: 2, fillColor: color, fillOpacity: fresh ? 0.85 : 0.45,
      }).addTo(map.current);
      const order = driver.active_order_number ? ` · الطلب #${driver.active_order_number}` : '';
      const freshness = fresh ? 'موقع حديث' : `آخر موقع معروف · منذ ${Math.max(1, Math.floor(ageMs / 60000))} دقيقة`;
      marker.bindPopup(`<strong>${escapeHtml(driver.driver_name || 'سائق')}</strong><br>${escapeHtml(statusLabel[driver.availability_status] ?? driver.availability_status)}${escapeHtml(order)}<br><small>${escapeHtml(freshness)} · ${escapeHtml(new Date(driver.location_received_at!).toLocaleTimeString('ar-SY-u-nu-latn'))}</small>`);
      markers.current.push(marker);
      });
    if (markers.current.length === 1) map.current.setView(markers.current[0].getLatLng(), 13);
    else if (markers.current.length > 1) map.current.fitBounds(L.featureGroup(markers.current).getBounds().pad(0.18), { maxZoom: 14 });
  }, [drivers]);

  return <div ref={element} style={{ width: '100%', height: 390, borderRadius: 14, overflow: 'hidden', background: '#eef2f5' }} />;
}
