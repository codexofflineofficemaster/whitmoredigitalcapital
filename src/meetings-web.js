/** Pages for meetings: the link in an invitation, the notes afterwards, and what each salesperson handles with their calendar. */
import { Router } from 'express';
import { h, raw, when } from './html.js';
import { page, hero, field, area, select, note } from './views.js';
import { all, one, run, now, setting, setSetting, audit } from './db.js';
import { need, limit } from './auth.js';
import { card } from './panel.js';
import { sign } from './security.js';
import { plainName } from './countries.js';
import { COUNTRIES } from './markets.js';
import { PRODUCTS } from './approvals.js';
import { ZONES, office, speak, validZone, calendar } from './worktime.js';
import { link } from './mail.js';
import { SITE_URL } from './env.js';
import * as C from './crm.js';
import * as H from './meeting-hosts.js';
import * as K from './calendars.js';
import * as M from './meetings.js';

// ---- The page behind the link in a meeting invitation
export const meetingPages = Router();
const gone = (req) => page(req, { title: 'This link does not work', index: false, body: hero('This link does not work', 'It may be old or incomplete. Contact us and we will help.') });
const mine = (req, res, next) => {
  const m = sign(`meeting:${req.params.id}`) === req.query.s && one('SELECT * FROM crm_meetings WHERE id=?', Number(req.params.id) || 0);
  if (!m) return res.status(404).send(gone(req)); req.meeting = m; return next();
};
const meetingPage = (req, res, msg = '', code = 200) => {
  const m = one('SELECT * FROM crm_meetings WHERE id=?', req.meeting.id), zone = validZone(m.zone) ? m.zone : C.getPerson(m.person_id).zone || office(), open = m.status === 'booked' && m.starts > now(), here = M.meetingLink(m.id);
  return res.status(code).set('Cache-Control', 'no-store').send(page(req, { title: 'Your meeting', index: false, body: h`${hero(open ? 'Your meeting' : m.status === 'cancelled' ? 'This meeting is cancelled' : 'This meeting is over', '')}<section class="wrap band narrow">${msg}<p class="big-time">${speak(m.starts, zone)}</p>${open && h`<p>${M.where(m)}</p><p>Nobody will ask for a password, a two-step code, a recovery phrase or a payment.</p><p class="row"><a class="btn" href="${here.replace('?', '/calendar?')}">Add it to my calendar</a></p><form method="post" action="${here}" class="row"><button class="btn plain" name="do" value="cancel">Cancel the meeting</button><button class="btn plain" name="do" value="other">Ask for another time</button></form>`}</section>` }));
};
meetingPages.get('/meeting/:id', limit('meeting', 60, 10), mine, (req, res) => meetingPage(req, res));
meetingPages.get('/meeting/:id/calendar', limit('meeting', 60, 10), mine, (req, res) => { const m = req.meeting; res.set({ 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'attachment; filename="whitmore-meeting.ics"', 'Cache-Control': 'no-store' }).send(calendar({ id: `meeting-${m.id}@${new URL(SITE_URL).hostname}`, version: m.moves, starts: m.starts, minutes: m.minutes, title: 'Meeting with Whitmore Digital Capital', text: M.where(m), url: link(M.meetingLink(m.id)), cancelled: m.status === 'cancelled' })); });
meetingPages.post('/meeting/:id', limit('meeting-do', 20, 60), mine, (req, res) => {
  const m = req.meeting; if (m.status !== 'booked' || m.starts <= now()) return meetingPage(req, res, note('bad', 'This meeting can no longer be changed.'), 400);
  if (req.body.do === 'cancel') { run("UPDATE crm_meetings SET status='cancelled' WHERE id=? AND status='booked'", m.id); C.event(m.person_id, 'They cancelled the meeting.', { deal: m.deal_id, kind: 'meeting' }); C.addTask(m.person_id, 'They cancelled the meeting. Ask if they want another time', now(), { deal: m.deal_id, owner: m.host }); return meetingPage(req, res, note('good', 'The meeting is cancelled. We have told our team.')); }
  if (!one("SELECT 1 FROM crm_tasks WHERE person_id=? AND done IS NULL AND title LIKE 'They asked for another time%'", m.person_id)) C.addTask(m.person_id, 'They asked for another time for the meeting', now(), { deal: m.deal_id, owner: m.host });
  return meetingPage(req, res, note('good', 'We will write to you with another time. This one stays until then.'));
});

// Until December 2026 people could book a time themselves. The links in those emails lead to the meeting that it became, and the old page to the contact form.
meetingPages.get(['/call/:id', '/call/:id/calendar'], limit('meeting', 60, 10), (req, res) => { const id = sign(`call:${req.params.id}`) === req.query.s && M.carried(req.params.id); return id ? res.redirect(303, M.meetingLink(id)) : res.status(404).send(gone(req)); });
meetingPages.get('/book-a-call', (req, res) => res.redirect(301, '/contact?topic=sales'));

