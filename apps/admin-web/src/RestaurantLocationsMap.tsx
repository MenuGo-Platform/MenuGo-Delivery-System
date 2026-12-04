import { useEffect, useRef } from 'react';

declare global { interface Window { L?: any } }

export type AdminRestaurantLocation = {
  restaurant_id: string;
  restaurant_name: string;
  city: string;
  address_line: string;
  status: string;
  latitude: number | null;
  longitude: number | null;
};

function makePopupContent(location: AdminRestaurantLocation) {
  const root = document.createElement('div');
  root.dir = 'rtl';
  root.style.minWidth = '170px';
  const title = document.createElement('strong');
  title.textContent = location.restaurant_name;
  const city = document.createElement('div');
  city.textContent = location.city || 'المدينة غير محددة';
  const address = document.createElement('div');
  address.textContent = location.address_line || 'العنوان غير محدد';
  const status = document.createElement('small');
  status.textContent = ({ active: 'نشط', paused: 'متوقف مؤقتاً', pending: 'بانتظار المراجعة', suspended: 'موقوف', rejected: 'مرفوض' } as Record<string, string>)[location.status] ?? location.status;
  root.append(title, city, address, status);
  return root;
}

export default function RestaurantLocationsMap({ locations }: { locations: AdminRestaurantLocation[] }) {
  const element = useRef<HTMLDivElement | null>(null);
  const map = useRef<any>(null);
  const markers = useRef<any[]>([]);
  const locationsRef = useRef(locations);
  locationsRef.current = locations;

  useEffect(() => {
    let cancelled = false;
    let script: HTMLScriptElement | null = null;
    const draw = () => {
      if (cancelled || !map.current || !window.L) return;
      markers.current.forEach(marker => marker.remove());
      markers.current = [];
      const validLocations = locationsRef.current.filter(row =>
        typeof row.latitude === 'number' && Number.isFinite(row.latitude) && row.latitude >= -90 && row.latitude <= 90 &&
        typeof row.longitude === 'number' && Number.isFinite(row.longitude) && row.longitude >= -180 && row.longitude <= 180
      );
      validLocations.forEach(row => {
        const marker = window.L.marker([row.latitude, row.longitude]).addTo(map.current)
          .bindPopup(makePopupContent(row));
        markers.current.push(marker);
      });
      if (markers.current.length === 1) map.current.setView(markers.current[0].getLatLng(), 13);
      else if (markers.current.length > 1) {
        map.current.fitBounds(window.L.featureGroup(markers.current).getBounds().pad(0.16), { maxZoom: 14 });
      }
    };
    const initialize = () => {
      if (cancelled || !window.L || !element.current || map.current) return;
      map.current = window.L.map(element.current).setView([33.5138, 36.2765], 6);
      window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap contributors',
      }).addTo(map.current);
      draw();
    };
    if (!document.querySelector('link[data-restaurant-leaflet]')) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
      link.dataset.restaurantLeaflet = 'true';
      document.head.appendChild(link);
    }
    if (window.L) initialize();
    else {
      script = document.querySelector<HTMLScriptElement>('script[data-restaurant-leaflet]');
      if (!script) {
        script = document.createElement('script');
        script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
        script.dataset.restaurantLeaflet = 'true';
        document.body.appendChild(script);
      }
      script.addEventListener('load', initialize);
      script.addEventListener('error', () => { if (!cancelled) console.warn('تعذر تحميل مكتبة الخريطة Leaflet.'); }, { once: true });
    }
    return () => {
      cancelled = true;
      script?.removeEventListener('load', initialize);
      if (map.current) { map.current.remove(); map.current = null; }
      markers.current = [];
    };
  }, []);

  useEffect(() => {
    if (!map.current || !window.L) return;
    markers.current.forEach(marker => marker.remove());
    markers.current = [];
    const validLocations = locations.filter(row =>
      typeof row.latitude === 'number' && Number.isFinite(row.latitude) && row.latitude >= -90 && row.latitude <= 90 &&
      typeof row.longitude === 'number' && Number.isFinite(row.longitude) && row.longitude >= -180 && row.longitude <= 180
    );
    validLocations.forEach(row => {
      markers.current.push(window.L.marker([row.latitude, row.longitude]).addTo(map.current).bindPopup(makePopupContent(row)));
    });
    if (markers.current.length === 1) map.current.setView(markers.current[0].getLatLng(), 13);
    else if (markers.current.length > 1) map.current.fitBounds(window.L.featureGroup(markers.current).getBounds().pad(0.16), { maxZoom: 14 });
  }, [locations]);

  return <div ref={element} role="img" aria-label="خريطة مواقع المطاعم" style={{ width: '100%', height: 430, borderRadius: 14, overflow: 'hidden', background: '#eef2f5' }} />;
}
