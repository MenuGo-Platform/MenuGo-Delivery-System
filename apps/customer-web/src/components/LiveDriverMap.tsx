import { useEffect, useRef, useState } from 'react';

declare global { interface Window { L?: any } }
type Props = { latitude: number; longitude: number; heading?: number | null };
export default function LiveDriverMap({ latitude, longitude, heading }: Props) {
  const element = useRef<HTMLDivElement | null>(null);
  const map = useRef<any>(null);
  const marker = useRef<any>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const init = () => {
      if (cancelled || !window.L || !element.current || map.current) return;
      const L = window.L;
      const instance = L.map(element.current).setView([latitude, longitude], 15);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19, attribution: '&copy; OpenStreetMap contributors',
      }).addTo(instance);
      marker.current = L.marker([latitude, longitude]).addTo(instance)
        .bindPopup('موقع السائق');
      map.current = instance;
      setReady(true);
    };
    if (!document.querySelector('link[data-live-leaflet]')) {
      const link = document.createElement('link');
      link.rel = 'stylesheet'; link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
      link.dataset.liveLeaflet = 'true'; document.head.appendChild(link);
    }
    if (window.L) init();
    else {
      let script = document.querySelector<HTMLScriptElement>('script[data-live-leaflet]');
      if (!script) {
        script = document.createElement('script');
        script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
        script.dataset.liveLeaflet = 'true'; document.body.appendChild(script);
      }
      script.addEventListener('load', init);
    }
    return () => { cancelled = true; if (map.current) { map.current.remove(); map.current = null; marker.current = null; } };
  }, []);
  useEffect(() => {
    if (!ready || !map.current || !marker.current) return;
    marker.current.setLatLng([latitude, longitude]);
    map.current.setView([latitude, longitude], map.current.getZoom() < 13 ? 15 : map.current.getZoom());
  }, [latitude, longitude, heading, ready]);
  return <div ref={element} style={{ width: '100%', height: 300, borderRadius: 14, overflow: 'hidden', background: '#eef2f5' }} aria-label="خريطة موقع السائق" />;
}
