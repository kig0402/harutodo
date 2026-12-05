const CACHE = 'haru-mobile-v263';
const APP_ROOT = new URL('./', self.registration.scope);
const CORE = ['', 'index.html', 'styles.css', 'stats.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png']
  .map(path => new URL(path, APP_ROOT).href);
const APP_INDEX = new URL('index.html', APP_ROOT).href;

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(CORE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SET_BADGE' && self.registration) {
    if (typeof self.registration.clearAppBadge === 'function') {
      self.registration.clearAppBadge().catch(() => {});
    }
  }
  if (event.data && event.data.type === 'CACHE_THEME' && Array.isArray(event.data.urls)) {
    const urls = event.data.urls.map(u => new URL(u, APP_ROOT).href);
    event.waitUntil(
      caches.open(CACHE).then(async cache => {
        for (const u of urls) {
          const hit = await cache.match(u);
          if (!hit) {
            try { await cache.add(u); } catch (_) {}
          }
        }
      })
    );
  }
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (_) { return; }
  if (url.origin !== self.location.origin) return;

  if (url.pathname.includes('/assets/')) {
    event.respondWith(
      caches.open(CACHE).then(async cache => {
        const cached = await cache.match(req);
        if (cached) return cached;
        const res = await fetch(req);
        if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
        return res;
      })
    );
    return;
  }

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() => caches.match(APP_INDEX))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then(cached => cached || fetch(req))
  );
});
