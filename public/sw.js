// Keeps the look of the app on the phone, so that it opens quickly. The server puts NAME, KEEP and OFFLINE above this line.
// Only the files on those two lists are ever stored. Pages, balances and anything from an account always come from the server.
addEventListener('install', (e) => { e.waitUntil(caches.open(NAME).then((c) => c.addAll(OFFLINE.map((u) => new Request(u, { cache: 'reload' }))))); skipWaiting(); });
addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== NAME) await caches.delete(k);
  await registration.navigationPreload?.enable();
  await clients.claim();
})()));

const offline = async (sent) => {
  const r = await caches.match('/offline.html'); if (!r) return Response.error();
  // Something was being sent when the connection was lost. It may have arrived, so the page must not say that nothing changed.
  return sent ? new Response((await r.text()).replace('<body>', '<body class="sent">'), { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'self'" } }) : r;
};
const kept = async (e, u) => {
  const c = await caches.open(NAME), hit = await c.match(u); if (hit) return hit;
  const r = await fetch(e.request); if (r.ok && r.status === 200) e.waitUntil(c.put(u, r.clone()));
  return r;
};
addEventListener('fetch', (e) => {
  const q = e.request, url = new URL(q.url), u = url.pathname + url.search;
  if (q.mode === 'navigate') return e.respondWith((async () => { try { return (await e.preloadResponse) || await fetch(q); } catch { return offline(q.method !== 'GET'); } })());
  if (q.method !== 'GET' || url.origin !== location.origin) return;
  if (KEEP.includes(u)) e.respondWith(kept(e, u));
  else if (OFFLINE.includes(u)) e.respondWith(fetch(q).catch(() => caches.match(u)));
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
