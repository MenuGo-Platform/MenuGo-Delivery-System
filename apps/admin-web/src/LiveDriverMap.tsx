import { useEffect, useRef } from 'react';
declare global { interface Window { L?: any } }
export type AdminLiveDriver = { assignment_id: string; order_id: string; order_number: number; driver_id: string; driver_name: string; phone: string | null; latitude: number; longitude: number; accuracy_meters: number | null; recorded_at: string; received_at: string; is_fresh: boolean };
export default function AdminLiveMap({ locations }: { locations: AdminLiveDriver[] }) {
  const element = useRef<HTMLDivElement | null>(null);
  const map = useRef<any>(null);
  const markers = useRef<any[]>([]);
  const locationsRef = useRef(locations);
  locationsRef.current = locations;
  useEffect(() => {
    let cancelled = false;
    const init = () => {
      if (cancelled || !window.L || !element.current || map.current) return;
      const L = window.L;
      map.current = L.map(element.current).setView([33.5138, 36.2765], 6);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(map.current);
      update();
    };
    const update = () => {
      if (!map.current || !window.L) return;
      markers.current.forEach(m => m.remove()); markers.current = [];
      locationsRef.current.filter(x => x.is_fresh && Date.now() - new Date(x.received_at).getTime() <= 90000).forEach(x => {
        const marker = window.L.marker([x.latitude, x.longitude]).addTo(map.current)
          .bindPopup(`${x.driver_name} · الطلب #${x.order_number}`);
        markers.current.push(marker);
      });
      if (markers.current.length) {
        const group = window.L.featureGroup(markers.current);
        map.current.fitBounds(group.getBounds().pad(0.2), { maxZoom: 15 });
      }
    };
    if (!document.querySelector('link[data-live-leaflet]')) {
      const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'; link.dataset.liveLeaflet = 'true'; document.head.appendChild(link);
    }
    if (window.L) init();
    else {
      let script = document.querySelector<HTMLScriptElement>('script[data-live-leaflet]');
      if (!script) { script = document.createElement('script'); script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'; script.dataset.liveLeaflet = 'true'; document.body.appendChild(script); }
      script.addEventListener('load', init);
    }
    return () => { cancelled = true; if (map.current) { map.current.remove(); map.current = null; } };
  }, []);
  useEffect(() => {
    if (!map.current || !window.L) return;
    markers.current.forEach(m => m.remove()); markers.current = [];
    locations.filter(x => x.is_fresh && Date.now() - new Date(x.received_at).getTime() <= 90000).forEach(x => {
      markers.current.push(window.L.marker([x.latitude, x.longitude]).addTo(map.current).bindPopup(`${x.driver_name} · الطلب #${x.order_number}`));
    });
    if (markers.current.length) map.current.fitBounds(window.L.featureGroup(markers.current).getBounds().pad(0.2), { maxZoom: 15 });
  }, [locations]);
  return <div ref={element} style={{ width: '100%', height: 420, borderRadius: 14, overflow: 'hidden', background: '#eef2f5' }} />;
}
