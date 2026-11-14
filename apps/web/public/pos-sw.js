/* Vantor register service worker (M7b, ADR-028 §6, scope /pos).
 * Keeps the register page and its static files on the device so /pos opens again after the PC
 * restarts without internet. The API is never cached: offline data lives in IndexedDB. */
const CACHE = 'vantor-pos-v3';
const PAGE = '/pos';

// Nothing is fetched while installing (a slow page would hold the worker back): the register page
// is saved on its next load through the worker, its files as they are requested or sent by the page.
self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('vantor-pos-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** The page sends the files it loaded, so the first visit is enough to work offline. */
self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type !== 'warm' || !Array.isArray(data.urls)) return;
  const same = data.urls.filter((u) => {
    try {
      const url = new URL(u, self.location.origin);
      return url.origin === self.location.origin && !url.pathname.startsWith('/api/');
    } catch {
      return false;
    }
  });
  event.waitUntil(caches.open(CACHE).then((c) => Promise.all(same.map((u) => c.add(u).catch(() => undefined)))));
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  // Register pages (/pos, /pos/display): network first (fresh build), the saved copy when offline.
  if (req.mode === 'navigate') {
    const key = url.pathname;
    event.respondWith(
      fetch(req)
        .then((res) => {
          // Clone now: once the page reads the body, a later clone() fails.
          if (res.ok && (key === PAGE || key.startsWith(PAGE + '/'))) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(key, copy));
          }
          return res;
        })
        .catch(() => caches.match(key).then((r) => r || caches.match(PAGE)).then((r) => r || new Response('Kasir offline belum tersimpan di perangkat ini. Sambungkan internet sekali.', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } }))),
    );
    return;
  }

  // Build files are content-hashed: cache first. Other same-origin files: saved copy when offline.
  const immutable = url.pathname.startsWith('/_next/static/');
  event.respondWith(
    caches.match(req).then((hit) => {
      if (hit && immutable) return hit;
      return fetch(req)
        .then((res) => {
          if (res.ok && (immutable || res.type === 'basic')) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => hit || Response.error());
    }),
  );
});
