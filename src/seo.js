/** Tells search engines about new and changed pages through IndexNow (Bing, Yandex, Naver, Seznam). Google does not take part. */
import { one, run, now, setting, setSetting } from './db.js';
import { publicPages } from './pages.js';
import { SITE_URL } from './env.js';
import { sha, token } from './security.js';

export const indexKey = () => { if (!setting('indexnow_key')) setSetting('indexnow_key', sha(token()).replace(/[^a-z0-9]/gi, '').slice(0, 32)); return setting('indexnow_key'); };
/** What was last sent: for each address, a stamp of its text and the day it changed. */
const known = () => JSON.parse(one("SELECT data FROM feeds WHERE key='indexnow'")?.data || '{}');
export const changedOn = (path) => known()[path]?.[1];
let sending = false;
export async function submit(all = false, live = SITE_URL.startsWith('https://')) {
  if (!live) return { error: 'Only the live website can be sent to search engines.' };
  if (sending) return { sent: 0 }; sending = true;
  try {
    const was = known(), next = Object.fromEntries(publicPages().map((p) => { const s = sha(p.title + p.desc + p.text).slice(0, 12); return [p.path, was[p.path]?.[0] === s ? was[p.path] : [s, now().slice(0, 10)]]; }));
    // Pages that are gone are sent too, so that they are dropped.
    const list = all ? Object.keys(next) : [...Object.keys(next).filter((p) => was[p]?.[0] !== next[p][0]), ...Object.keys(was).filter((p) => !next[p])];
    if (!list.length) return { sent: 0 };
    const key = indexKey(), r = await fetch('https://api.indexnow.org/indexnow', { method: 'POST', signal: AbortSignal.timeout(20000), headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify({ host: new URL(SITE_URL).host, key, keyLocation: `${SITE_URL}/${key}.txt`, urlList: list.map((p) => SITE_URL + p) }) });
    if (!r.ok) throw new Error({ 403: 'The search engines could not read our key file.', 429: 'The search engines asked us to slow down. Try again tomorrow.' }[r.status] || `The search engines answered with an error (${r.status}).`);
    run("INSERT INTO feeds(key,data,fetched,error) VALUES('indexnow',?,?,NULL) ON CONFLICT(key) DO UPDATE SET data=excluded.data,fetched=excluded.fetched,error=NULL", JSON.stringify(next), now());
    return { sent: list.length };
  } catch (e) {
    const error = e.name === 'TimeoutError' || e.message === 'fetch failed' ? 'The search engines could not be reached.' : e.message;
    run("INSERT INTO feeds(key,error) VALUES('indexnow',?) ON CONFLICT(key) DO UPDATE SET error=excluded.error", error); return { error };
  } finally { sending = false; }
}
export const submitChanges = () => setting('indexnow_on') === '1' && SITE_URL.startsWith('https://') && submit();
