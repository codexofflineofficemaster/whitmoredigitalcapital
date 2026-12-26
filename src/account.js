import { Router } from 'express';
import QRCode from 'qrcode';
import { h, raw, md, when } from './html.js';
import { choices } from './i18n/index.js';
import { page, hero, field, area, select, note } from './views.js';
import { all, one, run, now, setting, audit } from './db.js';
import { hashPassword, checkPassword, newTotpSecret, checkTotp, seal, unseal } from './security.js';
import { startSession, endSession, endAll, needCustomer, makeToken, peekToken, useToken, limit } from './auth.js';
import { panel, card } from './panel.js';
import { icon } from './art.js';
import { TABS } from './app-shell.js';
import { dashboard } from './dashboard.js';
import { countryName, CURRENCIES } from './defaults.js';
import { sendTemplate, link } from './mail.js';
import { openTicket, addMessage, answer, history, ref } from './tickets.js';
import { isEmail } from './public.js';
import { humanBox, isHuman, NOT_HUMAN } from './human.js';
import { openCountries } from './pages.js';
import { personalData, closeAccount, hasRetainedRecords } from './privacy.js';
import { platformCustomer } from './platform-web.js';
import { documentCustomer } from './documents-web.js';
import { issueFor } from './documents.js';
import { noteEvent } from './fraud.js';
import { sourceOf, heardOf, HEARD_OPTIONS, touch } from './sources.js';
import { openedAccount, confirmedAccount, leadFrom } from './sales.js';
import { startSeries } from './series.js';
import { reviewsOn } from './reviews.js';
import { reviewPages } from './sales-web.js';
import { screenSoon } from './compliance.js';
import { moneyCustomer } from './money-web.js';
import { companyCustomer } from './company-web.js';
import { waitingFor, invitations } from './company.js';
import { investCustomer } from './invest-web.js';
import { loanCustomer } from './loans-web.js';
import { statementCustomer } from './statements-web.js';
import { moneyOpen } from './money.js';

export const account = Router();
export { openCountries };
const box = (req, title, body, msg) => page(req, { title, index: false, cls: 'entry', body: h`${hero(title)}<section class="wrap band narrow">${msg}${body}</section>` });
const PW = 'minlength="12" maxlength="200" autocomplete="new-password"';
const badPw = (p) => (typeof p !== 'string' || p.length < 12 || p.length > 200 ? 'Use a password of at least 12 characters.' : /^(.)\1+$|password|123456|qwerty/i.test(p) ? 'That password is too easy to guess.' : '');
export { badPw, PW, box };

