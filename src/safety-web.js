/** Admin pages for fraud alerts, complaints, support hours, the status page and off-site backups. */
import { h, raw, when } from './html.js';
import { field, area, select, note } from './views.js';
import { card } from './panel.js';
import { all, audit, one } from './db.js';
import { need, limit } from './auth.js';
import { ref } from './tickets.js';
import { csv, download } from './admin-more.js';
import * as fraud from './fraud.js';
import * as comp from './complaints.js';
import * as hours from './hours.js';
import * as status from './status.js';
import * as off from './offsite.js';

const check = (name, value, label, on = false) => h`<label class="check"><input type="checkbox" name="${name}" value="${value}" ${raw(on ? 'checked' : '')}> <span>${label}</span></label>`;
const LEVEL = { high: 'Serious', watch: 'Watch' }, DONE = { cleared: 'Cleared', confirmed: 'Confirmed fraud' };
const about = (a) => (a.customer_id ? h`<a href="/admin/customers/${a.customer_id}">${a.name || `Customer ${a.customer_id}`}</a>${a.disabled ? ' (blocked)' : ''}` : 'No one account');
/** On a customer's page. */
export const fraudCard = (id) => { const a = fraud.alertsOf(id), e = fraud.eventsOf(id, 12); return (a.length > 0 || e.length > 0) && card('Logins and fraud alerts', h`${a.length > 0 && h`<ul class="list">${a.map((x) => h`<li><b>${fraud.RULES[x.rule]?.[1] || x.rule}</b><span>${x.status === 'open' ? h`<a href="/admin/fraud">Open</a>` : DONE[x.status]}, ${when(x.created)}</span></li>`)}</ul>`}${e.length > 0 && h`<details><summary>Latest logins and changes</summary><ul class="list">${e.map((x) => h`<li><b>${fraud.EVENTS[x.kind] || x.kind}</b><span>${when(x.created)}</span></li>`)}</ul></details>`}`); };