export function meetingAdmin(admin, { show }) {
  const may = need('sales'), nameOf = (id) => (id && one('SELECT name FROM admins WHERE id=?', id)?.name) || 'Someone who left';
  const fail = (m, status = 400) => { throw Object.assign(new Error(m), { status }); };
  const attempt = (form, work) => async (req, res) => { try { res.redirect(303, await work(req, res)); } catch (e) { if (!e.status) throw e; res.status(e.status).send(form(req, note('bad', e.message))); } };

  // ---- Notes after a meeting
  const notesCard = (s) => { const n = M.notesOf(s.id); return card('Notes', h`${n && h`<p class="note ${n.checked ? 'good' : 'warn'}">${n.checked ? `Checked on ${when(n.checked)}.` : 'Not checked yet.'}${n.drafted === 'ai' && ' AI drafted these from your notes.'}</p>`}<form method="post" action="/admin/meetings/notes/meeting/${s.id}" class="form"><input type="hidden" name="drafted" value="${n?.drafted || 'person'}">${area('Summary: what they asked, and what you answered and sent', 'summary', n?.summary || '', { rows: 5 })}${area('Open questions', 'open', n?.open || '', { rows: 2, optional: true })}<div class="form cols">${field('Next step', 'next_step', { value: n?.next_step, optional: true, attrs: 'maxlength="200"' })}${field('On', 'due', { type: 'date', optional: true })}</div><label class="check"><input type="checkbox" name="checked" value="1" ${raw(n?.checked ? 'checked' : '')}> <span>I read this, and it is what happened.</span></label><div class="row"><button class="btn small">Save</button><button class="btn small plain" name="do" value="draft">Tidy my notes with AI</button></div></form>`); };
  const held = (req, res, next) => { const s = M.session(req.params.id); if (!s || !M.maySee(req.admin, s)) return res.status(404).send(show(req, 'Not found', h`<p>It may belong to a colleague.</p>`)); req.held = s; return next(); };
  const notes = (req, msg) => { const s = req.held, p = C.getPerson(s.person_id); return show(req, `Meeting${p ? ` with ${p.name}` : ''}`, h`<p>${speak(s.at, office())}. ${s.topic} <a href="/admin/crm/brief/meeting/${s.id}">Brief</a> ${p && h`<a href="/admin/crm/people/${p.id}">Customer record</a>`}</p>${s.at > now() ? h`<p class="empty">Notes open once it has started.</p>` : notesCard(s)}`, msg); };
  admin.get('/meetings/notes/meeting/:id', may, held, (req, res) => res.send(notes(req)));
  admin.post('/meetings/notes/meeting/:id', may, held, attempt(notes, async (req) => {
    const s = req.held, b = req.body, back = `/admin/meetings/notes/meeting/${s.id}?ok=1`;
    if (b.do === 'draft') { const r = await M.draftNotes([b.summary, b.open, b.next_step].filter(Boolean).join('\n')).catch((e) => fail(e.status ? e.message : `AI could not help just now: ${e.message}`, 409)); M.saveNotes(s, { ...r, drafted: 'ai' }, req.admin); return back; }
    M.saveNotes(s, { ...b, checked: b.checked === '1', due: /^\d{4}-\d\d-\d\d$/.test(b.due || '') ? `${b.due}T09:00:00.000Z` : '' }, req.admin); return back;
  }));

  // ---- Each salesperson: products, countries and calendar
  const boxes = (legend, name, list, on) => h`<fieldset><legend>${legend}</legend><small>Tick nothing for all.</small><div class="checks">${list.map(([k, t]) => h`<label class="check"><input type="checkbox" name="${name}" value="${k}" ${raw(on.includes(k) ? 'checked' : '')}> <span>${t}</span></label>`)}</div></fieldset>`;
  const who = (req) => { const id = Number(req.query.who || req.body?.who) || req.admin.id; return id === req.admin.id || (C.isManager(req.admin) && one('SELECT 1 FROM admins WHERE id=? AND disabled=0', id)) ? id : fail('Only a sales manager can change this for a colleague.', 403); };
  const setupHost = (req, msg) => {
    let id = req.admin.id; try { id = who(req); } catch { /* Shows their own. */ } const x = H.host(id), cal = K.calendarOf(id), self = id === req.admin.id, land = COUNTRIES.map((c) => [c, plainName(c)]).sort((a, b) => a[1].localeCompare(b[1]));
    return show(req, self ? 'Meeting setup' : `Meeting setup for ${nameOf(id)}`, h`${C.isManager(req.admin) && h`<form class="bar">${select('For', 'who', all('SELECT id,name FROM admins WHERE disabled=0 ORDER BY name').map((a) => [a.id, a.name]), id)}<button class="btn small plain">Show</button></form>`}
<div class="grid2"><div>${card('What to handle', h`<form method="post" action="/admin/meetings" class="form"><input type="hidden" name="do" value="host"><input type="hidden" name="who" value="${id}"><p>New deals are shared out by this.</p>${boxes('Products', 'lines', Object.entries(PRODUCTS).map(([k, p]) => [k, p.name]), x.lines)}<details class="edit" ${raw(x.countries.length ? 'open' : '')}><summary>Countries: ${x.countries.length || 'all'}</summary>${boxes('Countries', 'countries', land, x.countries)}</details><button class="btn">Save</button></form>`)}
${req.admin.can('settings') && card('Office', h`<form method="post" action="/admin/meetings" class="form"><input type="hidden" name="do" value="office">${select('Time zone of the office', 'zone', [...(ZONES.includes(office()) ? [] : [office()]), ...ZONES].map((z) => [z, z.replace(/_/g, ' ')]), office(), 'Meetings, follow-ups, webinars and reports use it.')}${field('First follow-up after a new question, in working days', 'follow', { type: 'number', value: setting('sales_follow_days'), attrs: 'min="1" max="30"' })}<button class="btn small">Save</button></form>`)}</div>
<div>${card('Calendar', h`${cal ? h`<p>Connected to ${K.calendarName(cal.kind)}. ${cal.synced ? `Last read ${when(cal.synced)}.` : 'It is read within five minutes.'}</p>${cal.error && note('bad', `${cal.error} We use the times from the last reading.`)}${self && h`<form method="post" action="/admin/meetings"><button class="btn small plain" name="do" value="disconnect">Disconnect</button></form>`}` : h`<p>No calendar is connected.</p>`}${self && (K.kinds().length ? h`<form method="post" action="/admin/meetings" class="row"><input type="hidden" name="do" value="connect">${K.kinds().filter(([k]) => k !== cal?.kind).map(([k, n]) => h`<button class="btn small" name="kind" value="${k}">Connect ${n}</button>`)}</form>` : h`<p>Someone with the settings permission has to add Google or Microsoft first.</p>`)}<p class="fine">We read when you are busy, not what you are doing. We write our meetings there without the customer's name.</p>`)}
${req.admin.can('settings') && card('Google and Microsoft', h`<form method="post" action="/admin/meetings" class="form"><input type="hidden" name="do" value="keys">${field('Google client ID', 'google_id', { value: setting('calendar_google_id'), optional: true })}${field('Google client secret', 'google_secret', { type: 'password', optional: true, hint: setting('calendar_google_secret') ? 'Saved. Leave empty to keep it.' : '', attrs: 'autocomplete="off"' })}${field('Microsoft application ID', 'ms_id', { value: setting('calendar_ms_id'), optional: true })}${field('Microsoft client secret', 'ms_secret', { type: 'password', optional: true, hint: setting('calendar_ms_secret') ? 'Saved. Leave empty to keep it.' : '', attrs: 'autocomplete="off"' })}${field('Microsoft directory ID', 'ms_tenant', { value: setting('calendar_ms_tenant'), optional: true })}<button class="btn small">Save</button></form><p class="fine">Enter this as the redirect address in both: <code>${K.CALLBACK}</code></p>`)}</div></div>`, msg);
  };
  admin.get('/meetings', may, (req, res) => res.send(setupHost(req)));
  admin.get('/meetings/calendar/callback', may, attempt(setupHost, async (req) => { try { await K.finishSignIn(req.admin, req.query); } catch (e) { fail(e.message); } return '/admin/meetings?ok=1'; }));
  admin.post('/meetings', may, attempt(setupHost, (req) => {
    const b = req.body; if (b.do === 'host') { const id = who(req); H.saveHost(id, b); audit(req.admin, 'Changed a meeting setup', nameOf(id)); return `/admin/meetings?who=${id}&ok=1`; }
    if (b.do === 'connect') return K.startSignIn(b.kind, req.admin); if (b.do === 'disconnect') { K.disconnect(req.admin); return '/admin/meetings?ok=1'; }
    if (b.do === 'office') {
      if (!req.admin.can('settings')) fail('You do not have permission for this.', 403); if (!ZONES.includes(b.zone) && b.zone !== office()) fail('Choose a time zone.'); const days = Number(b.follow); if (!(Number.isInteger(days) && days >= 1 && days <= 30)) fail('Give a number of days from 1 to 30.');
      setSetting('calls_zone', b.zone); setSetting('sales_follow_days', days); audit(req.admin, 'Changed settings', 'office'); return '/admin/meetings?ok=1';
    }
    if (b.do === 'keys') { if (!req.admin.can('settings')) fail('You do not have permission for this.', 403); for (const [k, x] of Object.entries(K.saveKeys(b))) setSetting(k, x); audit(req.admin, 'Changed settings', 'calendars'); return '/admin/meetings?ok=1'; } return fail('Nothing was changed.');
  }));
}