const regForm = (v = {}) => h`<form method="post" class="form"><fieldset class="pick"><legend>Account for</legend><label><input type="radio" name="kind" value="person" ${raw(v.kind !== 'company' ? 'checked' : '')}> Me</label><label><input type="radio" name="kind" value="company" ${raw(v.kind === 'company' ? 'checked' : '')}> A company</label></fieldset>
${field('Full name', 'name', { value: v.name, attrs: 'autocomplete="name" maxlength="80"' })}<div class="only-company">${field('Company name', 'company', { value: v.company, optional: true, attrs: 'autocomplete="organization" maxlength="120"' })}</div>
${field('Email', 'email', { type: 'email', value: v.email, attrs: 'autocomplete="email" maxlength="200"' })}
<label>Country<select name="country" required><option value="">Choose</option>${Object.entries(openCountries()).map(([r, l]) => h`<optgroup label="${r}">${l.map((c) => [countryName(c), c]).sort().map(([n, c]) => h`<option value="${c}" ${raw(v.country === c ? 'selected' : '')}>${n}</option>`)}</optgroup>`)}</select></label>
${select('Home currency', 'currency', CURRENCIES.map((c) => [c, c]), v.currency || 'USD')}
${field('Password', 'password', { type: 'password', hint: 'At least 12 characters', attrs: PW })}
${select('How did you hear about us?', 'heard', HEARD_OPTIONS, v.heard || '')}
<label class="check"><input type="checkbox" name="agree" required> <span>I am 18 or over and accept the <a href="/terms" target="_blank">terms of use</a>, the <a href="/privacy" target="_blank">privacy notice</a> and <a href="/electronic-documents" target="_blank">electronic documents</a>.</span></label>
${humanBox()}<button class="btn">Create account</button><p>Already have one? <a href="/login">Log in</a></p></form>`;
account.get('/register', (req, res) => (req.customer ? res.redirect('/account') : res.send(box(req, 'Create an account', regForm()))));
account.post('/register', limit('register', 8, 60), async (req, res) => {
  const b = req.body;
  const email = String(b.email || '').toLowerCase().trim();
  const err = !b.name?.trim() ? 'Please enter your name.' : !isEmail(email) ? 'Please enter a valid email address.' : b.kind === 'company' && !b.company?.trim() ? 'Please enter the company name.'
    : !Object.values(openCountries()).flat().includes(b.country) ? 'Whitmore is not available in that country.' : !CURRENCIES.includes(b.currency) ? 'Please choose a currency.' : !b.agree ? 'Please accept the terms.' : badPw(b.password);
  if (err) return res.status(400).send(box(req, 'Create an account', regForm(b), note('bad', err)));
  if (!(await isHuman(req))) return res.status(400).send(box(req, 'Create an account', regForm(b), note('bad', NOT_HUMAN)));
  const pw = await hashPassword(b.password);
  if (one('SELECT 1 FROM customers WHERE email=?', email)) return res.status(400).send(box(req, 'Create an account', regForm(b), note('bad', 'We could not create that account. If you already have one, log in or reset your password.')));
  const id = Number(run('INSERT INTO customers(email,password,kind,name,company,country,currency,created,accepted) VALUES(?,?,?,?,?,?,?,?,?)', email, pw, b.kind === 'company' ? 'company' : 'person', b.name.trim().slice(0, 80), b.kind === 'company' ? b.company.trim().slice(0, 120) : null, b.country, b.currency, now(), `${when(now())}, version of ${setting('legal_date')}`).lastInsertRowid);
  openedAccount({ id, email }, sourceOf(req), heardOf(b.heard));
  screenSoon(id);
  sendTemplate('verify', email, { name: b.name, link: link(`/verify?t=${makeToken('verify', id, 864e5)}`) }, req.lang);
  noteEvent('register', id, req);
  startSession(res, 'customer', id, 'full');
  res.redirect('/account');
});
account.get('/verify', (req, res) => {
  const t = useToken('verify', req.query.t);
  if (t) {
    run('UPDATE customers SET verified=1 WHERE id=?', t.user_id);
    // A fault in a document must not stop someone from confirming their address.
    try { issueFor('signup', t.user_id); } catch (e) { console.error('Sign-up documents:', e.message); }
    const c = one('SELECT * FROM customers WHERE id=?', t.user_id);
    if (c) { confirmedAccount(c); startSeries('account', c.email, c.name); }
  }
  res.status(t ? 200 : 400).send(box(req, t ? 'Email confirmed' : 'Link expired', h`<p>${t ? 'Thank you. Your email address is confirmed.' : 'This link has been used or is too old. You can send a new one from your account.'}</p><p><a class="btn" href="/account">Go to my account</a></p>`));
});

const login = () => h`<form method="post" class="form">${field('Email', 'email', { type: 'email', attrs: 'autocomplete="username"' })}${field('Password', 'password', { type: 'password', attrs: 'autocomplete="current-password"' })}${humanBox()}<button class="btn">Log in</button><p><a href="/forgot">Forgot your password?</a> New here? <a href="/register">Create an account</a></p></form>`;
const code = h`<form method="post" action="/login/code" class="form">${field('Six-digit code from your authenticator app', 'code', { attrs: 'inputmode="numeric" autocomplete="one-time-code" maxlength="7" autofocus' })}<button class="btn">Continue</button></form>`;
account.get('/login', (req, res) => (req.customer ? res.redirect('/account') : res.send(box(req, 'Log in', login()))));
account.post('/login', limit('login', 20, 15), limit('login-mail', 8, 15, (r) => String(r.body.email).toLowerCase()), async (req, res) => {
  if (!(await isHuman(req))) return res.status(400).send(box(req, 'Log in', login(), note('bad', NOT_HUMAN)));
  const u = one('SELECT * FROM customers WHERE email=? AND disabled=0', String(req.body.email || '').toLowerCase().trim());
  if (!(await checkPassword(req.body.password || '', u?.password))) { noteEvent('fail', u?.id, req); return res.status(401).send(box(req, 'Log in', login(), note('bad', 'That email and password do not match.'))); }
  if (!u.totp) noteEvent('login', u.id, req);
  startSession(res, 'customer', u.id, u.totp ? 'code' : 'full');
  if (u.totp) return res.send(box(req, 'Two-step login', code));
  res.redirect('/account');
});
account.post('/login/code', limit('code', 10, 15), (req, res) => {
  const u = req.customerPending;
  if (!u?.totp) return res.redirect('/login');
  const step = checkTotp(unseal(u.totp), req.body.code, u.totp_step);
  if (!step) { noteEvent('fail', u.id, req); return res.status(401).send(box(req, 'Two-step login', code, note('bad', 'That code is not right or has been used. Try the next one.'))); }
  noteEvent('login', u.id, req);
  run('UPDATE customers SET totp_step=? WHERE id=?', step, u.id);
  endSession(req, res, 'customer');
  startSession(res, 'customer', u.id, 'full');
  res.redirect('/account');
});
account.post('/logout', (req, res) => { endSession(req, res, 'customer'); res.redirect('/'); });

