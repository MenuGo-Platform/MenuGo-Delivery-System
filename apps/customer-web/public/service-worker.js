const CACHE_NAME = 'menugo-shell-v2';
const APP_SHELL = ['/', '/offline.html', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon-maskable-512.png', '/brand/menugo-mark.png'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (/\/(rest\/v1|auth\/v1|functions\/v1|storage\/v1|realtime\/v1)\//.test(url.pathname)) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then(response => {
      if (response.ok) {
        const copy = response.clone();
        void caches.open(CACHE_NAME).then(cache => cache.put('/', copy));
      }
      return response;
    }).catch(async () => (await caches.match('/')) || (await caches.match('/offline.html'))));
    return;
  }
  if (url.pathname.startsWith('/assets/') || /\.(?:js|css|woff2?|png|svg|webp|ico)$/.test(url.pathname)) {
    event.respondWith(caches.match(request).then(cached => cached || fetch(request).then(response => {
      if (response.ok) {
        const copy = response.clone();
        void caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
      }
      return response;
    })));
  }
});

self.addEventListener('push', event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch {
    payload = { title: 'إشعار جديد من MenuGo', body: event.data ? event.data.text() : '' };
  }
  const title = typeof payload.title === 'string' && payload.title ? payload.title : 'إشعار جديد من MenuGo';
  const options = {
    body: typeof payload.body === 'string' ? payload.body : '',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    image: typeof payload.imageUrl === 'string' ? payload.imageUrl : undefined,
    dir: 'rtl',
    lang: 'ar',
    tag: payload.campaignId ? `menugo-campaign-${payload.campaignId}` : 'menugo-notification',
    renotify: false,
    data: {
      campaignId: typeof payload.campaignId === 'string' ? payload.campaignId : null,
      actionUrl: typeof payload.actionUrl === 'string' ? payload.actionUrl : '/',
    },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const data = event.notification.data || {};
  const campaignId = typeof data.campaignId === 'string' ? data.campaignId : '';
  const target = new URL('/', self.location.origin);
  if (campaignId) target.searchParams.set('mg_campaign', campaignId);
  if (typeof data.actionUrl === 'string' && data.actionUrl) {
    try {
      const safeTarget = new URL(data.actionUrl, self.location.origin);
      if (safeTarget.protocol === 'https:' || safeTarget.origin === self.location.origin) {
        target.searchParams.set('mg_target', safeTarget.href);
      }
    } catch { /* Keep the customer on the home page for malformed links. */ }
  }
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if ('focus' in client) {
        await client.focus();
        if ('navigate' in client) await client.navigate(target.href);
        return;
      }
    }
    await self.clients.openWindow(target.href);
  })());
});
