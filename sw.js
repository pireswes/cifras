// Rede primeiro, para receber atualizações; sem rede (ou rede lenta), usa a cópia local.
const CACHE = 'cifras-v1';
const FILES = ['./', 'index.html', 'styles.css', 'manifest.webmanifest', 'data/guitar.json', 'icons/icon.svg', 'icons/180.png', 'icons/192.png', 'icons/512.png',
  ...['app', 'chords', 'parser', 'rhythm', 'diagrams', 'store', 'scroller', 'importer'].map((f) => `src/${f}.js`)];

self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('cifras-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || !url.href.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(e.request, { ignoreSearch: true });
    const network = fetch(e.request).then((r) => { if (r.ok) cache.put(e.request, r.clone()); return r; });
    if (!cached) return network;
    network.catch(() => {});
    return Promise.race([network.then((r) => (r.ok ? r : cached), () => cached), new Promise((r) => setTimeout(r, 2500, cached))]);
  })());
});