const forgot = () => h`<form method="post" class="form">${field('Email', 'email', { type: 'email' })}${humanBox()}<button class="btn">Send a reset link</button></form>`;
account.get('/forgot', (req, res) => res.send(box(req, 'Reset your password', forgot())));
account.post('/forgot', limit('forgot', 5, 60), async (req, res) => {
  if (!(await isHuman(req))) return res.status(400).send(box(req, 'Reset your password', forgot(), note('bad', NOT_HUMAN)));
  const u = one('SELECT * FROM customers WHERE email=? AND disabled=0', String(req.body.email || '').toLowerCase().trim());
  if (u) sendTemplate('reset', u.email, { name: u.name, link: link(`/reset?t=${makeToken('reset', u.id, 36e5)}`) }, req.lang || undefined);
  res.send(box(req, 'Check your email', h`<p>If that address has an account, a reset link is on its way.</p>`));
});
const reset = () => h`<form method="post" class="form">${field('New password', 'password', { type: 'password', hint: 'At least 12 characters', attrs: PW })}${humanBox()}<button class="btn">Save password</button></form>`;
account.get('/reset', (req, res) => (peekToken('reset', req.query.t) ? res.send(box(req, 'Choose a new password', reset())) : res.status(400).send(box(req, 'Link expired', h`<p><a href="/forgot">Ask for a new link</a></p>`))));
account.post('/reset', limit('reset', 10, 60), async (req, res) => {
  const err = badPw(req.body.password);
  if (err) return res.status(400).send(box(req, 'Choose a new password', reset(), note('bad', err)));
  if (!(await isHuman(req))) return res.status(400).send(box(req, 'Choose a new password', reset(), note('bad', NOT_HUMAN)));
  const t = useToken('reset', req.query.t);
  if (!t) return res.status(400).send(box(req, 'Link expired', h`<p><a href="/forgot">Ask for a new link</a></p>`));
  run('UPDATE customers SET password=? WHERE id=?', await hashPassword(req.body.password), t.user_id);
  endAll('customer', t.user_id); noteEvent('reset', t.user_id, req);
  res.send(box(req, 'Password changed', h`<p><a class="btn" href="/login">Log in</a></p>`));
});

const tabs = (req, title, body, msg, actions = '') => {
  const c = req.customer, m = ['/account/messages', 'Messages', 'chat'];
  return panel(req, { title, body, msg, actions, kind: 'client', logout: '/logout', exact: ['/account'], user: { name: c.company || c.name, note: c.email },
    groups: [['', [['/account', 'Overview', 'home']]], ['Money', [['/account/invest', 'Investments', 'plans'], ['/account/loans', 'Loans', 'loan'], ['/account/wallet', 'Wallet', 'wallet'], ...(moneyOpen(c) ? [['/account/portfolio', 'Portfolio', 'chart'], ['/account/statements', 'Statements and tax', 'list']] : [])]], ['Research', [['/account/markets', 'Markets', 'chart'], ['/learn', 'Guides', 'book']]], ['Account', [m, ...((c.kind === 'company' && moneyOpen(c)) || waitingFor(c.id).length || invitations(c.id).length ? [['/account/company', 'Company approvals', 'people', waitingFor(c.id).length]] : []), ['/account/documents', 'Documents', 'page'], ['/account/verification', 'Identity check', 'shield'], ...(reviewsOn() ? [['/account/review', 'Your review', 'star']] : []), ['/account/settings', 'Settings', 'gear'], ['/', 'Back to the website', 'page']]]],
    tabs: TABS });
};
account.use('/account', needCustomer);
companyCustomer(account, tabs);
moneyCustomer(account, tabs);
investCustomer(account, tabs);
loanCustomer(account, tabs);
statementCustomer(account, tabs);
dashboard(account, tabs);
documentCustomer(account, tabs);
platformCustomer(account, tabs);
reviewPages(account, tabs);
account.post('/account/verify', limit('verify', 4, 60), (req, res) => { if (!req.customer.verified) sendTemplate('verify', req.customer.email, { name: req.customer.name, link: link(`/verify?t=${makeToken('verify', req.customer.id, 864e5)}`) }); res.redirect('/account'); });

