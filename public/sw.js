// Keeps only the look of the app for offline use. Pages and account data are never stored.
const C = 'wdc-2', FILES = ['/offline.html', '/site.css', '/fonts/newsreader.woff2', '/fonts/hanken.woff2'];
addEventListener('install', (e) => { e.waitUntil(caches.open(C).then((c) => c.addAll(FILES))); skipWaiting(); });
addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== C).map((x) => caches.delete(x)))).then(() => clients.claim())));
addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(() => caches.match('/offline.html')));
  else if (u.origin === location.origin && FILES.includes(u.pathname)) e.respondWith(fetch(e.request).catch(() => caches.match(u.pathname)));
});