export function safetyAdmin(admin, { show, table }) {
  /** Runs a step that returns what is wrong, or ''. Shows the page again with the reason, or goes on. */
  const act = (work, page, to) => async (req, res) => { const bad = await work(req); return bad ? res.status(400).send(page(req, note('bad', bad))) : res.redirect(303, typeof to === 'function' ? to(req) : to); };

  // ---- Fraud monitoring
  const fraudPage = (req, msg) => {
    fraud.scan();
    const open = fraud.openAlerts(), old = fraud.decidedAlerts();
    return show(req, 'Fraud monitoring', h`<p>Logins, account changes, deposits and withdrawals are checked every minute. One serious alert holds a withdrawal, and so do two lesser ones, until someone decides here. Never tell a customer that an alert exists.</p>
${card('To decide', open.length ? h`<ul class="list alerts">${open.map((a) => h`<li><div><p><span class="tag ${a.level}">${LEVEL[a.level]}</span> <b>${fraud.RULES[a.rule]?.[1] || a.rule}</b><br>${a.detail}</p><p>${about(a)}<br><small>${when(a.created)}</small></p><form method="post" action="/admin/fraud/${a.id}" class="form">${area('What did you check?', 'note', '', { rows: 2 })}${a.customer_id && check('block', '1', 'If it is fraud, block this account too')}<div class="row"><button class="btn small" name="do" value="cleared">It is fine, clear it</button><button class="btn small danger" name="do" value="confirmed">It is fraud</button></div></form></div></li>`)}</ul>` : h`<p class="empty">Nothing to decide.</p>`)}
${old.length > 0 && card('Decided', table(['Alert', 'Customer', 'Decision', 'Why', 'When'], old.map((a) => [fraud.RULES[a.rule]?.[1] || a.rule, about(a), h`${DONE[a.status]}<br><small>${a.who || 'Former admin'}</small>`, a.note, when(a.decided)]), ''))}
${card('What is checked', h`<ul>${Object.values(fraud.RULES).map(([l, t]) => h`<li>${t} <small>(${LEVEL[l].toLowerCase()})</small></li>`)}</ul>${req.admin.role === 'super' && h`<form method="post" action="/admin/fraud/rules" class="form">${Object.entries(fraud.RULE_SETTINGS).map(([k, [label, min, max]]) => field(label, k, { type: 'number', value: req.body?.[k] ?? fraudSetting(k), attrs: `min="${min}" max="${max}" step="1"` }))}<button class="btn">Save</button></form>`}`)}`, msg);
  };
  const fraudSetting = (k) => one('SELECT value FROM settings WHERE key=?', k)?.value ?? { fraud_large_usd: 10000, fraud_per_day: 3, fraud_small_usd: 50, fraud_new_days: 7, fraud_quiet_hours: 24 }[k];
  admin.get('/fraud', need('fraud'), (req, res) => res.send(fraudPage(req)));
  admin.post('/fraud/rules', need('super'), act((r) => fraud.saveRules(r.admin, r.body), fraudPage, '/admin/fraud?ok=1'));
  admin.post('/fraud/:id', need('fraud'), act((r) => fraud.decide(r.admin, r.params.id, r.body.do, r.body.note, r.body.block === '1'), fraudPage, '/admin/fraud?ok=1'));

  // ---- Complaints
  const due = (c) => (c.next ? h`<span class="state ${c.late ? 'off' : 'on'}">${c.next.text}</span><br><small>${c.late ? 'Late. Was due' : 'Due'} ${comp.day(c.next.due)}</small>` : '');
  admin.get('/complaints', need('tickets'), (req, res) => {
    const { open, done } = comp.register(), L = comp.LIMITS, count = Object.entries(comp.CAUSES).map(([k, t]) => [t, done.filter((c) => c.cause === k).length]).filter(([, n]) => n).sort((a, b) => b[1] - a[1]);
    res.send(show(req, 'Complaints', h`<p>Every ticket marked "Complaint" is listed here with the deadlines on the <a href="/complaints">public page</a>: a named person within ${L.ack} working days, a full answer within ${L.answer}, and a final answer within ${L.final}.</p>
${card('Open', table(['Complaint', 'From', 'Next step', 'Handled by'], open.map((c) => [h`<a href="/admin/complaints/${c.ticket_id}">${ref(c.ticket_id)}, ${c.subject}</a>`, h`${c.name}<br><small>Received ${when(c.opened)}</small>`, due(c), c.who || 'Nobody yet']), 'No open complaints.'))}
${card('Answered', table(['Complaint', 'From', 'Outcome', 'Cause', 'Answered'], done.map((c) => [h`<a href="/admin/complaints/${c.ticket_id}">${ref(c.ticket_id)}, ${c.subject}</a>`, c.name, comp.OUTCOMES[c.outcome], comp.CAUSES[c.cause], h`${when(c.answered)}${c.answered > c.final_due && h`<br><small>After the deadline</small>`}`]), 'None yet.'))}
${count.length > 0 && card('What people complain about', h`<ul class="list">${count.map(([t, n]) => h`<li><b>${t}</b><span>${n}</span></li>`)}</ul>`)}<p><a class="btn small plain" href="/admin/complaints/export">Download as a spreadsheet</a></p>`));
  });
  admin.get('/complaints/export', need('tickets'), (req, res) => {
    const { open, done } = comp.register(); audit(req.admin, 'Exported the complaints register');
    download(res, `whitmore-complaints-${new Date().toISOString().slice(0, 10)}.csv`, 'text/csv; charset=utf-8', csv([['reference', 'received', 'from', 'subject', 'handled by', 'acknowledged', 'acknowledge by', 'progress update', 'answer by', 'final answer', 'final answer by', 'outcome', 'cause', 'what we will change'], ...[...open, ...done].map((c) => [ref(c.ticket_id), c.opened, c.name, c.subject, c.who, c.acked, c.ack_due, c.held, c.answer_due, c.answered, c.final_due, comp.OUTCOMES[c.outcome], comp.CAUSES[c.cause], c.lesson])]));
  });
  const complaintPage = (req, msg) => {
    const c = comp.complaint(Number(req.params.id) || 0), b = req.body || {};
    if (!c) return show(req, 'Complaint not found', h`<p><a href="/admin/complaints">Back to complaints</a></p>`);
    const told = check('told', '1', 'I have already told them another way. Only record it and send nothing.'), at = `/admin/complaints/${c.ticket_id}`, message = (k, text) => area('Message to the customer', 'text', b.do === k ? b.text : text, { rows: 11, optional: true });
    const line = (t, done, by) => h`<div><dt>${t}</dt><dd>${done ? `Done ${when(done)}` : `By ${comp.day(by)}`}</dd></div>`;
    const final = h`<form method="post" action="${at}" class="form">${select('Outcome', 'outcome', [['', 'Choose'], ...Object.entries(comp.OUTCOMES)], b.outcome)}${select('Cause', 'cause', [['', 'Choose'], ...Object.entries(comp.CAUSES)], b.cause)}${message('final', comp.DRAFTS.final(c))}${area('What we will change, for the team only', 'lesson', b.lesson || '', { rows: 2, optional: true })}${told}<button class="btn" name="do" value="final">Send the final answer</button></form>`;
    return show(req, `Complaint ${ref(c.ticket_id)}`, h`<p>${c.subject}, from ${c.name}. <a href="/admin/tickets/${c.ticket_id}">Open the conversation</a></p><dl class="facts"><div><dt>Received</dt><dd>${when(c.opened)}</dd></div><div><dt>Handled by</dt><dd>${c.who || 'Nobody yet'}</dd></div>${line('Named person', c.acked, c.ack_due)}${line(c.answered && !c.held ? 'Full answer' : 'Full answer or progress update', c.held || c.answered, c.answer_due)}${line('Final answer', c.answered, c.final_due)}</dl>
${c.answered ? card('Final answer sent', h`<p><b>${comp.OUTCOMES[c.outcome]}.</b> Cause: ${comp.CAUSES[c.cause]}.</p>${c.lesson && h`<p>What we will change: ${c.lesson}</p>`}`)
    : !c.acked ? card('1. Say who is handling it', h`<form method="post" action="${at}" class="form">${select('Handled by', 'handler', all('SELECT id,name FROM admins WHERE disabled=0 ORDER BY name').map((a) => [a.id, a.name]), b.handler || req.admin.id)}${message('ack', comp.DRAFTS.ack(c, 'our complaints team'))}${told}<button class="btn" name="do" value="ack">Send and record</button></form>`)
      : h`${card('2. Send the final answer', final)}${!c.held && card('Need more time?', h`<p>Send a progress update before ${comp.day(c.answer_due)}. The final answer is then due by ${comp.day(c.final_due)}.</p><form method="post" action="${at}" class="form">${message('hold', comp.DRAFTS.hold(c))}${told}<button class="btn plain" name="do" value="hold">Send the update</button></form>`)}`}`, msg);
  };
  admin.get('/complaints/:id', need('tickets'), (req, res) => res.send(complaintPage(req)));
  admin.post('/complaints/:id', need('tickets'), act((r) => comp.act(r.admin, Number(r.params.id) || 0, r.body.do, { ...r.body, told: r.body.told === '1' }), complaintPage, (r) => `/admin/complaints/${Number(r.params.id)}?ok=1`));

  // ---- Support hours
  const hoursPage = (req, msg) => {
    const saved = hours.hours(), x = saved || hours.SUGGESTED;
    return show(req, 'Support hours', h`<p>${saved ? h`Customers see these on the <a href="/contact">contact page</a>, and the chat says when the team is back. Now: <b>${hours.nowText()}</b>` : 'Not set, so customers see no hours. The times below are only a suggestion until you save them.'}</p>
<form method="post" class="form">${select('Time zone', 'tz', hours.zones().map((z) => [z, z.replaceAll('_', ' ')]), x.tz)}${check('always', '1', 'Open 24 hours, every day', hours.always(x))}<fieldset class="week"><legend>Or choose the days and times</legend><small>These are not used while the box above is ticked. For midnight at the end of a day, write 00:00.</small>${[1, 2, 3, 4, 5, 6, 0].map((d) => h`<div>${check(`on${d}`, '1', hours.DAYS[d], !!x.days[d])}<label>From<input type="time" name="from${d}" value="${x.days[d]?.[0] || '09:00'}"></label><label>To<input type="time" name="to${d}" value="${(x.days[d]?.[1] || '17:00').replace('24:00', '00:00')}"></label></div>`)}</fieldset>${area('Days you are closed', 'closed', x.closed.join('\n'), { rows: 4, optional: true, hint: 'Public holidays and other days off, one on each line, as year-month-day. Complaint deadlines skip them too.' })}<div class="row"><button class="btn">Save</button>${saved && h`<button class="btn plain" name="do" value="clear" formnovalidate>Stop showing hours</button>`}</div></form>`, msg);
  };
  admin.get('/hours', need('settings'), (req, res) => res.send(hoursPage(req)));
  admin.post('/hours', need('settings'), act((r) => { const bad = hours.saveHours(r.body); if (!bad) audit(r.admin, 'Changed the support hours'); return bad; }, hoursPage, '/admin/hours?ok=1'));

  // ---- Status page
  const statusPage = (req, msg) => {
    const b = req.body || {}, on = [b.parts || []].flat(), live = [...status.current(), ...status.coming()], states = (i) => Object.entries(i.planned ? status.PLANNED : status.STATES);
    return show(req, 'Status page', h`<p>The <a href="/status">public page</a> checks each part by itself every five minutes. Write here when customers should know more, or before planned work.</p>
${card('Now', h`<ul class="list">${status.parts().map(([, n, ok, x]) => h`<li><b>${n}</b><span class="state ${ok ? 'on' : 'off'}">${x}</span></li>`)}</ul>`)}
${live.map((i) => card(i.title, h`<p>${status.stateName(i)}, since ${when(i.starts)}. ${i.updates.length} ${i.updates.length === 1 ? 'message' : 'messages'} so far.</p><form method="post" action="/admin/status/${i.id}" class="form">${select('How it stands', 'state', states(i), i.state)}${area('Message for customers', 'body', '', { rows: 3 })}<button class="btn small">Add to the page</button></form>`))}
${card('Tell customers about something', h`<form method="post" class="form">${field('Title', 'title', { value: b.title, attrs: 'maxlength="120"' })}${area('First message', 'body', b.body || '', { rows: 4, hint: 'Say what customers will notice and what they should do.' })}<fieldset><legend>What is affected</legend><div class="checks">${Object.entries(status.PARTS).map(([k, [n]]) => check('parts', k, n, on.includes(k)))}</div></fieldset>${select('How bad is it', 'impact', Object.entries(status.IMPACT), b.impact)}${select('Kind', 'planned', [['0', 'A problem now'], ['1', 'Planned work']], b.planned)}<div class="form cols">${field('Planned start, in UTC', 'starts', { type: 'datetime-local', optional: true, value: b.starts, hint: 'For planned work only.' })}${field('Planned end, in UTC', 'ends', { type: 'datetime-local', optional: true, value: b.ends, hint: 'For planned work only.' })}</div><button class="btn">Publish</button></form>`)}
<p class="fine">When this server is down, the status page is down too. A free outside monitor that watches <code>/healthz</code> can tell you about that.</p>`, msg);
  };
  admin.get('/status', need('settings'), (req, res) => res.send(statusPage(req)));
  admin.post('/status', need('settings'), act((r) => { const x = status.openIncident(r.admin, r.body); return typeof x === 'string' ? x : ''; }, statusPage, '/admin/status?ok=1'));
  admin.post('/status/:id', need('settings'), act((r) => status.updateIncident(r.admin, r.params.id, r.body), statusPage, '/admin/status?ok=1'));

  // ---- Off-site backups
  const mb = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);
  const backupsPage = (req, msg) => {
    const code = off.codeToSave(), on = off.offsiteOn(), copy = off.last('copy'), test = off.last('test'), runs = off.runs(), set = (k) => one('SELECT value FROM settings WHERE key=?', `offsite_${k}`)?.value;
    const typed = (label) => h`<form method="post" action="/admin/backups/code" class="form">${field('Recovery code', 'code', { attrs: 'autocomplete="off" spellcheck="false" maxlength="80"' })}<button class="btn">${label}</button></form>`;
    return show(req, 'Backups', h`<p>The server keeps 14 nightly copies of the database. If the server is lost, those are lost too, so this sends a locked copy to another company's storage every day, and each week downloads one and checks that it can be restored.</p>
${off.connected() && h`<dl class="facts"><div><dt>Off-site backups</dt><dd><span class="state ${on ? 'on' : 'off'}">${on ? 'On' : 'Off'}</span></dd></div><div><dt>Last copy</dt><dd>${copy ? `${when(copy.started)}, ${mb(copy.bytes)}` : 'None yet'}</dd></div><div><dt>Last restore test passed</dt><dd>${test ? when(test.started) : 'Not yet'}</dd></div><div><dt>Recovery code last checked</dt><dd>${set('code_ok') ? when(set('code_ok')) : 'Not yet'}</dd></div></dl>`}
${code && card('Save your recovery code', h`<p>Without this code nobody can open the copies, and we cannot make it again. Put it in a password manager or on paper, away from this server. Do not send it by chat or email.</p><p class="code"><code>${code}</code></p><p>Then type or paste it here to start the backups. It is not shown again after that.</p>${typed('I have saved it')}`)}
${on && h`<form method="post" class="row"><button class="btn" name="do" value="copy">Back up now</button>${copy && h`<button class="btn plain" name="do" value="test">Test a restore now</button>`}<button class="btn plain" name="do" value="off">Turn off</button></form>`}${off.connected() && off.codeSaved() && !on && h`<form method="post" class="row"><button class="btn" name="do" value="on">Turn on</button></form>`}
${runs.length > 0 && card('History', table(['When', 'What', 'Result', 'Detail'], runs.map((r) => [when(r.started), r.kind === 'copy' ? 'Copy' : 'Restore test', h`<span class="state ${r.status === 'ok' ? 'on' : 'off'}">${{ ok: 'Worked', failed: 'Failed', running: 'Working on it' }[r.status]}</span>`, r.status === 'ok' && r.kind === 'copy' ? h`${mb(r.bytes)}<br><small>${r.name}</small>` : r.detail || '']), ''), { more: off.busy() && h`<a href="/admin/backups">Check again</a>` })}
${card(off.connected() ? 'Change the storage' : 'Connect storage', h`<p>Any storage that speaks the S3 protocol works, such as Backblaze B2, Cloudflare R2, Amazon S3 or Hetzner. Use a different company from the one that hosts this server.</p><ol class="steps"><li>Make a new private bucket.</li><li>Make a key that can read, write, list and delete in that bucket only.</li><li>Copy the details here. A small test file is written, read and deleted before anything is saved.</li></ol><form method="post" action="/admin/backups/storage" class="form">${field('Storage address (endpoint)', 'endpoint', { value: req.body?.endpoint ?? set('endpoint'), attrs: 'placeholder="https://s3.eu-central-003.backblazeb2.com" autocomplete="off" spellcheck="false"' })}${field('Region', 'region', { value: req.body?.region ?? set('region'), optional: true, hint: 'For Backblaze it is the middle part of the address, such as eu-central-003. For Cloudflare R2 leave it empty.', attrs: 'autocomplete="off" spellcheck="false"' })}${field('Bucket name', 'bucket', { value: req.body?.bucket ?? set('bucket'), attrs: 'autocomplete="off" spellcheck="false"' })}${field('Key ID', 'id', { value: req.body?.id ?? set('id'), attrs: 'autocomplete="off" spellcheck="false"' })}${field('Secret key', 'secret', { type: 'password', optional: off.connected(), hint: off.connected() ? 'Saved. Leave empty to keep it.' : 'Stored encrypted. Never send it to anyone in a chat.', attrs: 'autocomplete="new-password"' })}<button class="btn">Test and save</button></form>`)}
${off.codeSaved() && card('Recovery code', h`<p>Check now and then that you can still find it.</p>${typed('Check my code')}<details><summary>I have lost the code</summary><p>This makes a new code and pauses the backups until you save it. Copies made before stay locked with the old code, so nobody can open them without it.</p><form method="post" class="row"><button class="btn small danger" name="do" value="newcode">Make a new code</button></form></details>`)}
<p class="fine">To restore after losing the server you also need a saved copy of <code>/etc/whitmore/env</code>. The steps are in <code>deploy/README.md</code>.</p>`, msg);
  };
  const slow = limit('backups', 20, 60, (r) => r.admin.id);
  admin.get('/backups', need('super'), (req, res) => res.send(backupsPage(req)));
  admin.post('/backups/storage', need('super'), slow, act((r) => off.connect(r.admin, r.body), backupsPage, '/admin/backups?ok=1'));
  admin.post('/backups/code', need('super'), slow, act((r) => off.confirmCode(r.admin, r.body.code), backupsPage, '/admin/backups?ok=1'));
  admin.post('/backups', need('super'), slow, (req, res) => {
    const b = req.body.do;
    if (b === 'on' || b === 'off') off.turn(req.admin, b === 'on');
    if (b === 'newcode') off.replaceCode(req.admin);
    // These can take minutes, so the page does not wait. The result shows in the history.
    if (off.offsiteOn() && !off.busy() && (b === 'copy' || b === 'test')) { audit(req.admin, b === 'copy' ? 'Started an off-site backup' : 'Started a restore test'); (b === 'copy' ? off.copyNow() : off.testNow()).catch((e) => console.error('Backup:', e.message)); }
    res.redirect(303, '/admin/backups');
  });
}
