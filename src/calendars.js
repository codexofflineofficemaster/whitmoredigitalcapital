/**
 * Each salesperson's own Google or Microsoft calendar. We read only when they are busy, never what the entry is about, and we write our calls and meetings there without any customer's name.
 * read(pass, from, to) returns [{ id, starts, ends }]. write(pass, entry, ext) returns the calendar's own number. erase(pass, ext) removes one entry.
 */
import crypto from 'node:crypto';
import { all, one, run, now, lock, setting, audit, db } from './db.js';
import { token, sha } from './security.js';
import { SITE_URL, PROD } from './env.js';
import { report } from './health.js';
import { moment, validZone, office } from './worktime.js';

export const CALLBACK = `${SITE_URL}/admin/meetings/calendar/callback`;
const GUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
async function web(url, o = {}) {
  const r = await fetch(url, { ...o, signal: AbortSignal.timeout(15e3) }); if (r.status === 204) return {};
  const d = await r.json().catch(() => ({})); if (r.ok) return d;
  throw Object.assign(new Error(`The calendar refused this: ${String(d.error_description || d.error?.message || d.error || r.status).split(/[\r\n]/)[0].slice(0, 200)}`), { status: r.status });
}
const json = (pass, method, body, extra) => ({ method, headers: { authorization: `Bearer ${pass}`, ...(body ? { 'content-type': 'application/json' } : {}), ...extra }, body: body && JSON.stringify(body) });
const GOOGLE = 'https://www.googleapis.com/calendar/v3/calendars/primary', GRAPH = 'https://graph.microsoft.com/v1.0';
const end = (e) => new Date(Date.parse(e.starts) + e.minutes * 60e3).toISOString();
const tenant = () => setting('calendar_ms_tenant') || 'common';
/** For tests and trying things out. */
export const simCalendar = { busy: [], entries: new Map(), fail: false };
const down = () => { if (simCalendar.fail) throw new Error('The simulated calendar is down.'); };
const KINDS = {
  google: {
    name: 'Google', keys: () => [setting('calendar_google_id'), setting('calendar_google_secret')], auth: () => 'https://accounts.google.com/o/oauth2/v2/auth', token: () => 'https://oauth2.googleapis.com/token',
    scope: 'https://www.googleapis.com/auth/calendar.events', extra: { access_type: 'offline', prompt: 'consent' },
    async read(pass, from, to) {
      const out = []; let page = '';
      for (let i = 0; i < 20; i++) {
        const d = await web(`${GOOGLE}/events?${new URLSearchParams({ timeMin: from, timeMax: to, singleEvents: 'true', maxResults: '2500', fields: 'timeZone,nextPageToken,items(id,status,transparency,start,end)', ...(page && { pageToken: page }) })}`, json(pass, 'GET')), zone = validZone(d.timeZone) ? d.timeZone : office(), at = (x) => (x.dateTime ? new Date(x.dateTime).toISOString() : moment(`${x.date}T00:00`, zone) || `${x.date}T00:00:00.000Z`);
        for (const e of d.items || []) if (e.status !== 'cancelled' && e.transparency !== 'transparent' && e.start && e.end) out.push({ id: e.id, starts: at(e.start), ends: at(e.end) });
        page = d.nextPageToken; if (!page) return out;
      }
      throw new Error('The calendar has too many entries to read.');
    },
    write: async (pass, e, ext) => {
      const body = { summary: e.title, description: e.text, start: { dateTime: e.starts }, end: { dateTime: end(e) }, status: 'confirmed' };
      if (ext) return (await web(`${GOOGLE}/events/${encodeURIComponent(ext)}`, json(pass, 'PATCH', body))).id;
      // Our own number for the entry, so that a repeated request never makes a second one.
      try { return (await web(`${GOOGLE}/events`, json(pass, 'POST', { id: e.code, ...body }))).id; } catch (x) { if (x.status === 409) return (await web(`${GOOGLE}/events/${e.code}`, json(pass, 'PATCH', body))).id; throw x; }
    },
    erase: (pass, ext) => web(`${GOOGLE}/events/${encodeURIComponent(ext)}`, json(pass, 'DELETE')),
  },
  microsoft: {
    name: 'Microsoft', keys: () => [setting('calendar_ms_id'), setting('calendar_ms_secret')], auth: () => `https://login.microsoftonline.com/${tenant()}/oauth2/v2.0/authorize`, token: () => `https://login.microsoftonline.com/${tenant()}/oauth2/v2.0/token`,
    scope: 'offline_access Calendars.ReadWrite', extra: { prompt: 'select_account' },
    async read(pass, from, to) {
      const out = []; let url = `${GRAPH}/me/calendarView?${new URLSearchParams({ startDateTime: from, endDateTime: to, $select: 'id,start,end,showAs,isCancelled', $top: '500' })}`;
      for (let i = 0; i < 20; i++) {
        const d = await web(url, json(pass, 'GET', null, { prefer: 'outlook.timezone="UTC", IdType="ImmutableId"' }));
        for (const e of d.value || []) if (!e.isCancelled && !['free', 'workingElsewhere'].includes(e.showAs)) out.push({ id: e.id, starts: new Date(`${e.start.dateTime.slice(0, 19)}Z`).toISOString(), ends: new Date(`${e.end.dateTime.slice(0, 19)}Z`).toISOString() });
        url = d['@odata.nextLink']; if (!url) return out; if (!url.startsWith(`${GRAPH}/`)) break;
      }
      throw new Error('The calendar has too many entries to read.');
    },
    write: async (pass, e, ext) => (await web(`${GRAPH}/me/events${ext ? `/${encodeURIComponent(ext)}` : ''}`, json(pass, ext ? 'PATCH' : 'POST', { ...(ext ? {} : { transactionId: e.code }), subject: e.title, body: { contentType: 'text', content: e.text }, start: { dateTime: e.starts.slice(0, 19), timeZone: 'UTC' }, end: { dateTime: end(e).slice(0, 19), timeZone: 'UTC' }, showAs: 'busy' }, { prefer: 'IdType="ImmutableId"' }))).id,
    erase: (pass, ext) => web(`${GRAPH}/me/events/${encodeURIComponent(ext)}`, json(pass, 'DELETE', null, { prefer: 'IdType="ImmutableId"' })),
  },
  simulated: {
    name: 'Simulation', keys: () => ['x', 'x'],
    async read() { down(); return [...simCalendar.busy, ...[...simCalendar.entries].map(([id, e]) => ({ id, starts: e.starts, ends: end(e) }))]; },
    async write(_p, e, ext) { down(); simCalendar.entries.set(ext || e.code, e); return ext || e.code; }, async erase(_p, ext) { down(); simCalendar.entries.delete(ext); },
  },
};
export const kinds = () => Object.entries(KINDS).filter(([k, x]) => (k === 'simulated' ? !PROD : x.keys()[0] && x.keys()[1])).map(([k, x]) => [k, x.name]);
export const calendarName = (k) => KINDS[k]?.name || k;
export const calendarOf = (id) => one('SELECT * FROM meeting_calendars WHERE admin_id=?', id);