export const thread = (list) => h`<div class="thread">${list.map((m) => h`<article class="${m.author}"><header>${{ customer: 'Customer', agent: 'Whitmore team', ai: 'Whitmore AI assistant', bot: 'Whitmore assistant', event: 'Update', note: 'Internal note', draft: 'AI draft' }[m.author]}<time>${when(m.created)}</time></header><div translate="no">${md(m.body)}</div></article>`)}</div>`;
account.get('/account/messages', (req, res) => {
  const list = all('SELECT * FROM tickets WHERE customer_id=? ORDER BY updated DESC', req.customer.id);
  res.send(tabs(req, 'Messages', h`<div class="grid2"><div>${card('Your conversations', list.length ? h`<ul class="list">${list.map((t) => h`<li><a href="/account/messages/${t.id}">${t.subject}</a><span>${ref(t.id)}, ${{ open: 'waiting for us', waiting: 'answered', closed: 'closed' }[t.status]}</span></li>`)}</ul>` : h`<div class="empty-box">${icon('chat')}<b>No conversations yet</b><p>Ask a question here, or use the chat button at any time.</p></div>`)}</div>${card('Ask a question', h`<form method="post" class="form">${field('Subject', 'subject', { attrs: 'maxlength="120"' })}${select('About', 'category', [['support', 'My account or a general question'], ['sales', 'Investment plans or loans'], ['complaint', 'Complaint']])}${area('Message', 'message', '')}<button class="btn">Send</button></form>`)}</div>`));
});
account.post('/account/messages', limit('ticket', 10, 60), (req, res) => {
  const b = req.body, c = req.customer;
  if (!b.subject?.trim() || !b.message?.trim()) return res.redirect('/account/messages');
  const category = ['support', 'sales', 'complaint'].includes(b.category) ? b.category : 'support';
  const id = openTicket({ subject: b.subject.slice(0, 120), category, channel: 'account', email: c.email, name: c.name, body: b.message.slice(0, 8000), customerId: c.id });
  if (category === 'sales' && c.verified) { const src = sourceOf(req), lead = leadFrom({ email: c.email, name: c.name, company: c.company, kind: c.kind, interest: 'Investment plans or loans', customerId: c.id, src, event: 'Asked a question from their account.', ticketId: id }); if (lead.fresh) touch('enquiry', src, { leadId: lead.id, customerId: c.id }); }
  if (category !== 'complaint') answer(id);
  res.redirect(`/account/messages/${id}`);
});
const mine = (req) => one('SELECT * FROM tickets WHERE id=? AND customer_id=?', Number(req.params.id) || 0, req.customer.id);
account.get('/account/messages/:id', (req, res, next) => { const t = mine(req); if (!t) return next(); res.send(tabs(req, t.subject, card(ref(t.id), h`${thread(history(t.id))}<form method="post" class="form">${area('Reply', 'message', '')}<button class="btn">Send</button></form>`, { more: h`<a href="/account/messages">All messages</a>` }))); });
account.post('/account/messages/:id', limit('ticket-reply', 30, 60), (req, res, next) => { const t = mine(req); if (!t) return next(); if (req.body.message?.trim()) { addMessage(t.id, 'customer', req.body.message.slice(0, 8000)); if (t.category !== 'complaint') answer(t.id); } res.redirect(`/account/messages/${t.id}`); });

