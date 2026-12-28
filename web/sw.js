// Permite abrir la app sin internet. Siempre intenta la red primero, para no quedarse con una versión vieja.
const CACHE = 'apero-pos-1';
const ARCHIVOS = ['./', 'index.html', 'app.css', 'app.js', 'store.js', 'demo.js', 'firebase-config.js', 'manifest.webmanifest', 'icono.svg'];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARCHIVOS)));
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  const propio = url.origin === location.origin;
  const externo = (url.host === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/')) || /^fonts\.(googleapis|gstatic)\.com$/.test(url.host);
  if (e.request.method !== 'GET' || !(propio || externo)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const guardado = await cache.match(e.request, { ignoreSearch: propio });
    if (externo && guardado) return guardado; // versiones fijas: no cambian
    const red = fetch(e.request).then((r) => { if (r.ok) cache.put(e.request, r.clone()); return r; });
    if (!guardado) return red;
    red.catch(() => {});
    const espera = new Promise((ok) => setTimeout(() => ok(guardado), 4000));
    return Promise.race([red.catch(() => guardado), espera]);
  })());
});
