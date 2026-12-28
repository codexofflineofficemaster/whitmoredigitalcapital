/** Admin pages for newsletters, contacts, saved replies, writing to people, system health and the admin's own account. */
import fs from 'node:fs';
import path from 'node:path';
import { h, raw, when } from './html.js';
import { asset, field, area, note } from './views.js';
import { all, one, run, now, setting, audit } from './db.js';
import { need, limit, endAll, endSession, startSession } from './auth.js';
import { checkClaims } from './claims.js';
import { canSend, canRead } from './mail.js';
import { draftNewsletter } from './ai.js';
import { leave } from './suppression.js';
import * as C from './crm.js';
import { audience, blocked, compose, sendNow, sendTest } from './newsletter.js';
import { startConversation, ref } from './tickets.js';
import { hashPassword, checkPassword } from './security.js';
import { isEmail } from './public.js';
import { badPw, PW } from './account.js';
import { DATA_DIR } from './env.js';
import { status as feedStatus } from './market.js';
import { connected } from './money.js';
import { humanOn } from './human.js';
import { offsiteOn, last as lastRun } from './offsite.js';
import { googleReady } from './tracking.js';

/** A spreadsheet file. A cell that starts like a formula gets a quote mark, so opening the file cannot run it. */
export const csv = (rows) => `\uFEFF${rows.map((r) => r.map((c) => { const s = String(c ?? ''); return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; }).join(',')).join('\r\n')}\r\n`;
export const download = (res, name, type, body) => res.set({ 'Content-Type': type, 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' }).send(body);
const size = (b) => `${(b / 1e9).toFixed(1)} GB`;

const FEEDS = [['prices', 'Prices', 10 / 60], ['charts', 'Price charts', 2], ['fx', 'Exchange rates', 24], ['news', 'News', 2]];
/** A feed is fine if it worked recently. The last number above is how many hours counts as recent. */
const feedList = () => FEEDS.filter(([k]) => setting(k === 'news' ? 'news_on' : 'market_on') === '1').map(([k, name, hours]) => { const s = feedStatus(k), ok = !!s.fetched && Date.now() - Date.parse(s.fetched) < hours * 36e5; return { name, ok, text: `${s.fetched ? `Last worked ${when(s.fetched)}` : 'Not loaded yet'}${!ok && s.error ? `. ${s.error}` : ''}` }; });

export function adminMore(admin, { show, table, stopped }) {
  // ---- Newsletters
  const NS = { draft: 'Draft', scheduled: 'Scheduled', sent: 'Sent' };
  admin.get('/newsletters', need('contacts'), (req, res) => {
    const why = blocked(), n = (id, s) => one('SELECT count(*) n FROM outbox WHERE newsletter_id=? AND status=?', id, s).n;
    res.send(show(req, 'Newsletters', h`<p>Newsletters go only to people who confirmed their address on the website: <b>${audience().length}</b> today.</p>${why.length > 0 && h`<div class="note warn"><p>Newsletters cannot be sent yet. You can still write them.</p><ul>${why.map((x) => h`<li>${x}</li>`)}</ul><p><a href="/admin/settings">Open Settings</a></p></div>`}
<form method="post" action="/admin/newsletters/ai" class="bar">${field('Ask AI to write about', 'topic', { attrs: 'maxlength="300" placeholder="For example, three new guides this month"' })}<button class="btn small">Write a draft</button><a class="btn small plain" href="/admin/newsletters/new">Write my own</a></form>
${table(['Subject', 'State', 'Delivered', 'Changed'], all('SELECT * FROM newsletters ORDER BY id DESC LIMIT 200').map((x) => [h`<a href="/admin/newsletters/${x.id}">${x.subject}</a>${x.error && h`<br><small>${x.error}</small>`}`, x.status === 'scheduled' ? `Scheduled for ${when(x.send_at)}` : NS[x.status], x.status === 'sent' ? h`${n(x.id, 'sent')} of ${x.recipients}${n(x.id, 'failed') > 0 && `, ${n(x.id, 'failed')} failed`}` : '', when(x.updated)]), 'No newsletters yet.')}`));
  });
  const editor = (req, x, msg) => show(req, x.id ? 'Newsletter' : 'New newsletter', h`${x.status === 'sent' ? h`<p>Sent on ${when(x.sent_at)} to ${x.recipients} people. A sent newsletter cannot be changed.</p><p><a class="btn plain" href="/admin/newsletters/${x.id}/preview" target="_blank">See what was sent</a></p>`
    : h`<form method="post" action="/admin/newsletters/${x.id || 'new'}" class="form">${field('Subject', 'subject', { value: x.subject, attrs: 'maxlength="150"' })}${area('Message', 'body', x.body || '', { rows: 18, hint: 'Use ## for a heading, - for a list, **bold**, and [words](https://...) for a link. The unsubscribe link and postal address are added at the end.' })}
<div class="row"><button class="btn" name="do" value="save">Save</button>${x.id && h`<a href="/admin/newsletters/${x.id}/preview" target="_blank">Preview the saved version</a>`}<button class="btn plain" name="do" value="test">Save and send a test to me</button></div>
${x.id && h`<fieldset class="panel"><legend>Send it</legend>${field('Send later, date and time in UTC', 'send_at', { type: 'datetime-local', optional: true, value: (x.send_at || '').slice(0, 16), hint: 'Leave empty to send straight away.' })}<label class="check"><input type="checkbox" name="sure"> <span>I have checked the preview. Send this to ${audience().length} ${audience().length === 1 ? 'person' : 'people'}.</span></label><div class="row"><button class="btn" name="do" value="send">Send or schedule</button>${x.status === 'scheduled' && h`<button class="btn plain" name="do" value="hold">Cancel the schedule</button>`}<button class="btn danger" name="do" value="delete" formnovalidate>Delete</button></div></fieldset>`}</form>`}`, msg);
  const getOne = (req) => one('SELECT * FROM newsletters WHERE id=?', Number(req.params.id) || 0);
  admin.post('/newsletters/ai', need('contacts'), limit('ainews', 20, 60), async (req, res) => {
    try {
      const a = await draftNewsletter(String(req.body.topic || '').slice(0, 300));
      const id = Number(run('INSERT INTO newsletters(subject,body,status,created,updated) VALUES(?,?,?,?,?)', a.subject.slice(0, 150), a.body, 'draft', now(), now()).lastInsertRowid);
      audit(req.admin, 'AI drafted newsletter', a.subject); res.redirect(`/admin/newsletters/${id}`);
    } catch (e) { res.send(show(req, 'Newsletters', h`<p><a href="/admin/newsletters">Back to newsletters</a></p>`, note('bad', `AI could not write this. ${e.message}`))); }
  });
  admin.get('/newsletters/:id', need('contacts'), (req, res) => { const x = req.params.id === 'new' ? {} : getOne(req); return x ? res.send(editor(req, x)) : res.redirect('/admin/newsletters'); });
  admin.get('/newsletters/:id/preview', need('contacts'), (req, res) => { const x = getOne(req); if (!x) return res.redirect('/admin/newsletters'); res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'").send(compose(x, 'reader@example.com').html); });
  admin.post('/newsletters/:id', need('contacts'), async (req, res) => {
    const b = req.body, old = getOne(req), x = { ...old, subject: String(b.subject || '').trim().slice(0, 150), body: String(b.body || '').trim().slice(0, 50000) };
    if (req.params.id !== 'new' && !old) return res.redirect('/admin/newsletters');
    if (old?.status === 'sent') return res.status(400).send(editor(req, old, note('bad', 'This newsletter has been sent and cannot be changed.')));
    if (b.do === 'delete' && old) { run('DELETE FROM newsletters WHERE id=? AND status<>?', old.id, 'sent'); audit(req.admin, 'Deleted newsletter', old.subject); return res.redirect('/admin/newsletters'); }
    if (!x.subject || !x.body) return res.status(400).send(editor(req, x, note('bad', 'Add a subject and a message.')));
    const bad = checkClaims(x.subject, x.body);
    if (bad.length) return res.status(400).send(editor(req, x, stopped(bad)));
    // Any change puts a scheduled newsletter back to a draft, so nothing goes out that nobody confirmed.
    let id = old?.id;
    if (old) run("UPDATE newsletters SET subject=?,body=?,status='draft',send_at=NULL,error=NULL,updated=? WHERE id=? AND status<>'sent'", x.subject, x.body, now(), id);
    else id = Number(run('INSERT INTO newsletters(subject,body,status,created,updated) VALUES(?,?,?,?,?)', x.subject, x.body, 'draft', now(), now()).lastInsertRowid);
    const saved = () => one('SELECT * FROM newsletters WHERE id=?', id);
    if (b.do === 'test') { sendTest(saved(), req.admin.email); return res.send(editor(req, saved(), note('good', `Saved. A test is on its way to ${req.admin.email}${canSend() ? '.' : ', and waits in the outbox until the email server is set up.'}`))); }
    if (b.do === 'send') {
      const why = blocked();
      if (why.length) return res.status(400).send(editor(req, saved(), h`<div class="note bad" role="alert"><p>Not sent.</p><ul>${why.map((t) => h`<li>${t}</li>`)}</ul></div>`));
      if (!b.sure) return res.status(400).send(editor(req, saved(), note('bad', 'Not sent. Check the preview, then tick the box.')));
      if (b.send_at) {
        const at = new Date(`${b.send_at}Z`);
        if (!(at > new Date())) return res.status(400).send(editor(req, saved(), note('bad', 'Choose a time in the future, or leave it empty.')));
        run("UPDATE newsletters SET status='scheduled',send_at=? WHERE id=? AND status='draft'", at.toISOString(), id); audit(req.admin, 'Scheduled newsletter', `${x.subject}, ${at.toISOString()}`);
      } else { const n = sendNow(id); audit(req.admin, 'Sent newsletter', `${x.subject}, to ${n}`); }
      return res.redirect('/admin/newsletters?ok=1');
    }
    if (!old || b.do !== 'hold') audit(req.admin, 'Saved newsletter', x.subject);
    res.redirect(`/admin/newsletters/${id}?ok=1`);
  });

  // ---- Contacts: export and leave list
  admin.get('/contacts/export', need('contacts'), (req, res) => {
    audit(req.admin, 'Exported contacts');
    download(res, `whitmore-contacts-${now().slice(0, 10)}.csv`, 'text/csv; charset=utf-8', csv([['email', 'name', 'company', 'source', 'confirmed newsletter', 'unsubscribed', 'added'], ...all('SELECT * FROM contacts ORDER BY id').map((c) => [c.email, c.name, c.company, c.source, c.confirmed || '', c.unsubscribed ? 'yes' : 'no', c.created])]));
  });
  admin.post('/contacts/off', need('contacts'), (req, res) => {
    const c = one('SELECT * FROM contacts WHERE id=?', Number(req.body.id) || 0);
    if (c) { leave(c.email, 'Entered by staff'); C.optOutAddress('email', c.email, 'Taken off the contact list.'); audit(req.admin, 'Unsubscribed contact', c.email); }
    res.redirect('/admin/contacts?ok=1');
  });

  // ---- Saved replies
  admin.get('/replies', need('tickets'), (req, res) => res.send(repliesPage(req)));
  const repliesPage = (req, msg) => show(req, 'Saved replies', h`<p>Answers your team uses often. Pick one on a ticket, change what you need, then send. <code>{{name}}</code> becomes the customer's first name.</p>${[...all('SELECT * FROM replies ORDER BY title'), {}].map((r) => h`<details class="edit" ${raw(r.id ? '' : 'data-new')}><summary>${r.id ? h`<b>${r.title}</b>` : 'Add a saved reply'}</summary><form method="post" class="form"><input type="hidden" name="id" value="${r.id || ''}">${field('Name', 'title', { value: r.title, attrs: 'maxlength="80"' })}${area('Message', 'body', r.body || '', { rows: 7, rich: '' })}<div class="row"><button class="btn">Save</button>${r.id && h`<button class="btn plain" name="do" value="delete" formnovalidate>Delete</button>`}</div></form></details>`)}<script src="${asset('editor.js')}" type="module"></script>`, msg);
  admin.post('/replies', need('tickets'), (req, res) => {
    const { id, title = '', body = '' } = req.body, r = one('SELECT * FROM replies WHERE id=?', Number(id) || 0);
    if (req.body.do === 'delete' && r) { run('DELETE FROM replies WHERE id=?', r.id); audit(req.admin, 'Deleted saved reply', r.title); return res.redirect('/admin/replies?ok=1'); }
    if (!title.trim() || !body.trim()) return res.status(400).send(repliesPage(req, note('bad', 'Add a name and a message.')));
    const bad = checkClaims(title, body);
    if (bad.length) return res.status(400).send(repliesPage(req, stopped(bad)));
    if (r) run('UPDATE replies SET title=?,body=? WHERE id=?', title.trim().slice(0, 80), body.trim(), r.id); else run('INSERT INTO replies(title,body) VALUES(?,?)', title.trim().slice(0, 80), body.trim());
    audit(req.admin, 'Saved reply text', title); res.redirect('/admin/replies?ok=1');
  });

  // ---- Write to someone first
  const writeForm = (req, v = {}, msg) => show(req, 'Write to someone', h`<p>This opens a ticket, so the answer comes back here. Use it to answer or follow up with one person, not for marketing.</p><form method="post" action="/admin/write" class="form"><div class="form cols">${field('Name', 'name', { value: v.name, attrs: 'maxlength="80"' })}${field('Email', 'email', { type: 'email', value: v.email })}</div>${field('Subject', 'subject', { value: v.subject, attrs: 'maxlength="120"' })}${area('Message', 'message', v.message || '', { rows: 10, rich: '' })}<button class="btn">Send</button></form><script src="${asset('editor.js')}" type="module"></script>`, msg);
  admin.get('/write', need('tickets'), (req, res) => { const c = req.admin.can('customers') && one('SELECT name,email FROM customers WHERE id=?', Number(req.query.to) || 0), l = req.admin.can('sales') && one('SELECT name,email FROM sales_leads WHERE id=?', Number(req.query.lead) || 0); const p = req.admin.can('sales') && C.maySeePerson(req.admin, Number(req.query.person) || 0) && C.getPerson(Number(req.query.person)); res.send(writeForm(req, c || l || (p ? { name: p.name, email: C.pointsOf(p.id).find((x) => x.kind === 'email')?.value } : {}))); });
  admin.post('/write', need('tickets'), limit('write', 60, 60), (req, res) => {
    const b = req.body, email = String(b.email || '').toLowerCase().trim(), text = String(b.message || '').trim();
    if (!isEmail(email) || !b.name?.trim() || !b.subject?.trim() || !text) return res.status(400).send(writeForm(req, b, note('bad', 'Fill in every box, with a valid email address.')));
    const bad = checkClaims(b.subject, text);
    if (bad.length) return res.status(400).send(writeForm(req, b, stopped(bad)));
    const id = startConversation({ email, name: b.name.trim().slice(0, 80), subject: b.subject.trim().slice(0, 120), body: text, adminId: req.admin.id, signature: `${req.admin.name}\nWhitmore Digital Capital` });
    audit(req.admin, 'Wrote to someone', `${email}, ${ref(id)}`); res.redirect(`/admin/tickets/${id}?ok=1`);
  });

  // ---- My own account
  const mePage = (req, msg) => show(req, 'My account', h`<p>${req.admin.name}, ${req.admin.email}, ${req.admin.role === 'super' ? 'super admin' : 'admin'}. Two-step login is on.</p><h2>Change my password</h2><form method="post" class="form">${field('Current password', 'old', { type: 'password', attrs: 'autocomplete="current-password"' })}${field('New password', 'password', { type: 'password', hint: 'At least 12 characters', attrs: PW })}<button class="btn">Change password</button></form><p>${req.admin.role === 'super' && !req.admin.perms.includes('kyc_review') && h`</p><h2>Identity checks</h2><p>Even a super admin cannot open identity documents without this permission. Add it only if you will do the checks yourself.</p><form method="post" action="/admin/me/reviewer" class="form">${field('Current password', 'old', { type: 'password', attrs: 'autocomplete="current-password"' })}<button class="btn">Let me do identity checks</button></form><p>`}To move two-step login to a new phone, ask another super admin for a new setup link. If you are the only one, run the command in the setup guide on the server.</p>`, msg);
  admin.get('/me', (req, res) => res.send(mePage(req)));
  admin.post('/me', limit('mepw', 8, 15), async (req, res) => {
    const err = (await checkPassword(req.body.old || '', req.admin.password)) ? badPw(req.body.password) : 'Your current password is not right.';
    if (err) return res.status(400).send(mePage(req, note('bad', err)));
    run('UPDATE admins SET password=? WHERE id=?', await hashPassword(req.body.password), req.admin.id);
    endAll('admin', req.admin.id); endSession(req, res, 'admin'); startSession(res, 'admin', req.admin.id, 'full'); audit(req.admin, 'Changed own password');
    res.send(mePage(req, note('good', 'Password changed. Other devices are logged out.')));
  });

  admin.post('/me/reviewer', need('super'), limit('mepw', 8, 15), async (req, res) => {
    if (!(await checkPassword(req.body.old || '', req.admin.password))) return res.status(400).send(mePage(req, note('bad', 'Your current password is not right.')));
    run('UPDATE admins SET perms=? WHERE id=?', JSON.stringify([...new Set([...req.admin.perms, 'kyc_review'])]), req.admin.id); audit(req.admin, 'Gave themselves the identity reviewer permission');
    res.redirect('/admin/verification');
  });

  // ---- System health
  admin.get('/health', need('settings'), (req, res) => {
    const H = Object.fromEntries(all('SELECT * FROM health').map((x) => [x.key, x])), line = (t, ok, text) => [t, h`<span class="state ${ok ? 'on' : 'off'}">${ok ? 'Good' : 'Needs attention'}</span>`, text];
    const seen = (k, on, off) => { const x = H[k]; return !on ? [false, off] : !x ? [false, 'Set up, but not used yet.'] : [!x.error, x.error ? `${x.error} (${when(x.error_at)})${x.ok_at ? `. Last worked ${when(x.ok_at)}` : ''}` : `Last worked ${when(x.ok_at)}`]; };
    const dir = process.env.BACKUP_DIR || '/var/backups/whitmore';
    let copy = null; try { copy = fs.readdirSync(dir).filter((f) => /^whitmore-.*\.db$/.test(f)).map((f) => fs.statSync(path.join(dir, f)).mtime).sort((a, b) => b - a)[0]; } catch { /* no backup folder here */ }
    const disk = fs.statfsSync(DATA_DIR), free = disk.bavail * disk.bsize, wait = one("SELECT count(*) n, min(created) old FROM outbox WHERE status='queued' AND newsletter_id IS NULL"), feeds = feedList();
    res.send(show(req, 'System health', h`${table(['Part', 'State', 'Detail'], [
      line('Sending email', ...seen('mail', canSend(), 'The sending server is not set up under Settings.')),
      line('Emails waiting', !wait.n || Date.now() - Date.parse(wait.old) < 36e5, wait.n ? `${wait.n} waiting since ${when(wait.old)}` : 'None'),
      line('Reading replies', ...seen('inbox', canRead(), 'The receiving server is not set up, so email replies do not become tickets.')),
      line('AI', ...seen('ai', ['anthropic', 'openai', 'deepseek'].some((p) => setting(`${p}_on`) === '1'), 'No provider is switched on.')),
      line('Telegram', ...(setting('telegram_token') ? seen('telegram', true, '') : [true, 'Not connected. It is optional.'])),
      line('WhatsApp', ...(setting('whatsapp_token') ? seen('whatsapp', true, '') : [true, 'Not connected. It is optional.'])),
      line('Robot check', ...(humanOn() ? seen('turnstile', true, '') : [true, 'Off. It is optional, under Settings.'])),
      line('Google search report', ...(setting('google_on') === '1' && googleReady() ? seen('google_search', true, '') : [true, 'Not connected. It is optional, under Search and AI.'])),
      line('Investments', ...seen('investments', true, 'Not checked yet.')),
      line('Loans', ...seen('loans', true, 'Not checked yet.')),
      ...(() => { const x = H.worker, ok = !!x?.ok_at && Date.now() - Date.parse(x.ok_at) < 5 * 60e3; return [line('Worker for AI jobs', ok, x?.ok_at ? `Last seen ${when(x.ok_at)}` : 'Not started yet.')]; })(),
      line('Payment provider', ...(connected() ? seen('payments', true, '') : [true, 'Not connected.'])),
      ...feeds.map((f) => line(f.name, f.ok, f.text)),
      line('Backups', copy && Date.now() - copy < 36 * 36e5, copy ? `Newest copy ${when(copy.toISOString())}` : 'No backup found on this server.'),
      ...(req.admin.role === 'super' || offsiteOn() ? [['Off-site backup', 'offsite_copy', 'copy', 2], ['Restore test', 'offsite_test', 'test', 8]].map(([t, k, kind, days]) => { const ok = lastRun(kind); return line(t, offsiteOn() && !!ok && !H[k]?.error && Date.now() - Date.parse(ok.started) < days * 864e5, !offsiteOn() ? 'Not set up. A super admin can do it under Backups.' : `${H[k]?.error ? `${H[k].error} ` : ''}${ok ? `Last worked ${when(ok.started)}` : 'Not done yet.'}`); }) : []),
      line('Disk space', free > 2e9, `${size(free)} free`),
    ], '')}<p>A copy on the same server does not help if the server itself is lost, so keep off-site backups on as well.</p>`));
  });
  admin.get('/activity/export', need('audit'), (req, res) => { audit(req.admin, 'Exported activity log'); download(res, `whitmore-activity-${now().slice(0, 10)}.csv`, 'text/csv; charset=utf-8', csv([['when', 'who', 'what', 'detail'], ...all('SELECT * FROM audit ORDER BY id').map((a) => [a.created, a.who, a.action, a.detail])])); });
}
