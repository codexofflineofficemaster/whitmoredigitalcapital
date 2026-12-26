/** Pages for customer documents: the customer's library and signing page, and the team's library and templates. */
import { h, raw, md, when, date } from './html.js';
import { all, one, run, setting, setSetting, audit } from './db.js';
import { field, area, select, note } from './views.js';
import { card } from './panel.js';
import { icon } from './art.js';
import { limit, need } from './auth.js';
import { checkPassword, checkTotp, unseal } from './security.js';
import { checkClaims } from './claims.js';
import { openTicket } from './tickets.js';
import { documentFile, recordRows } from './document-pdf.js';
import * as D from './documents.js';

const STATE = { sent: 'Waiting to be opened', viewed: 'Opened, not signed', signed: 'Signed', declined: 'Declined', withdrawn: 'Withdrawn', expired: 'Expired' };
const label = (d) => (d.needs_sign ? STATE[D.state(d)] : d.status === 'sent' ? 'Sent, not opened' : d.status === 'viewed' ? 'Opened' : STATE[d.status]);
const tag = (d) => h`<span class="tag doc-${D.state(d)}">${label(d)}</span>`;
const paper = (body) => h`<article class="doc-paper" lang="en" translate="no">${md(body)}</article>`;
const facts = (rows) => h`<dl class="facts">${rows.map(([a, b]) => h`<div><dt>${a}</dt><dd>${b}</dd></div>`)}</dl>`;
/** Shows a refusal on the page it came from. Anything unexpected goes to the error page. */
const tryTo = (act, back) => async (req, res, next) => { try { await act(req, res); } catch (e) { if (!e.status) return next(e); res.status(e.status).send(back(req, note('bad', e.message), e)); } };
async function sendFile(res, d) { const f = await documentFile(d, D.signatureOf(d.id)); res.set({ 'Content-Type': f.type, 'Content-Disposition': `attachment; filename="${f.name}"`, 'Cache-Control': 'no-store' }).send(f.body); }

