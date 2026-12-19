const CACHE = 'sprint-books-v2';
const SHELL = [
  './index.html',
  './style.css?v=offline2',
  './app.js?v=offline2',
  './data/index.js?v=offline2',
  './manifest.json',
  './offline-files.json',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png',
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // The plain page address can sit in a short network cache. A new address gets the new page.
    const fresh = await fetch('./index.html?v=offline2', { cache: 'reload' }).catch(() => null);
    if (fresh && fresh.ok) {
      const copy = fresh.clone();
      await cache.put('./index.html', fresh);
      await cache.put(new URL('./', self.registration.scope).href, copy);
    }
    await Promise.all(SHELL.filter(url => url !== './index.html').map(url => cache.add(url).catch(() => null)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'skipWait') self.skipWaiting();
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/sw.js')) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(request);
    if (cached) return cached;
    try {
      const response = await fetch(request);
      if (response && response.ok && !response.redirected) cache.put(request, response.clone());
      return response;
    } catch (error) {
      if (request.mode === 'navigate') {
        const home = await cache.match('./index.html') || await cache.match(new URL('./', self.registration.scope).href);
        if (home) return home;
      }
      return new Response('Open Sprint Books on Wi-Fi and leave it open until it says the books are saved.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }
  })());
});