// ---- Signing in. The same careful steps as for the mailbox in microsoft.js.
const started = new Map(), passes = new Map();
const wrong = (m) => { throw Object.assign(new Error(m), { status: 400 }); };
export function startSignIn(kind, admin) {
  if (!kinds().some(([k]) => k === kind)) wrong('This calendar is not set up yet.');
  if (kind === 'simulated') { save(admin, kind, 'simulated'); return '/admin/meetings?ok=1'; }
  for (const [k, v] of started) if (v.until < Date.now() || v.admin === admin.id) started.delete(k);
  const state = token(), verifier = token(48), x = KINDS[kind]; started.set(state, { kind, admin: admin.id, verifier, until: Date.now() + 10 * 60e3 });
  return `${x.auth()}?${new URLSearchParams({ client_id: x.keys()[0], response_type: 'code', redirect_uri: CALLBACK, scope: x.scope, state, code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', ...x.extra })}`;
}
const ask = (kind, body) => { const x = KINDS[kind], [client_id, client_secret] = x.keys(); return web(x.token(), { method: 'POST', body: new URLSearchParams({ client_id, client_secret, ...body }) }); };
export async function finishSignIn(admin, q) {
  const s = started.get(String(q.state)); started.delete(String(q.state)); if (!s || s.admin !== admin.id || s.until < Date.now()) wrong('That sign-in took too long or was not started here. Please try again.');
  if (q.error || !q.code) wrong('The sign-in was cancelled, or the permission was not given.');
  const d = await ask(s.kind, { grant_type: 'authorization_code', code: String(q.code), redirect_uri: CALLBACK, code_verifier: s.verifier }); if (!d.refresh_token) wrong('The calendar gave no lasting permission. Please try again.');
  save(admin, s.kind, d.refresh_token); await syncOne(calendarOf(admin.id));
}
function save(admin, kind, refresh) { run("INSERT INTO meeting_calendars(admin_id,kind,refresh,created) VALUES(?,?,?,?) ON CONFLICT(admin_id) DO UPDATE SET kind=excluded.kind,refresh=excluded.refresh,error=NULL,synced=NULL", admin.id, kind, lock(refresh), now()); passes.delete(admin.id); run('DELETE FROM meeting_links WHERE admin_id=?', admin.id); audit(admin, 'Connected a calendar', KINDS[kind].name); }
export function disconnect(admin) { run('DELETE FROM meeting_calendars WHERE admin_id=?', admin.id); run('DELETE FROM meeting_busy WHERE admin_id=?', admin.id); run('DELETE FROM meeting_links WHERE admin_id=?', admin.id); passes.delete(admin.id); audit(admin, 'Disconnected a calendar'); }
async function pass(c) {
  if (c.kind === 'simulated') return 'x'; const p = passes.get(c.admin_id); if (p?.until > Date.now()) return p.value;
  const d = await ask(c.kind, { grant_type: 'refresh_token', refresh_token: c.refresh, ...(c.kind === 'microsoft' ? { scope: KINDS.microsoft.scope } : {}) });
  if (d.refresh_token) run('UPDATE meeting_calendars SET refresh=? WHERE admin_id=? AND kind=?', lock(d.refresh_token), c.admin_id, c.kind);
  passes.set(c.admin_id, { value: d.access_token, until: Date.now() + (Number(d.expires_in) || 3600) * 1000 - 120e3 }); return d.access_token;
}

