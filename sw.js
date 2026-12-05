const CACHE = 'haru-mobile-v262';
const APP_ROOT = new URL('./', self.registration.scope);
const CORE = ['', 'index.html', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'assets/snoopy-doghouse.png', 'assets/snoopy-friends.png', 'assets/snoopy-meadow.jpg', 'assets/snoopy-walk.jpg', 'assets/xmas-village-bg.jpg', 'assets/xmas-top-sky.jpg', 'assets/xmas-side-house.jpg', 'assets/xmas-corner-cottages.jpg', 'assets/xmas-bottom.jpg', 'assets/winter2-bg.jpg', 'assets/winter2-top.jpg', 'assets/winter2-side.jpg', 'assets/winter2-corner.jpg', 'assets/winter2-bottom.jpg', 'assets/xmas3-bg.jpg', 'assets/xmas3-tree.png', 'assets/xmas3-deer.png', 'assets/xmas3-snowman.png', 'assets/xmas3-bottom.png']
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
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return;

  const isNavigation = event.request.mode === 'navigate' ||
    event.request.destination === 'document' ||
    event.request.url.endsWith('index.html') ||
    event.request.url.endsWith('/');

  if (isNavigation) {
    event.respondWith(
      fetch(event.request).then(response => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then(cache => cache.put(event.request, copy));
        }
        return response;
      }).catch(() => caches.match(event.request).then(cached => cached || caches.match(APP_INDEX)))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then(cached => cached || fetch(event.request).then(response => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE).then(cache => cache.put(event.request, copy));
      }
      return response;
    }))
  );
});
