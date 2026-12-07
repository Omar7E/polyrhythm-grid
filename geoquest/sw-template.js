// GeoQuest service worker. The build (vite.config.ts) fills in VERSION, SHELL and FLAGS.
const VERSION = __VERSION__;
const SHELL = __SHELL__;   // index.html, hashed JS/CSS, the map, manifest and icons
const FLAGS = __FLAGS__;   // all flag SVGs, cached in the background after install
const SHELL_CACHE = `gq-shell-${VERSION}`;
const DATA_CACHE = 'gq-data-v1'; // flags and fonts: kept across versions

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('gq-shell-') && key !== SHELL_CACHE) await caches.delete(key);
    await self.clients.claim();
    // Warm the flag cache without holding up activation, so flag games work offline too.
    const data = await caches.open(DATA_CACHE);
    const have = new Set((await data.keys()).map((r) => new URL(r.url).pathname));
    const todo = FLAGS.filter((f) => !have.has(f));
    const worker = async () => { for (let f; (f = todo.shift()); ) await data.add(f).catch(() => {}); };
    await Promise.all(Array.from({ length: 10 }, worker)); // 10 downloads at a time
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Google Fonts: serve from cache, refresh in the background.
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(staleWhileRevalidate(req, DATA_CACHE));
    return;
  }
  if (url.origin !== self.location.origin) return;
  // The API is always live: scores, leaderboards and daily answers must never come from a cache.
  if (url.pathname.startsWith('/api/')) return;

  // Page loads: try the network (fresh deploys), fall back to the cached app shell offline.
  if (req.mode === 'navigate') {
    event.respondWith(fetch(req).catch(async () => (await caches.match('/index.html', { ignoreVary: true })) || Response.error()));
    return;
  }
  if (url.pathname.startsWith('/flags/')) { event.respondWith(cacheFirst(req, DATA_CACHE)); return; }
  event.respondWith(cacheFirst(req, SHELL_CACHE));
});

async function cacheFirst(req, cacheName) {
  const hit = await caches.match(req, { ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) (await caches.open(cacheName)).put(req, res.clone());
  return res;
}

async function staleWhileRevalidate(req, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req, { ignoreVary: true });
  const live = fetch(req).then((res) => { if (res.ok || res.type === 'opaque') cache.put(req, res.clone()); return res; }).catch(() => hit);
  return hit || live;
}
