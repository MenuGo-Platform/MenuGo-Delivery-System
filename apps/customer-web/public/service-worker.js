const APP_BASE_URL = self.registration.scope;
const APP_BASE = new URL(APP_BASE_URL);
const APP_HOME = new URL('./', APP_BASE_URL).href;
const OFFLINE_PAGE = new URL('offline.html', APP_BASE_URL).href;
const ASSETS_PATH = new URL('assets/', APP_BASE_URL).pathname;
const CACHE_NAME = 'menugo-shell-v3';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll([APP_HOME, OFFLINE_PAGE])
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith('menugo-shell-') && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;

  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  if (url.origin !== self.location.origin) return;

  // Never cache or intercept API/auth/function traffic (rest\/v1|auth\/v1|functions\/v1).
  if (/rest\/v1|auth\/v1|functions\/v1/.test(url.pathname)) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        const cachedPage = await caches.match(request);
        return cachedPage || caches.match(OFFLINE_PAGE);
      })
    );
    return;
  }

  if (url.pathname.startsWith(ASSETS_PATH)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;

        return fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        });
      })
    );
  }
});


self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data ? event.data.text() : '' };
  }

  const title = typeof payload.title === 'string' && payload.title.trim()
    ? payload.title
    : 'MenuGo';
  const options = {
    body: typeof payload.body === 'string' ? payload.body : 'لديك إشعار جديد',
    icon: new URL('icons/icon-192.png', APP_BASE_URL).href,
    badge: new URL('icons/icon-192.png', APP_BASE_URL).href,
    data: { url: typeof payload.url === 'string' ? payload.url : APP_HOME },
    tag: typeof payload.tag === 'string' ? payload.tag : 'menugo-notification',
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const requested = event.notification.data?.url;
  let target = APP_HOME;
  if (typeof requested === 'string') {
    try {
      const candidate = new URL(requested, APP_BASE_URL);
      if (candidate.origin === APP_BASE.origin && candidate.pathname.startsWith(APP_BASE.pathname)) {
        target = candidate.href;
      }
    } catch {
      target = APP_HOME;
    }
  }

  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if (client.url.startsWith(APP_BASE_URL) && 'focus' in client) {
        await client.navigate(target);
        return client.focus();
      }
    }
    return self.clients.openWindow(target);
  })());
});