const settings = async (req, res, msg) => {
  const c = one('SELECT * FROM customers WHERE id=?', req.customer.id);
  let enrol = '';
  if (!c.totp) { const s = newTotpSecret(); enrol = h`<p>Scan this with an authenticator app, then enter the code it shows.</p><img class="qr" alt="QR code for your authenticator app" src="${await QRCode.toDataURL(`otpauth://totp/Whitmore:${encodeURIComponent(c.email)}?secret=${s}&issuer=Whitmore`)}"><p>Or type this key: <code>${s}</code></p><form method="post" action="/account/2fa" class="form"><input type="hidden" name="secret" value="${seal(s)}">${field('Code', 'code', { attrs: 'inputmode="numeric" autocomplete="one-time-code"' })}<button class="btn">Turn on</button></form>`; }
  res.send(tabs(req, 'Settings', h`<div class="cards"><section><h2>Your details</h2><form method="post" class="form">${field('Name', 'name', { value: c.name, attrs: 'maxlength="80"' })}${select('Home currency', 'currency', CURRENCIES.map((x) => [x, x]), c.currency)}<p translate="no">${c.email}</p><p>${countryName(c.country)}${c.company ? `, ${c.company}` : ''}</p><button class="btn">Save</button></form></section>
<section><h2>Two-step login</h2>${enrol || h`<p>On.</p><form method="post" action="/account/2fa/off" class="form">${field('Password', 'password', { type: 'password', attrs: 'autocomplete="current-password"' })}<button class="btn">Turn off</button></form>`}</section>
<section><h2>Password</h2><form method="post" action="/account/password" class="form">${field('Current password', 'old', { type: 'password', attrs: 'autocomplete="current-password"' })}${field('New password', 'password', { type: 'password', attrs: PW })}<button class="btn">Change password</button></form></section>
${choices(req).length > 0 && h`<section><h2>Your language</h2><p>We use it for your account and for our emails.</p><p class="row" translate="no">${choices(req).map(([code, own, url, on]) => h`<a class="btn small ${on ? '' : 'plain'}" href="${url}" hreflang="${code}" lang="${code}" ${raw(on ? 'aria-current="true"' : '')}>${own}</a>`)}</p></section>`}
<section><h2>Your information</h2><p>Download everything we hold about your account, including your messages.</p><p><a class="btn plain" href="/account/data">Download my information</a></p></section>
<section><h2>Close my account</h2><p>If there are no verification or financial records, your account and messages are deleted straight away. This cannot be undone. We keep complaints and documents you signed, and stop any newsletter. Accounts with retained records need a closure review.</p><form method="post" action="/account/close" class="form">${field('Password', 'password', { type: 'password', attrs: 'autocomplete="current-password"' })}<label class="check"><input type="checkbox" name="sure" required> <span>I understand that this cannot be undone.</span></label><button class="btn danger">Close my account</button></form></section></div>`, msg));
};
account.get('/account/settings', (req, res) => settings(req, res));
account.post('/account/settings', (req, res) => { if (req.body.name?.trim() && CURRENCIES.includes(req.body.currency)) run('UPDATE customers SET name=?,currency=? WHERE id=?', req.body.name.trim().slice(0, 80), req.body.currency, req.customer.id); return settings(req, res, note('good', 'Saved.')); });
account.post('/account/2fa', limit('enrol', 15, 15), (req, res) => {
  let s = ''; try { s = unseal(req.body.secret); } catch { /* altered */ }
  const step = s && !req.customer.totp && checkTotp(s, req.body.code);
  if (!step) return settings(req, res, note('bad', 'That code did not match. Scan the new QR code and try again.'));
  run('UPDATE customers SET totp=?,totp_step=? WHERE id=?', seal(s), step, req.customer.id); noteEvent('twofa_on', req.customer.id, req);
  return settings(req, res, note('good', 'Two-step login is on.'));
});
account.post('/account/2fa/off', limit('pw', 8, 15), async (req, res) => { const ok = await checkPassword(req.body.password || '', req.customer.password); if (ok) { run('UPDATE customers SET totp=NULL WHERE id=?', req.customer.id); noteEvent('twofa_off', req.customer.id, req); } return settings(req, res, ok ? note('good', 'Two-step login is off.') : note('bad', 'That password is not right.')); });
account.post('/account/password', limit('pw', 8, 15), async (req, res) => {
  const err = (await checkPassword(req.body.old || '', req.customer.password)) ? badPw(req.body.password) : 'Your current password is not right.';
  if (err) return settings(req, res, note('bad', err));
  run('UPDATE customers SET password=? WHERE id=?', await hashPassword(req.body.password), req.customer.id); noteEvent('password', req.customer.id, req);
  endAll('customer', req.customer.id); startSession(res, 'customer', req.customer.id, 'full');
  return settings(req, res, note('good', 'Password changed. Other devices are logged out.'));
});
account.get('/account/data', limit('data', 10, 60), (req, res) => res.set({ 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="whitmore-my-information.json"' }).send(JSON.stringify(personalData(req.customer.id, { includeVerification: true }), null, 2)));
account.post('/account/close', limit('pw', 8, 15), async (req, res) => {
  if (!req.body.sure || !(await checkPassword(req.body.password || '', req.customer.password))) return settings(req, res, note('bad', 'Not closed. Tick the box and enter your current password.'));
  if (hasRetainedRecords(req.customer.id)) return res.status(409).send(tabs(req, 'Account closure', card('Contact support', h`<p>Your account has verification or test-finance records. Contact support for an account closure and retention review. No records have been deleted.</p>`)));
  closeAccount(req.customer.id); audit(null, 'Customer closed their account', `Customer ${req.customer.id}`); endSession(req, res, 'customer');
  req.customer = null;
  return res.send(box(req, 'Your account is closed', h`<p>Your account and messages have been deleted. We keep any documents you signed.</p><p><a href="/">Go to the home page</a></p>`));
});
