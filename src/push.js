/** Alerts on the phones and computers where the team installed the chat app. They never carry a customer's words. */
import { generateVAPIDKeys, sendNotification } from 'web-push';
import { all, one, run, now, setting, setSetting } from './db.js';
import { SITE_URL, PROD } from './env.js';
import { report } from './health.js';

/** Only the push services of the browser makers. The address comes from a browser, so anything else is refused. */
const SERVICES = /(^|\.)(fcm\.googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;
function keys() {
  if (!setting('push_public')) { const k = generateVAPIDKeys(); setSetting('push_private', k.privateKey); setSetting('push_public', k.publicKey); }
  return { subject: PROD ? SITE_URL : 'https://example.com', publicKey: setting('push_public'), privateKey: setting('push_private') };
}
export const publicKey = () => keys().publicKey;
export function subscribe(adminId, sub) {
  let u; try { u = new URL(sub?.endpoint); } catch { return false; }
  if (u.protocol !== 'https:' || u.port || !SERVICES.test(u.hostname) || typeof sub.keys?.p256dh !== 'string' || typeof sub.keys?.auth !== 'string' || JSON.stringify(sub).length > 2000) return false;
  run('INSERT INTO devices(admin_id,endpoint,keys,created) VALUES(?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET admin_id=excluded.admin_id,keys=excluded.keys', adminId, u.href, JSON.stringify({ p256dh: sub.keys.p256dh, auth: sub.keys.auth }), now());
  return true;
}
export const unsubscribe = (adminId, endpoint) => run('DELETE FROM devices WHERE admin_id=? AND endpoint=?', adminId, String(endpoint || ''));
/** Send to one admin, or to everyone who may answer tickets. */
export async function alertTeam({ title, body, url, tag }, adminId = null, send = sendNotification) {
  const list = all('SELECT d.*,a.role,a.perms FROM devices d JOIN admins a ON a.id=d.admin_id WHERE a.disabled=0').filter((d) => (adminId ? d.admin_id === adminId : true) && (d.role === 'super' || JSON.parse(d.perms).includes('tickets')));
  await Promise.all(list.map(async (d) => {
    try { await send({ endpoint: d.endpoint, keys: JSON.parse(d.keys) }, JSON.stringify({ title, body, url, tag }), { vapidDetails: keys(), TTL: 3600, urgency: 'high', timeout: 15000 }); report('push'); } catch (e) {
      // The person removed the app or blocked alerts on that device.
      if ([404, 410].includes(e.statusCode)) run('DELETE FROM devices WHERE id=?', d.id); else report('push', e);
    }
  }));
}
export const devices = (adminId) => one('SELECT count(*) n FROM devices WHERE admin_id=?', adminId).n;