// ---- Keeping both sides the same
const planned = (host) => [...all("SELECT 'call' kind,id,starts,minutes,moves FROM sales_calls WHERE status='booked' AND host=? AND starts>?", host, now()), ...all("SELECT 'meeting' kind,id,starts,minutes,moves FROM crm_meetings WHERE status='booked' AND host=? AND starts>?", host, now())];
const versionOf = (m) => `${m.starts} ${m.minutes}`;
async function syncOne(c) {
  const x = KINDS[c.kind], p = await pass(c), list = planned(c.admin_id), gone = async (l) => { try { await x.erase(p, l.ext); } catch (e) { if (![404, 410].includes(e.status)) throw e; } run('DELETE FROM meeting_links WHERE kind=? AND ref_id=?', l.kind, l.ref_id); };
  // Entries of what was cancelled, or went to a colleague.
  for (const l of all('SELECT * FROM meeting_links WHERE admin_id=?', c.admin_id)) {
    if (list.some((m) => m.kind === l.kind && m.id === l.ref_id)) continue; const m = one(`SELECT status,starts,host FROM ${l.kind === 'call' ? 'sales_calls' : 'crm_meetings'} WHERE id=?`, l.ref_id);
    if (!m || m.status === 'cancelled' || m.host !== c.admin_id) await gone(l); else if (m.starts < new Date(Date.now() - 7 * 864e5).toISOString()) run('DELETE FROM meeting_links WHERE kind=? AND ref_id=?', l.kind, l.ref_id);
  }
  for (const m of list) {
    const l = one('SELECT * FROM meeting_links WHERE kind=? AND ref_id=?', m.kind, m.id); if (l && l.admin_id !== c.admin_id) continue; if (l?.version === versionOf(m)) continue;
    const ext = await x.write(p, { code: sha(`${m.kind} ${m.id} ${c.admin_id} ${c.created}`).slice(0, 32), title: m.kind === 'call' ? 'Whitmore call' : 'Whitmore meeting', text: `Open the details: ${SITE_URL}/admin/crm/calendar?week=${m.starts.slice(0, 10)}`, starts: m.starts, minutes: m.minutes }, l?.ext);
    run('INSERT INTO meeting_links VALUES(?,?,?,?,?) ON CONFLICT(kind,ref_id) DO UPDATE SET admin_id=excluded.admin_id,ext=excluded.ext,version=excluded.version', m.kind, m.id, c.admin_id, ext, versionOf(m));
  }
  const ours = new Set(all('SELECT ext FROM meeting_links WHERE admin_id=?', c.admin_id).map((l) => l.ext)), from = new Date(Date.now() - 864e5).toISOString(), busy = (await x.read(p, from, new Date(Date.now() + 95 * 864e5).toISOString())).filter((e) => !ours.has(e.id) && e.ends > e.starts);
  if (!one('SELECT 1 FROM meeting_calendars WHERE admin_id=?', c.admin_id)) return; // Disconnected meanwhile.
  db.exec('SAVEPOINT busy'); try { run('DELETE FROM meeting_busy WHERE admin_id=?', c.admin_id); for (const e of busy) run('INSERT INTO meeting_busy VALUES(?,?,?)', c.admin_id, e.starts, e.ends); run('UPDATE meeting_calendars SET synced=?,error=NULL WHERE admin_id=?', now(), c.admin_id); db.exec('RELEASE busy'); } catch (e) { db.exec('ROLLBACK TO busy; RELEASE busy'); throw e; }
}
let working = false;
/** Every five minutes. A calendar that is down keeps its last known busy times, and the others carry on. */
export async function syncCalendars() {
  if (working) return; working = true;
  try { for (const c of all('SELECT c.* FROM meeting_calendars c JOIN admins a ON a.id=c.admin_id WHERE a.disabled=0')) { try { await syncOne(c); report('calendar'); } catch (e) { passes.delete(c.admin_id); run('UPDATE meeting_calendars SET error=? WHERE admin_id=?', String(e.message).slice(0, 300), c.admin_id); report('calendar', e); } } } finally { working = false; }
}
export function saveKeys(b) {
  const t = (k) => String(b[k] || '').trim(); if (t('ms_id') && !GUID.test(t('ms_id'))) wrong('The Microsoft application ID has 36 characters, with dashes.'); if (t('google_id') && !/\.apps\.googleusercontent\.com$/.test(t('google_id'))) wrong('The Google client ID ends in .apps.googleusercontent.com.');
  if (t('ms_tenant') && !GUID.test(t('ms_tenant')) && !['common', 'organizations'].includes(t('ms_tenant'))) wrong('The Microsoft directory ID has 36 characters, or is the word common.');
  return { calendar_google_id: t('google_id'), calendar_ms_id: t('ms_id'), calendar_ms_tenant: t('ms_tenant'), ...(t('google_secret') && { calendar_google_secret: t('google_secret') }), ...(t('ms_secret') && { calendar_ms_secret: t('ms_secret') }) };
}