// ---- Customer
/** On the overview, only while something is waiting. */
export function documentsCard(customerId) {
  const l = D.waitingFor(customerId);
  return l.length > 0 && card(l.length > 1 ? 'Documents to sign' : 'A document to sign', h`<ul class="list">${l.map((d) => h`<li><a href="/account/documents/${d.id}">${d.title}</a><span>${d.due_at ? `Sign by ${date(d.due_at)}` : 'Read and sign'}</span></li>`)}</ul>`, { more: h`<a href="/account/documents">All documents</a>` });
}
export function documentCustomer(account, tabs) {
  const library = (req) => {
    const l = D.libraryOf(req.customer.id).filter((d) => d.status !== 'withdrawn'), wait = l.filter(D.canSign).reverse(), rest = l.filter((d) => !D.canSign(d));
    const row = (d, x) => h`<li><a href="/account/documents/${d.id}">${d.title}</a><span>${x}</span></li>`;
    return tabs(req, 'Documents', h`${wait.length > 0 && card('Waiting for you', h`<ul class="list">${wait.map((d) => row(d, d.due_at ? `Sign by ${date(d.due_at)}` : 'Read and sign'))}</ul>`)}
${card('Your documents', rest.length ? h`<ul class="list">${rest.map((d) => row(d, d.signed_at ? `Signed on ${date(d.signed_at)}` : d.needs_sign ? label(d) : `Received on ${date(d.created)}`))}</ul>` : h`<div class="empty-box">${icon('page')}<b>Nothing here yet</b><p>${req.customer.verified ? 'Agreements and notices appear here, with your signed copies.' : 'Confirm your email address first. Your agreements then appear here.'}</p></div>`)}`);
  };
  const signForm = (req, d) => h`<form method="post" action="/account/documents/${d.id}/sign" class="form"><input type="hidden" name="digest" value="${d.digest}">
${d.company && field(`Your role at ${d.company}`, 'capacity', { value: req.body.capacity, attrs: 'maxlength="80" autocomplete="organization-title"' })}
${field('Type your full name to sign', 'name', { value: req.body.name, hint: `As it is in the document: ${d.signer}`, attrs: 'maxlength="120" autocomplete="name"' })}
${req.customer.totp ? field('Six-digit code from your authenticator app', 'code', { attrs: 'inputmode="numeric" autocomplete="one-time-code" maxlength="7"' }) : field('Your password', 'password', { type: 'password', hint: 'To confirm that it is you', attrs: 'autocomplete="current-password"' })}
<label class="check"><input type="checkbox" name="agree" value="1" required> <span>${D.STATEMENT} <a href="/electronic-documents" target="_blank">About electronic documents</a></span></label><button class="btn">Sign this document</button></form>`;
  const view = (req, d, msg = '') => {
    const s = D.signatureOf(d.id), st = D.state(d);
    return tabs(req, d.title, h`${st === 'expired' && note('bad', 'The time to sign this document has passed. Ask us for a new copy if you still want it.')}${st === 'declined' && note('', 'You declined this document. If you change your mind, ask us for a new copy.')}
${req.lang && note('', 'This document is in English, and the English text is the one you sign. If you do not understand it fully, ask us before you sign.')}
${card(`Version ${d.version}, sent on ${date(d.created)}`, paper(d.body))}
${s && card('Signing record', facts(recordRows(d, s)))}
${D.canSign(d) && h`${card('Sign', signForm(req, d))}<details class="card doc-no"><summary>I do not want to sign</summary><form method="post" action="/account/documents/${d.id}/decline" class="form">${area('What is the problem?', 'reason', req.body.reason || '', { rows: 3, hint: 'Our team will read this and answer you in Messages.' })}<button class="btn danger">Decline this document</button></form></details>`}`, msg, h`<a class="btn plain" href="/account/documents/${d.id}/file">${icon('down')}${s ? 'Download signed copy' : 'Download'}</a>`);
  };
  const mine = (req, _res, next) => { req.doc = D.documentOf(req.customer.id, req.params.id); return req.doc ? next() : next('route'); };
  const again = (req, msg) => view(req, D.documentOf(req.customer.id, req.params.id) || req.doc, msg);
  account.get('/account/documents', (req, res) => res.send(library(req)));
  account.get('/account/documents/:id', mine, (req, res) => { D.opened(req.doc, req.ip); res.send(view(req, req.doc, req.query.signed ? note('good', 'Signed. Your copy is saved here, and we have sent you an email.') : '')); });
  account.get('/account/documents/:id/file', limit('doc-file', 60, 10, (r) => r.customer.id), mine, tryTo((req, res) => sendFile(res, req.doc), again));
  account.post('/account/documents/:id/sign', limit('doc-sign', 15, 15, (r) => r.customer.id), mine, tryTo(async (req, res) => {
    const c = req.customer, b = req.body;
    // Check the simple things first, so that a typing mistake does not use up a two-step code.
    if (D.canSign(req.doc) && !D.nameMatches(req.doc, b.name)) D.fail(`Type your name as it is in the document: ${req.doc.signer}`);
    if (c.totp) {
      const step = checkTotp(unseal(c.totp), b.code, c.totp_step);
      if (!step) D.fail('That code is not right or has been used. Wait for the next one and try again.', 401);
      run('UPDATE customers SET totp_step=? WHERE id=?', step, c.id);
    } else if (!(await checkPassword(b.password || '', c.password))) D.fail('That password is not right.', 401);
    D.signDocument(c, req.doc.id, { ...b, method: c.totp ? 'Two-step code' : 'Password', ip: req.ip, agent: req.get('user-agent') });
    res.redirect(`/account/documents/${req.doc.id}?signed=1`);
  }, again));
  account.post('/account/documents/:id/decline', limit('doc-no', 15, 15, (r) => r.customer.id), mine, tryTo((req, res) => {
    const c = req.customer, d = D.declineDocument(c, req.doc.id, req.body.reason, req.ip);
    openTicket({ subject: `Declined: ${d.title}`, category: 'support', channel: 'account', email: c.email, name: c.name, body: `I do not want to sign "${d.title}", version ${d.version}.\n\n${d.reason}`, customerId: c.id });
    res.redirect('/account/documents');
  }, again));
}

