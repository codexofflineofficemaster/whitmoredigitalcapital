// Keeps only the look of the app for offline use. Pages and account data are never stored.
const C = 'wdc-7', FILES = ['/offline.html', '/site.css', '/fonts/newsreader.woff2', '/fonts/hanken.woff2'];
addEventListener('install', (e) => { e.waitUntil(caches.open(C).then((c) => c.addAll(FILES))); skipWaiting(); });
addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== C).map((x) => caches.delete(x)))).then(() => clients.claim())));
addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(() => caches.match('/offline.html')));
  else if (u.origin === location.origin && FILES.includes(u.pathname)) e.respondWith(fetch(e.request).catch(() => caches.match(u.pathname)));
});
// Alerts for the team's chat app.
addEventListener('push', (e) => {
  let d = {}; try { d = e.data.json(); } catch { /* no content */ }
  e.waitUntil(registration.showNotification(d.title || 'Whitmore Chat', { body: d.body || '', tag: d.tag, renotify: !!d.tag, icon: '/icons/chat-192.png', badge: '/icons/chat-192.png', data: { url: d.url || '/admin/chat' } }));
});
addEventListener('notificationclick', (e) => {
  e.notification.close(); const u = new URL(e.notification.data.url, location.origin);
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then((l) => { const c = l.find((x) => new URL(x.url).pathname === '/admin/chat'); if (c) { c.postMessage({ open: u.hash.slice(1) }); return c.focus(); } return clients.openWindow(u.href); }));
});