// ---- Team
/** On a customer's page in admin. */
export const customerDocumentsCard = (c, admin) => {
  if (!admin.can('documents')) return '';
  const l = D.libraryOf(c.id), pick = D.templates().filter((t) => t.active && (t.audience === 'all' || t.audience === c.kind));
  return card('Documents', h`${l.length ? h`<ul class="list">${l.map((d) => h`<li><a href="/admin/documents/${d.id}">${d.title}, version ${d.version}</a><span>${tag(d)} ${date(d.signed_at || d.created)}</span></li>`)}</ul>` : h`<p>No documents yet.</p>`}
${c.verified && !c.disabled && pick.length > 0 ? h`<form action="/admin/documents/send" class="bar"><input type="hidden" name="customer" value="${c.id}">${select('Send a document', 'slug', pick.map((t) => [t.slug, t.title]))}<button class="btn small">Continue</button></form>` : h`<p class="fine">Documents can be sent once the customer has confirmed their email address and the account is not blocked.</p>`}`);
};
export function documentAdmin(admin, { show, table, stopped }) {
  const ok = need('documents');
  const FILTER = { waiting: ['Waiting', `d.needs_sign=1 AND d.status IN ('sent','viewed')`], signed: ['Signed', "d.status='signed'"], declined: ['Declined', "d.status='declined'"], all: ['All', '1=1'] };
  const tabsBar = (on) => h`<nav class="seg" aria-label="Section"><a href="/admin/documents" ${raw(on === 'sent' ? 'aria-current="page"' : '')}>Sent documents</a><a href="/admin/documents/templates" ${raw(on === 'templates' ? 'aria-current="page"' : '')}>Templates</a></nav>`;
  const top = (on) => h`<div class="bar">${tabsBar(on)}</div>${!setting('legal_name') && note('bad', 'Your registered legal name is missing, so agreements show your trading name. Add it under Settings before customers sign.')}`;
  admin.get('/documents', ok, (req, res) => {
    const s = Object.hasOwn(FILTER, req.query.status || '') ? req.query.status : 'waiting', q = String(req.query.q || '').trim(), like = `%${q}%`;
    const list = all(`SELECT d.*,s.signed_at FROM documents d LEFT JOIN doc_signatures s ON s.document_id=d.id WHERE ${q ? '(d.signer LIKE ? OR d.email LIKE ? OR d.company LIKE ? OR d.title LIKE ? OR d.id=?)' : FILTER[s][1]} ORDER BY d.rowid DESC LIMIT 200`, ...(q ? [like, like, like, like, q] : []));
    res.send(show(req, 'Documents', h`${top('sent')}<div class="bar"><nav class="seg" aria-label="Status">${Object.entries(FILTER).map(([k, [t]]) => h`<a href="?status=${k}" ${raw(!q && s === k ? 'aria-current="page"' : '')}>${t}</a>`)}</nav><form class="find"><input name="q" aria-label="Search documents" placeholder="Name, email, title or reference" value="${q}"><button class="btn small">Search</button></form></div>
${table(['Document', 'Customer', 'State', 'Sent', 'Signed'], list.map((d) => [h`<a href="/admin/documents/${d.id}">${d.title}</a><br><small>Version ${d.version}</small>`, h`${d.company || d.signer}<br><small>${d.email}</small>`, tag(d), h`${when(d.created)}<br><small>${d.sent_by}</small>`, d.signed_at ? when(d.signed_at) : '']), q ? 'No documents match that search.' : 'No documents here.')}`));
  });

  // Templates. These addresses come before /documents/:id.
  const templateForm = (t, b = {}) => h`${field('Title', 'title', { value: b.title ?? t?.title, attrs: 'maxlength="120"' })}${area('Wording', 'body', b.body ?? t?.body ?? '', { rows: 24 })}<details><summary>What you can use in the wording</summary><p><code>## Heading</code>, <code>- list item</code>, <code>1. numbered item</code>, <code>**bold**</code>. Words in double braces are filled in when it is sent:</p><ul>${Object.entries({ ...D.BASE, ...(t ? D.EVENTS[t.event].fields : {}) }).map(([k, n]) => h`<li><code>{{${k}}}</code> ${n}</li>`)}</ul>${(!t || t.event === 'none') && h`<p>In a document that your team sends, any other word works too, such as <code>{{meeting_place}}</code>. You are asked for it when you send.</p>`}</details>`;
  const rulesForm = (t) => h`${select('When it is sent', 'event', Object.entries(D.EVENTS).map(([k, e]) => [k, e.name]), t?.event || 'none')}${select('Who gets it', 'audience', Object.entries(D.AUDIENCES), t?.audience || 'all')}${field('Days to sign', 'days', { type: 'number', value: t?.days ?? 0, hint: '0 means no limit', attrs: 'min="0" max="365"' })}
<label class="check"><input type="checkbox" name="needs_sign" value="1" ${raw(!t || t.needs_sign ? 'checked' : '')}> <span>The customer must sign it</span></label><label class="check"><input type="checkbox" name="auto" value="1" ${raw(!t || t.auto ? 'checked' : '')}> <span>Send it by itself at that step</span></label>`;
  const claimBox = (req) => { const l = req.claims || []; return l.length > 0 && h`${stopped(l)}<label class="check"><input type="checkbox" name="claims" value="1"> <span>I have checked these sentences with our lawyer. Publish them as they are.</span></label>`; };
  /** Agreements may need a sentence that the website may not use, so here the check can be answered. */
  const claimsOk = (req) => { req.claims = checkClaims(req.body.title || '', req.body.body || ''); if (!req.claims.length) return; if (req.body.claims !== '1') D.fail('Some sentences need a second look. They are listed below the wording.'); audit(req.admin, 'Published wording after a warning', req.claims.join(' ')); };
  const templatesPage = (req, msg) => show(req, 'Documents', h`${top('templates')}
${table(['Document', 'Sent', 'Who gets it', 'Legal check'], D.templates().map((t) => [h`<a href="/admin/documents/templates/${t.slug}">${t.title}</a><br><small>Version ${t.version}, ${date(t.created)}</small>`, !t.active ? 'Not in use' : t.event === 'none' || !t.auto ? 'By your team' : D.EVENTS[t.event].name, D.AUDIENCES[t.audience], t.lawyer ? `Checked by ${t.lawyer}` : h`<span class="tag doc-declined">Not checked by a lawyer</span>`]), 'No templates yet.')}
${card('Reminders', h`<form method="post" action="/admin/documents/reminders" class="bar">${field('Days between reminders', 'days', { type: 'number', value: setting('doc_remind_days'), hint: 'At most three for each document. 0 turns them off.', attrs: 'min="0" max="60"' })}<button class="btn small">Save</button></form>`)}`, msg, h`<a class="btn" href="/admin/documents/templates/new">New document</a>`);
  admin.get('/documents/templates', ok, (req, res) => res.send(templatesPage(req)));
  admin.post('/documents/reminders', ok, (req, res) => { const n = Number(req.body.days); if (!Number.isInteger(n) || n < 0 || n > 60) return res.status(400).send(templatesPage(req, note('bad', 'Enter a whole number from 0 to 60.'))); setSetting('doc_remind_days', n); audit(req.admin, 'Changed document reminders', `Every ${n} days`); return res.redirect('/admin/documents/templates?ok=1'); });
  const newPage = (req, msg) => show(req, 'New document', h`<form method="post" class="form">${templateForm(null, req.body)}${claimBox(req)}${rulesForm(null)}<button class="btn">Create document</button></form>`, msg);
  admin.get('/documents/templates/new', ok, (req, res) => res.send(newPage(req)));
  admin.post('/documents/templates/new', ok, tryTo((req, res) => { claimsOk(req); res.redirect(`/admin/documents/templates/${D.createTemplate(req.admin, req.body)}?ok=1`); }, newPage));
  const templatePage = (req, msg) => {
    const t = D.template(req.params.slug); if (!t) return show(req, 'Document not found', h`<p><a href="/admin/documents/templates">Back to templates</a></p>`);
    const n = D.missingCount(t), l = D.versions(t.slug), url = `/admin/documents/templates/${t.slug}`;
    return show(req, t.title, h`${!t.lawyer && note('bad', `Version ${t.version} has not been checked by a lawyer.`)}<div class="grid2"><div>${card(`Wording, version ${t.version}`, h`<form method="post" action="${url}/publish" class="form"><input type="hidden" name="version" value="${t.version}">${templateForm(t, req.body)}${claimBox(req)}<p class="fine">Publishing makes version ${t.version + 1}. Documents already sent or signed keep their own version.</p><button class="btn">Publish new version</button></form>`)}</div>
<div>${card('Rules', h`<form method="post" action="${url}/rules" class="form">${rulesForm(t)}<label class="check"><input type="checkbox" name="active" value="1" ${raw(t.active ? 'checked' : '')}> <span>In use</span></label><button class="btn">Save rules</button></form>`)}
${n > 0 && card('Send to current customers', h`<p>${n} ${n === 1 ? 'customer has' : 'customers have'} not had version ${t.version}. Each one gets an email.</p><form method="post" action="${url}/everyone" class="form"><input type="hidden" name="version" value="${t.version}"><label class="check"><input type="checkbox" name="sure" value="1" required> <span>Send it to ${n === 1 ? 'this customer' : `all ${n}`} now</span></label><button class="btn">Send</button></form>`)}
${card('Legal check', t.lawyer ? h`<p>Version ${t.version} was checked by ${t.lawyer}, recorded on ${date(t.checked)}.</p>` : h`<form method="post" action="${url}/checked" class="form"><input type="hidden" name="version" value="${t.version}">${field('Lawyer or firm that checked this version', 'lawyer', { attrs: 'maxlength="120"' })}<button class="btn">Record the check</button></form>`)}
${card('Versions', h`<ul class="list">${l.map((v) => h`<li><a href="${url}/v/${v.version}">Version ${v.version}</a><span>${date(v.created)}, ${v.who}${v.lawyer && ', checked'}</span></li>`)}</ul>`)}</div></div>`, msg, h`<a class="btn plain" href="/admin/documents/templates">All templates</a>`);
  };
  admin.get('/documents/templates/:slug', ok, (req, res) => res.status(D.template(req.params.slug) ? 200 : 404).send(templatePage(req, req.query.sent ? note('good', `Sent to ${Number(req.query.sent) || 0} customers.`) : '')));
  admin.get('/documents/templates/:slug/v/:n', ok, (req, res, next) => { const v = D.versions(req.params.slug).find((x) => x.version === Number(req.params.n)); if (!v) return next(); res.send(show(req, `${v.title}, version ${v.version}`, h`${card(`Published ${when(v.created)} by ${v.who}`, paper(v.body))}<p class="fine">Fingerprint (SHA-256): <code>${v.digest}</code></p>`, '', h`<a class="btn plain" href="/admin/documents/templates/${v.slug}">Back</a>`)); });
  const act = (name, fn) => admin.post(`/documents/templates/:slug/${name}`, ok, tryTo((req, res) => { const q = fn(req); res.redirect(`/admin/documents/templates/${req.params.slug}?${q || 'ok=1'}`); }, templatePage));
  act('publish', (req) => { claimsOk(req); D.publishVersion(req.admin, req.params.slug, req.body); });
  act('rules', (req) => D.saveRules(req.admin, req.params.slug, req.body));
  act('checked', (req) => D.markChecked(req.admin, req.params.slug, req.body.version, req.body.lawyer));
  act('everyone', (req) => { if (req.body.sure !== '1') D.fail('Tick the box first.'); return `sent=${D.sendToMissing(req.admin, req.params.slug, req.body.version)}`; });

  // Sending to one customer
  const sendPage = (req, msg) => {
    const b = { ...req.query, ...req.body }, c = one('SELECT * FROM customers WHERE id=?', Number(b.customer) || 0), t = D.template(String(b.slug || ''));
    if (!c || !t) return show(req, 'Send a document', h`<p>Choose the customer first, under <a href="/admin/customers">Customers</a>.</p>`, msg);
    const ask = D.askFor(t);
    return show(req, `Send: ${t.title}`, h`${!t.lawyer && note('bad', `Version ${t.version} has not been checked by a lawyer.`)}<form method="post" action="/admin/documents/send" class="form"><p>To <b>${c.company || c.name}</b>, ${c.email}. ${t.needs_sign ? 'They get an email and sign it in their account.' : 'They get an email and can read it in their account.'}</p><input type="hidden" name="customer" value="${c.id}"><input type="hidden" name="slug" value="${t.slug}">${ask.map(([k, n]) => field(n, `v_${k}`, { value: b[`v_${k}`], attrs: 'maxlength="500"' }))}<div class="row"><button class="btn">Send document</button><a class="btn plain" href="/admin/customers/${c.id}">Cancel</a></div></form>${card(`Wording, version ${t.version}`, paper(t.body))}`, msg);
  };
  admin.get('/documents/send', ok, (req, res) => res.send(sendPage(req)));
  admin.post('/documents/send', ok, limit('doc-send', 200, 60, (r) => r.admin.id), tryTo((req, res) => {
    const b = req.body, vars = Object.fromEntries(Object.entries(b).filter(([k]) => k.startsWith('v_')).map(([k, v]) => [k.slice(2), v]));
    res.redirect(`/admin/documents/${D.sendDocument(req.admin, b.customer, String(b.slug), vars).id}?ok=1`);
  }, sendPage));

  // One document
  const docPage = (req, msg) => {
    const d = D.document(req.params.id); if (!d) return show(req, 'Document not found', h`<p><a href="/admin/documents">Back to documents</a></p>`);
    const s = D.signatureOf(d.id), open = ['sent', 'viewed'].includes(d.status);
    return show(req, d.title, h`${facts([['Customer', d.customer_id ? h`${req.admin.can('customers') ? h`<a href="/admin/customers/${d.customer_id}">${d.company || d.signer}</a>` : d.company || d.signer}, ${d.email}` : `${d.company || d.signer}, ${d.email} (account closed)`], ['State', tag(d)], ['Version', String(d.version)], ['Sent', `${when(d.created)}, ${d.sent_by}`], ...(d.due_at ? [['Sign by', when(d.due_at)]] : []), ...(d.reason ? [['Reason', d.reason]] : [])])}
${s && card('Signing record', h`${D.intact(d) ? note('good', 'Checked now: the document and the signing record are exactly as they were signed.') : note('bad', 'Warning: the document or the signing record no longer matches what was signed. Do not rely on it. Look at your backups.')}${facts(recordRows(d, s))}`)}
${card('History', h`<ul class="list">${D.historyOf(d.id).map((e) => h`<li><b>${e.action}</b><span>${when(e.created)}, ${e.who}${e.ip && `, ${e.ip}`}</span></li>`)}</ul>`)}
${open && h`<div class="grid2">${card('Withdraw', h`<form method="post" action="/admin/documents/${d.id}/withdraw" class="form">${field('Reason, for your records', 'reason', { optional: true, attrs: 'maxlength="500"' })}<button class="btn danger">Withdraw this document</button></form>`)}${D.canSign(d) && card('Reminder', h`<p>${d.reminders ? `${d.reminders} sent, last on ${date(d.reminded_at)}.` : 'None sent yet.'}</p><form method="post" action="/admin/documents/${d.id}/remind"><button class="btn">Send a reminder now</button></form>`)}</div>`}
${D.canResend(d) && card('Send it again', h`<p>Sends the same text to the customer as a new copy.${d.key && ' Do this only if the investment or loan is still waiting for it.'}</p><form method="post" action="/admin/documents/${d.id}/again"><button class="btn">Send again</button></form>`)}
${card('The document', paper(d.body))}`, msg, h`<a class="btn plain" href="/admin/documents/${d.id}/file">${icon('down')}${s ? 'Download signed copy' : 'Download'}</a>`);
  };
  admin.get('/documents/:id', ok, (req, res) => res.status(D.document(req.params.id) ? 200 : 404).send(docPage(req)));
  admin.get('/documents/:id/file', ok, tryTo(async (req, res) => { const d = D.document(req.params.id) || D.fail('Document not found', 404); audit(req.admin, 'Downloaded a document', `${d.title}, ${d.id}`); await sendFile(res, d); }, docPage));
  admin.post('/documents/:id/withdraw', ok, tryTo((req, res) => { D.withdrawDocument(req.admin, req.params.id, req.body.reason); res.redirect(`/admin/documents/${req.params.id}?ok=1`); }, docPage));
  admin.post('/documents/:id/again', ok, tryTo((req, res) => res.redirect(`/admin/documents/${D.resendDocument(req.admin, req.params.id).id}?ok=1`), docPage));
  admin.post('/documents/:id/remind', ok, limit('doc-remind', 100, 60, (r) => r.admin.id), tryTo((req, res) => { D.remindOne(req.admin, req.params.id); res.redirect(`/admin/documents/${req.params.id}?ok=1`); }, docPage));
}
