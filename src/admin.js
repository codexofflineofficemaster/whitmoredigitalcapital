import { Router } from 'express';
import QRCode from 'qrcode';
import { h, raw, md, when, date } from './html.js';
import { asset, field, area, select, note } from './views.js';
import { all, one, run, now, setting, setSetting, blockRaw, plans, audit, db } from './db.js';
import { hashPassword, checkPassword, newTotpSecret, checkTotp, seal, unseal } from './security.js';
import { startSession, endSession, setCookie, readCookie, clearCookie, endAll, needAdmin, need, makeToken, peekToken, completeSetup, setAdminDisabled, limit } from './auth.js';
import { aiReady } from './chat.js';
import { PERMS, PROVIDERS, JOBS, MODES, BLOCKS, REGIONS, countryName, SETTINGS } from './defaults.js';
import { checkClaims } from './claims.js';
import { sendTemplate, link, sendSmtpTest, design, queue, canSend } from './mail.js';
import { askJson } from './ai.js';
import { humanOn, humanBox, askCloudflare } from './human.js';
import { submit } from './seo.js';
import { CALLBACK, msOn, msAddress, msSave, msStart, msFinish, msDisconnect, isFree } from './microsoft.js';
import { SITE_URL } from './env.js';
import { TOPICS, writeGuide, guideTopics } from './guides.js';
import { panel, gate, card, bars } from './panel.js';
import { icon } from './art.js';
import { is } from './live.js';
import { adminMore, download } from './admin-more.js';
import { staffChat } from './staffchat.js';
import { adminSales, SALES_COUNT, salesToday } from './sales-admin.js';
import { rulesAdmin } from './rules-web.js';
import { contentAdmin, CONTENT_COUNT } from './content-web.js';
import { crmAdmin, CRM_COUNT } from './crm-web.js';
import { phoneAdmin } from './phone-web.js';
import { inboxAdmin } from './inbox-web.js';
import { campaignsAdmin } from './campaigns-web.js';
import { INBOX_COUNT } from './inbox.js';
import { leadsAdmin } from './leads-web.js';
import { automationAdmin, TODAY_COUNT, TEAM_ROLES } from './automation-web.js';
import { excluded } from './markets.js';
import { searchAdmin, creditFields, readCredit } from './search-admin.js';
import { messaging } from './messaging.js';
import { CHANNELS, LIVE, blocked, channelName, outside, aiBarred } from './channels.js';
import { personalData, closeAccount, hasRetainedRecords } from './privacy.js';
import { safetyAdmin, fraudCard } from './safety-web.js';
import { noteEvent } from './fraud.js';
import { connected as offsiteConnected } from './offsite.js';
import { platformAdmin } from './platform-web.js';
import { documentAdmin, customerDocumentsCard } from './documents-web.js';
import { WAITING } from './compliance.js';
import { proofAdmin } from './proof-web.js';
import { languagesAdmin } from './i18n/admin.js';
import { history, sendReply, addMessage, answer, ref, mayDelete, deleteTickets } from './tickets.js';
import { ofTicket, ofCustomer, addNote, dropNote, notesCard } from './people.js';
import { parseCsv } from './csv.js';
import { checkRates } from './rates.js';
import { COINS, status, newsProblems, refreshPrices, refreshCharts, refreshNews, refreshFx } from './market.js';
import { thread, badPw, PW } from './account.js';
import { isEmail } from './public.js';

export const admin = Router();
const bare = (_req, title, body, msg) => gate(title, body, msg);
// Heading, then: address, name, permission, icon.
const MENU = [['', [['/admin', 'Overview', null, 'home']]],
  ['Support', [['/admin/chat', 'Live chat', 'tickets', 'chat'], ['/admin/tickets', 'Tickets', 'tickets', 'ticket'], ['/admin/complaints', 'Complaints', 'tickets', 'scale'], ['/admin/replies', 'Saved replies', 'tickets', 'reply'], ['/admin/hours', 'Support hours', 'settings', 'bell'], ['/admin/apps', 'Messaging apps', 'settings', 'send'], ['/admin/customers', 'Customers', 'customers', 'people'], ['/admin/documents', 'Documents', 'documents', 'page']]],
  ['Compliance and finance', [['/admin/money', 'Deposits and withdrawals', 'money', 'wallet'], ['/admin/investments', 'Investments', 'money', 'chart'], ['/admin/loans', 'Loans', 'loans', 'loan'], ['/admin/fraud', 'Fraud monitoring', 'fraud', 'shield'], ['/admin/platform-status', 'Platform availability', 'super', 'list'], ['/admin/verification', 'Identity checks', 'kyc_review', 'shield'], ['/admin/compliance', 'Sanctions and payments', 'kyc_review', 'scale'], ['/admin/proof', 'Compliance and proof pages', 'proof', 'check']]],
  ['Sales', [['/admin/today', 'Today', 'sales', 'check'], ['/admin/reports', 'Sales reports', 'reports', 'chart'], ['/admin/inbox', 'Inbox', 'sales', 'chat'], ['/admin/crm', 'Customer records', 'sales', 'people'], ['/admin/leads', 'Lead sources', 'sales_manage', 'spark'], ['/admin/supplier-terms', 'Supplier terms', 'rules', 'page'], ['/admin/sales', 'Enquiries', 'sales', 'target'], ['/admin/outreach', 'Outreach control', 'sales', 'bell'], ['/admin/approvals', 'Legal approvals', 'rules', 'scale'], ['/admin/wording', 'Sales wording', 'rules', 'page'], ['/admin/outreach/log', 'Outreach log', 'rules', 'list'], ['/admin/calls', 'Booked calls', 'sales', 'calendar'], ['/admin/phone', 'Calls and texts', 'sales', 'chat'], ['/admin/meetings', 'Meeting setup', 'sales', 'calendar'], ['/admin/quality', 'Call quality', 'sales_manage', 'star'], ['/admin/phone/settings', 'Phone settings', 'settings', 'gear'], ['/admin/webinars', 'Webinars', 'sales', 'video'], ['/admin/reviews', 'Reviews', 'sales', 'star'], ['/admin/channels', 'Channels', 'sales', 'chart']]],
  ['Products', [['/admin/plans', 'Plans and loans', 'plans', 'plans'], ['/admin/rates', 'Competitors', 'plans', 'scale']]],
  ['Website', [['/admin/pages', 'Pages', 'content', 'page'], ['/admin/articles', 'Articles', 'content', 'book'], ['/admin/answers', 'Questions', 'content', 'chat'], ['/admin/countries', 'Countries', 'content', 'scale'], ['/admin/authors', 'Authors and reviewers', 'content', 'people'], ['/admin/market', 'Prices and news', 'content', 'chart'], ['/admin/languages', 'Languages', 'content', 'chat']]],
  ['Marketing', [['/admin/content', 'Content calendar', 'content', 'calendar'], ['/admin/adverts', 'Adverts', 'ads', 'target'], ['/admin/search', 'Search and AI', 'content', 'chart'], ['/admin/newsletters', 'Newsletters', 'contacts', 'news'], ['/admin/series', 'Email series', 'contacts', 'steps'], ['/admin/contacts', 'Contacts', 'contacts', 'contacts'], ['/admin/email', 'Email', 'email', 'mail']]],
  ['System', [['/admin/go-live', 'Go live', 'super', 'check'], ['/admin/licences', 'Licences', 'rules', 'shield'], ['/admin/bans', 'Banned countries', 'super', 'lock'], ['/admin/ai', 'AI', 'ai', 'spark'], ['/admin/settings', 'Settings', 'settings', 'gear'], ['/admin/team', 'Team', 'super', 'shield'], ['/admin/health', 'System health', 'settings', 'pulse'], ['/admin/status', 'Status page', 'settings', 'news'], ['/admin/backups', 'Backups', 'super', 'lock'], ['/admin/activity', 'Activity', 'audit', 'list'], ['/admin/me', 'My account', null, 'me']]]];
const COUNT = { ...TODAY_COUNT, ...CONTENT_COUNT, ...SALES_COUNT, ...CRM_COUNT, ...INBOX_COUNT, '/admin/verification': "SELECT count(*) n FROM kyc_cases WHERE status='submitted'", '/admin/compliance': WAITING, '/admin/loans': "SELECT count(*) n FROM money_loans WHERE status IN ('submitted','pledged')", '/admin/fraud': "SELECT count(*) n FROM fraud_alerts WHERE status='open'", '/admin/complaints': "SELECT count(*) n FROM tickets t LEFT JOIN complaints c ON c.ticket_id=t.id WHERE t.category='complaint' AND c.answered IS NULL", '/admin/money': "SELECT (SELECT count(*) FROM money_payouts WHERE status IN ('held','approved'))+(SELECT count(*) FROM money_deposits WHERE credit='review' OR alert IS NOT NULL OR (status='unverified' AND credit='none'))+(SELECT count(*) FROM company_approvers WHERE status='accepted') n", '/admin/chat': `SELECT count(*) n FROM tickets WHERE channel IN ${LIVE} AND status<>'closed' AND wants=1`, '/admin/tickets': `SELECT count(*) n FROM tickets WHERE status='open' AND channel NOT IN ${LIVE}` };
const show = (req, title, body, msg, actions) => panel(req, {
  title, body, kind: 'admin', logout: '/admin/logout', msg: msg || (req.query.ok ? note('good', 'Saved.') : req.query.gone ? note('good', 'Deleted.') : ''), exact: ['/admin'],
  groups: MENU.map(([t, l]) => [t, l.filter(([, , p]) => p === 'reports' ? ['sales', 'sales_manage', 'content', 'ads', 'rules'].some((x) => req.admin.can(x)) : p === 'kyc_review' ? req.admin.perms.includes(p) : !p || req.admin.can(p)).map(([u, n, , i]) => [u, n, i, COUNT[u] ? one(COUNT[u]).n : 0])]),
  user: { name: req.admin.name, note: req.admin.role === 'super' ? 'Super admin' : 'Admin' }, actions: actions ?? h`<a class="btn plain" href="/">View the site</a>`,
});
const stopped = (list) => list.length > 0 && h`<div class="note bad" role="alert"><p>Not saved. The site cannot say this:</p><ul>${list.map((x) => h`<li>${x}</li>`)}</ul></div>`;
const table = (heads, rows, empty) => (rows.length ? h`<div class="scroll"><table><thead><tr>${heads.map((x) => h`<th>${x}</th>`)}</tr></thead><tbody>${rows.map((r) => h`<tr>${r.map((c) => h`<td>${c}</td>`)}</tr>`)}</tbody></table></div>` : h`<p class="empty">${empty}</p>`);

// ---- Signing in. Two-step login is required for every admin.
const login = h`<form method="post" class="form">${field('Email', 'email', { type: 'email', attrs: 'autocomplete="username"' })}${field('Password', 'password', { type: 'password', attrs: 'autocomplete="current-password"' })}<button class="btn">Log in</button></form>`;
const codeForm = h`<form method="post" action="/admin/code" class="form">${field('Six-digit code', 'code', { attrs: 'inputmode="numeric" autocomplete="one-time-code" autofocus' })}<button class="btn">Continue</button></form>`;
const enrol = async (req, u, msg) => { const s = newTotpSecret(); return bare(req, 'Set up two-step login', h`<p>Every admin needs this. Scan the code with an authenticator app, then enter the number it shows.</p><img class="qr" alt="QR code for your authenticator app" src="${await QRCode.toDataURL(`otpauth://totp/Whitmore%20Admin:${encodeURIComponent(u.email)}?secret=${s}&issuer=Whitmore%20Admin`)}"><p>Or type this key: <code>${s}</code></p><form method="post" action="/admin/enrol" class="form"><input type="hidden" name="secret" value="${seal(s)}">${field('Code', 'code', { attrs: 'inputmode="numeric" autocomplete="one-time-code"' })}<button class="btn">Finish</button></form>`, msg); };
const home = (req, res) => { const to = readCookie(req, 'to') === 'chat' ? '/admin/chat' : '/admin'; clearCookie(res, 'to'); res.redirect(to); };
admin.get('/login', (req, res) => (req.admin ? res.redirect('/admin') : res.send(bare(req, 'Admin log in', login))));
admin.post('/login', limit('alogin', 15, 15), limit('alogin-mail', 8, 15, (r) => String(r.body.email).toLowerCase()), async (req, res) => {
  const u = one('SELECT * FROM admins WHERE email=? AND disabled=0', String(req.body.email || '').toLowerCase().trim());
  if (!(await checkPassword(req.body.password || '', u?.password))) return res.status(401).send(bare(req, 'Admin log in', login, note('bad', 'That email and password do not match.')));
  // Two-step can be turned off from the server while setting up. The admin area is then protected by the password alone.
  if (setting('admin_2fa') === '0') { startSession(res, 'admin', u.id, 'full'); audit(u, 'Logged in'); return home(req, res); }
  startSession(res, 'admin', u.id, u.totp ? 'code' : 'enrol');
  res.send(u.totp ? bare(req, 'Two-step login', codeForm) : await enrol(req, u));
});
admin.post('/code', limit('acode', 10, 15), (req, res) => {
  const u = req.adminPending;
  if (!u?.totp || req.adminStage !== 'code') return res.redirect('/admin/login');
  const step = checkTotp(unseal(u.totp), req.body.code, u.totp_step);
  if (!step) return res.status(401).send(bare(req, 'Two-step login', codeForm, note('bad', 'That code is not right or has been used. Try the next one.')));
  run('UPDATE admins SET totp_step=? WHERE id=?', step, u.id);
  endSession(req, res, 'admin'); startSession(res, 'admin', u.id, 'full'); audit(u, 'Logged in');
  home(req, res);
});
admin.post('/enrol', limit('aenrol', 15, 15), async (req, res) => {
  const u = req.adminPending;
  if (!u || u.totp || req.adminStage !== 'enrol') return res.redirect('/admin/login');
  let s = ''; try { s = unseal(req.body.secret); } catch { /* altered */ }
  const step = s && checkTotp(s, req.body.code);
  if (!step) return res.status(400).send(await enrol(req, u, note('bad', 'That code did not match. Scan the new QR code and try again.')));
  run('UPDATE admins SET totp=?,totp_step=? WHERE id=?', seal(s), step, u.id);
  endSession(req, res, 'admin'); startSession(res, 'admin', u.id, 'full'); audit(u, 'Turned on two-step login');
  home(req, res);
});
const setup = h`<form method="post" class="form">${field('Password', 'password', { type: 'password', hint: 'At least 12 characters', attrs: PW })}<button class="btn">Continue</button></form>`;
admin.get('/setup', (req, res) => (peekToken('invite', req.query.t) ? res.send(bare(req, 'Welcome to the team', setup)) : res.status(400).send(bare(req, 'Link expired', h`<p>Ask a super admin for a new link.</p>`))));
admin.post('/setup', limit('asetup', 10, 60), async (req, res) => {
  const err = badPw(req.body.password);
  if (err) return res.status(400).send(bare(req, 'Welcome to the team', setup, note('bad', err)));
  if (!peekToken('invite', req.query.t)) return res.redirect('/admin/login');
  const t = completeSetup(req.query.t, await hashPassword(req.body.password));
  if (!t) return res.redirect('/admin/login');
  // The setup link was checked again after hashing.
  startSession(res, 'admin', t.user_id, 'enrol');
  res.send(await enrol(req, one('SELECT * FROM admins WHERE id=?', t.user_id)));
});
// The chat app opens at its own address, so a login there leads back to it.
admin.use((req, res, next) => { if (!req.admin && req.path === '/chat') setCookie(res, 'to', 'chat', 15 * 60e3); next(); }, needAdmin);
staffChat(admin);
messaging(admin, (...a) => show(...a));
adminMore(admin, { show, table, stopped });
documentAdmin(admin, { show, table, stopped });
safetyAdmin(admin, { show, table });
rulesAdmin(admin, { show, table, stopped });
crmAdmin(admin, { show, table });
campaignsAdmin(admin, { show, table });
phoneAdmin(admin, { show, table });
inboxAdmin(admin, { show, table });
contentAdmin(admin, { show, table, stopped });
leadsAdmin(admin, { show, table });
automationAdmin(admin, { show, table });
adminSales(admin, { show, table, stopped });
searchAdmin(admin, { show, table, stopped });
languagesAdmin(admin, { show, table });
platformAdmin(admin, show);
proofAdmin(admin, show);
admin.post('/logout', (req, res) => { endSession(req, res, 'admin'); res.redirect('/admin/login'); });

// ---- Overview
const daily = (table, where = '1=1') => { const got = new Map(all(`SELECT substr(created,1,10) d,count(*) n FROM ${table} WHERE created>? AND ${where} GROUP BY d`, new Date(Date.now() - 30 * 864e5).toISOString()).map((x) => [x.d, x.n])); return Array.from({ length: 30 }, (_, i) => { const d = new Date(Date.now() - (29 - i) * 864e5).toISOString().slice(0, 10); return { day: date(d).replace(/ \d{4}$/, ''), n: got.get(d) || 0 }; }); };
const liveChats = () => { const l = all(`SELECT * FROM tickets WHERE channel IN ${LIVE} AND status<>'closed' ORDER BY wants DESC,updated DESC LIMIT 100`), wants = l.filter((t) => t.wants).length; return h`<div class="big"><div><b>${l.filter((t) => is('visitor', t.id)).length}</b><small>online now</small></div><div><b>${l.filter((t) => t.handler === 'ai' && !t.wants).length}</b><small>${aiReady() ? 'with AI' : 'starting'}</small></div><div><b>${wants}</b><small>need a person</small></div></div>${l.length > 0 && h`<ul class="live">${l.slice(0, 5).map((t) => h`<li class="${t.wants ? 'wants' : ''}"><a href="/admin/chat#${t.id}"><span><b>${t.name}</b><small>${ref(t.id)}, ${t.subject}</small></span><em>${t.wants ? 'Needs a person' : t.handler === 'person' ? 'With your team' : aiReady() ? 'With the AI' : 'Starting'}</em></a></li>`)}</ul>`}`; };
admin.get('/', (req, res) => {
  if (req.query.live) return res.send(req.admin.can('tickets') ? liveChats().toString() : '');
  const n = (s) => one(s).n, month = new Date(Date.now() - 30 * 864e5).toISOString(), can = req.admin.can;
  const todo = [[!canSend(), 'Email server is not set up, so emails wait in the outbox.', '/admin/settings', 'settings'], [!['anthropic', 'openai', 'deepseek'].some((p) => setting(`${p}_on`) === '1'), 'No AI provider is switched on, so the live chat cannot answer by itself.', '/admin/ai', 'ai'], [!setting('legal_name'), 'The registered legal name is missing from the legal pages.', '/admin/settings', 'settings'], [!setting('postal_address'), 'Newsletters need a postal address in the email. It is never shown on the website.', '/admin/settings', 'settings'], [!offsiteConnected(), 'Backups are only on this server. Add a copy somewhere else.', '/admin/backups', 'super'], [!setting('support_hours'), 'Customers cannot see your support hours yet.', '/admin/hours', 'settings'], [n("SELECT count(*) n FROM outbox WHERE status='failed'") > 0, 'Some emails could not be sent.', '/admin/email', 'email']].filter(([on, , , p]) => on && can(p));
  for (const [k, t] of [['mail', 'Email could not be sent'], ['inbox', 'The inbox could not be read'], ['ai', 'The AI did not answer'], ['push', 'A phone alert could not be sent'], ['telegram', 'Telegram has a problem'], ['phone', 'The phone supplier has a problem'], ['calendar', 'A calendar could not be read'], ['whatsapp', 'WhatsApp has a problem'], ['turnstile', 'The robot check had a problem'], ['payments', 'The payment provider did not answer'], ['investments', 'An investment could not be brought up to date'], ['loans', 'A loan could not be checked'], ['offsite_copy', 'The off-site backup failed'], ['offsite_test', 'The backup restore test failed']]) if (can('settings') && one('SELECT error FROM health WHERE key=?', k)?.error) todo.push([true, `${t} at the last try.`, ['telegram', 'whatsapp'].includes(k) ? '/admin/apps' : '/admin/health']);
  const waiting = all(`SELECT * FROM tickets WHERE status='open' AND (channel NOT IN ${LIVE} OR wants=1) ORDER BY updated LIMIT 8`);
  const tile = (i, v, t, u, p, warm) => (can(p) || !p) && h`<a class="tile ${warm ? 'warm' : ''}" href="${u}"><span>${icon(i)}</span><div><b>${v}</b><small>${t}</small></div></a>`;
  res.send(show(req, `Hello, ${req.admin.name.split(' ')[0]}`, h`<div class="tiles">${tile('ticket', n(`SELECT count(*) n FROM tickets WHERE status='open' AND (channel NOT IN ${LIVE} OR wants=1)`), 'waiting for a reply', '/admin/tickets', 'tickets', true)}${tile('spark', n("SELECT count(DISTINCT ticket_id) n FROM messages WHERE author='draft'"), 'AI drafts to review', '/admin/tickets', 'tickets')}${tile('people', n('SELECT count(*) n FROM customers'), 'customers', '/admin/customers', 'customers')}${tile('news', n('SELECT count(*) n FROM contacts WHERE confirmed IS NOT NULL AND unsubscribed=0'), 'newsletter readers', '/admin/newsletters', 'contacts')}</div>
<div class="grid2"><div>${card('Last 30 days', h`<div class="trio">${bars(daily('customers'), 'New customers')}${bars(daily('tickets'), 'New tickets and chats')}</div>`, { more: h`<small>${one('SELECT count(*) n FROM outbox WHERE sent>?', month).n} emails sent</small>` })}
${can('tickets') && card('Waiting longest', table(['Ticket', 'From', 'Last message'], waiting.map((t) => [h`<a href="${t.channel in CHANNELS ? `/admin/chat#${t.id}` : `/admin/tickets/${t.id}`}">${t.subject}</a>`, t.name, when(t.updated)]), 'Nothing is waiting. New questions will appear here.'), { more: h`<a href="/admin/tickets">All tickets</a>` })}</div>
<div>${can('tickets') && card('Live chat', h`<div id="live-chats">${liveChats()}</div>`, { cls: 'dark', more: h`<a href="/admin/chat">Open the chat app</a>` })}
${todo.length > 0 && card('To finish setting up', h`<ul class="todo">${todo.map(([, t, u]) => h`<li><a href="${u}">${t}</a></li>`)}</ul>`)}
${can('sales') && salesToday(req.admin)}</div></div>`));
});

// ---- Tickets
const CAT = { support: 'Support', sales: 'Sales', security: 'Security', complaint: 'Complaint' };
const ST = { open: 'Waiting for us', waiting: 'Answered', closed: 'Closed' };
admin.get('/tickets', need('tickets'), (req, res) => {
  const s = ST[req.query.status] ? req.query.status : 'open';
  const q = String(req.query.q || '').trim(), can = req.admin.can('remove');
  const list = q ? all("SELECT * FROM tickets WHERE plain(subject) LIKE ? OR plain(email) LIKE ? OR plain(name) LIKE ? OR ('WDC-'||id)=? ORDER BY updated DESC LIMIT 200", `%${q}%`, `%${q}%`, `%${q}%`, q.toUpperCase()) : all('SELECT * FROM tickets WHERE status=? ORDER BY updated DESC LIMIT 200', s);
  const drafts = new Set(all("SELECT ticket_id FROM messages WHERE author='draft'").map((x) => x.ticket_id));
  res.send(show(req, 'Tickets', h`<div class="bar"><nav class="seg" aria-label="Status">${Object.entries(ST).map(([k, t]) => h`<a href="?status=${k}" ${raw(!q && s === k ? 'aria-current="page"' : '')}>${t}</a>`)}</nav><form class="find"><input name="q" aria-label="Search tickets" placeholder="Name, email, subject or reference" value="${q}"><button class="btn small">Search</button></form></div>
${table([...(can ? [raw('<input type="checkbox" id="pick-all" aria-label="Tick all tickets">')] : []), 'Reference', 'Subject', 'From', 'Type', 'Came by', 'Updated'], list.map((t) => [...(can ? [h`<input type="checkbox" name="ids" value="${t.id}" form="pick" aria-label="Tick ${ref(t.id)}">`] : []), ref(t.id), h`<a href="/admin/tickets/${t.id}">${t.subject}</a>${drafts.has(t.id) && h` <span class="tag">AI draft</span>`}`, h`${t.name}<br><small>${t.email}</small>`, CAT[t.category], channelName(t.channel), when(t.updated)]), q ? 'No tickets match that search.' : 'No tickets here.')}${can && list.length > 0 && h`<form method="post" action="/admin/tickets/delete" id="pick" class="row"><button class="btn small danger">Delete ticked tickets</button></form>`}`, '', h`<a class="btn plain" href="/admin/write">Write to someone</a><a class="btn" href="/admin/chat">${icon('chat')}Live chat</a>`));
});
const ticketPage = (req, t, msg, text) => {
  const list = history(t.id, true);
  const draft = list.find((m) => m.author === 'draft'), saved = all('SELECT * FROM replies ORDER BY title'), pick = saved.find((r) => r.id === Number(req.query.reply));
  if (pick && text === undefined) text = pick.body.replaceAll('{{name}}', t.name.split(' ')[0]);
  const c = t.customer_id && one('SELECT * FROM customers WHERE id=?', t.customer_id);
  return show(req, t.subject, h`<p>${ref(t.id)}, from ${t.name}${t.email && ` (${t.email})`}, by ${channelName(t.channel)}. ${c && h`<a href="/admin/customers/${c.id}">Open customer</a>`} ${t.channel in CHANNELS && t.status !== 'closed' && h`<a href="/admin/chat#${t.id}">Open in live chat</a>`} ${t.category === 'complaint' && h`<a href="/admin/complaints/${t.id}">Complaint record and deadlines</a>`}</p>
<form method="post" action="/admin/tickets/${t.id}/set" class="bar">${select('Type', 'category', Object.entries(CAT), t.category)}${select('Status', 'status', Object.entries(ST), t.status)}${select('Handled by', 'assigned', [['', 'Nobody yet'], ...all('SELECT id,name FROM admins WHERE disabled=0').map((a) => [a.id, a.name])], t.assigned ?? '')}<button class="btn small">Update</button></form>
${req.admin.can('sales') && isEmail(t.email) && t.category !== 'complaint' && h`<form method="post" action="/admin/sales/from-ticket/${t.id}" class="row"><button class="btn small plain">${one('SELECT 1 FROM sales_leads WHERE email=?', t.email.toLowerCase()) ? 'Open in enquiries' : 'Add to enquiries'}</button></form>`}
${card(`Notes about ${t.name}`, notesCard(ofTicket(t), `/admin/tickets/${t.id}/notes`, req.admin))}
<div id="thread">${thread(list.filter((m) => m.author !== 'draft'))}</div>
${saved.length > 0 && h`<form class="bar" id="use-reply"><label>Saved reply<select name="reply">${saved.map((r) => h`<option value="${r.id}" data-body="${r.body.replaceAll('{{name}}', t.name.split(' ')[0])}">${r.title}</option>`)}</select></label><button class="btn small plain">Use it</button></form>`}<form method="post" class="form reply" data-ticket="${t.id}">${draft && text === undefined && h`<p class="note">AI wrote this draft. Check and edit it before sending.</p>`}${area('Reply', 'message', text ?? draft?.body ?? '', { rows: 9, rich: outside(t.channel) ? t.channel : '' })}<div class="row"><button class="btn" name="do" value="send">Send reply</button><button class="btn plain" name="do" value="note">Save as internal note</button><button class="btn plain" name="do" value="draft" formnovalidate>Ask AI for a draft</button></div></form>${mayDelete(t, req.admin) && h`<form method="post" action="/admin/tickets/delete" class="row"><input type="hidden" name="ids" value="${t.id}"><button class="btn danger">Delete this ticket</button></form>`}<script src="${asset('editor.js')}" type="module"></script>`, msg);
};
const getTicket = (req, res, next) => { req.ticket = one('SELECT * FROM tickets WHERE id=?', Number(req.params.id) || 0); return req.ticket ? next() : res.status(404).send(show(req, 'Ticket not found', '')); };
// Deleting takes two steps: the first shows what would go.
admin.post('/tickets/delete', need('tickets'), need('remove'), (req, res) => {
  const picked = [req.body.ids || []].flat().slice(0, 200).map((x) => one('SELECT * FROM tickets WHERE id=?', Number(x) || 0)).filter(Boolean), list = picked.filter((t) => mayDelete(t, req.admin)), kept = picked.length - list.length;
  const apps = [...new Set(list.map((t) => t.channel).filter(outside))].map(channelName).join(' and '), many = list.length > 1;
  if (!list.length) return res.status(400).send(show(req, 'Nothing to delete', h`<p>${kept ? 'Only a super admin can delete a complaint.' : 'Tick at least one ticket first.'} <a href="/admin/tickets">Back to tickets</a></p>`));
  if (req.body.sure === '1') { deleteTickets(list, req.admin); return res.redirect('/admin/tickets?gone=1'); }
  return res.send(show(req, many ? `Delete ${list.length} tickets?` : `Delete ${ref(list[0].id)}?`, card('', h`<ul class="list">${list.map((t) => h`<li><b>${ref(t.id)}, ${t.name}</b><span>${t.subject}${t.category === 'complaint' && ' (complaint)'}</span></li>`)}</ul><p>This removes ${many ? 'them' : 'it'} for good, with all messages and any emails about ${many ? 'them' : 'it'}, including emails still waiting to be sent. The customer will not see ${many ? 'them' : 'it'} on the website any more.${apps && ` Messages already in their ${apps} app stay there.`} It cannot be undone.</p>${list.some((t) => t.category === 'complaint') && note('bad', 'This includes a complaint. You may have to show later how it was handled.')}${kept > 0 && h`<p>${kept} complaint${kept > 1 ? 's' : ''} will be kept. Only a super admin can delete those.</p>`}
<form method="post" class="row">${list.map((t) => h`<input type="hidden" name="ids" value="${t.id}">`)}<button class="btn danger" name="sure" value="1">Delete for good</button><a class="btn plain" href="${many ? '/admin/tickets' : `/admin/tickets/${list[0].id}`}">Keep ${many ? 'them' : 'it'}</a></form>`)));
});
const saveNote = (req, p) => (req.body.drop ? dropNote(p, req.body.drop, req.admin) : addNote(p, req.body.note, req.admin));
admin.post('/tickets/:id/notes', need('tickets'), getTicket, (req, res) => { saveNote(req, ofTicket(req.ticket)); res.redirect(`/admin/tickets/${req.ticket.id}?ok=1`); });
/** Asks the AI for a draft and gives back [text, or why there is none]. Drafting by hand never sends, whatever mode is set. */
async function draftNow(t) {
  const r = await answer(t.id, true);
  if (r === 'draft') return [one("SELECT body FROM messages WHERE ticket_id=? AND author='draft' ORDER BY id DESC", t.id)?.body || '', 'The draft is gone. Please ask again.'];
  return ['', { off: 'The AI provider for this kind of ticket is switched off. Turn it on under AI.', error: 'AI could not write a draft. The reason is in the notes.', refused: aiBarred(t), stale: 'The conversation changed while AI was writing. Please ask again.' }[r]];
}
admin.post('/tickets/:id/draft', need('tickets'), limit('draft', 60, 10), getTicket, async (req, res) => { const [text, error] = await draftNow(req.ticket); return text ? res.json({ text }) : res.status(400).json({ error }); });
admin.get('/tickets/:id', need('tickets'), getTicket, (req, res) => res.send(ticketPage(req, req.ticket)));
admin.post('/tickets/:id', need('tickets'), getTicket, async (req, res) => {
  const t = req.ticket, text = String(req.body.message || '').trim();
  // The ticket page sends replies and notes without reloading; it marks the request and takes back JSON.
  const ajax = req.get('x-ajax') === '1';
  const fail = (m, keep) => ajax ? res.status(400).json({ error: typeof m === 'string' ? m : 'That message was not allowed. Check the wording.' }) : res.status(400).send(ticketPage(req, t, typeof m === 'string' ? note('bad', m) : m, keep));
  if (req.body.do === 'draft') {
    const [body, why] = await draftNow(t);
    if (!one('SELECT 1 FROM tickets WHERE id=?', t.id)) return res.redirect('/admin/tickets');
    return res.send(ticketPage(req, t, body ? '' : note('bad', why)));
  }
  if (!text) return fail('Write a message first.');
  if (req.body.do === 'note') addMessage(t.id, 'note', text, req.admin.id);
  else {
    if (t.channel === 'chat' && t.status === 'closed' && !t.email) return fail('This visitor left no email address and the chat is closed, so a reply cannot reach them.', text);
    if (blocked(t)) return fail(blocked(t), text);
    const bad = checkClaims(text);
    if (bad.length) return fail(stopped(bad), text);
    sendReply(t, 'agent', text, req.admin.id, `${req.admin.name}\nWhitmore Digital Capital`);
    audit(req.admin, 'Replied to ticket', ref(t.id));
  }
  if (ajax) return res.json({ ok: req.body.do === 'note' ? 'Saved as an internal note.' : 'Reply sent.', thread: thread(history(t.id, true).filter((m) => m.author !== 'draft')).toString() });
  res.redirect(`/admin/tickets/${t.id}?ok=1`);
});
// Sends a test email straight through SMTP (not the mailbox), and shows the result on the page without a reload.
admin.post('/settings/test-mail', need('settings'), limit('smtptest', 10, 10), async (req, res) => {
  const to = String(req.body.to || '').trim();
  if (!isEmail(to)) return res.status(400).json({ error: 'Enter an email address to send the test to.' });
  try { await sendSmtpTest(to); audit(req.admin, 'Sent a test email through SMTP', to); res.json({ ok: `Test sent to ${to}. Check that inbox; if nothing arrives, the SMTP details are wrong.` }); }
  catch (e) { res.status(400).json({ error: `Could not send. ${String(e.message).slice(0, 200)}` }); }
});
admin.post('/tickets/:id/set', need('tickets'), getTicket, (req, res) => {
  const b = req.body, a = Number(b.assigned) || null;
  if (CAT[b.category] && ST[b.status] && (!a || one('SELECT 1 FROM admins WHERE id=?', a))) { run('UPDATE tickets SET category=?,status=?,assigned=? WHERE id=?', b.category, b.status, a, req.ticket.id); audit(req.admin, 'Updated ticket', `${ref(req.ticket.id)}: ${CAT[b.category]}, ${ST[b.status]}`); }
  res.redirect(`/admin/tickets/${req.ticket.id}?ok=1`);
});

// ---- Customers
admin.get('/customers', need('customers'), (req, res) => {
  const q = `%${String(req.query.q || '').trim()}%`;
  const list = all('SELECT * FROM customers WHERE name LIKE ? OR email LIKE ? OR company LIKE ? ORDER BY id DESC LIMIT 200', q, q, q);
  res.send(show(req, 'Customers', h`<form class="find"><input name="q" aria-label="Search customers" placeholder="Name, email or company" value="${req.query.q || ''}"><button class="btn small">Search</button></form>${table(['Name', 'Email', 'Country', 'Currency', 'Joined', 'State'], list.map((c) => [h`<a href="/admin/customers/${c.id}">${c.company || c.name}</a>`, c.email, countryName(c.country), c.currency, when(c.created), c.disabled ? 'Blocked' : c.verified ? 'Email confirmed' : 'Email not confirmed']), 'No customers found.')}`));
});
admin.get('/customers/:id', need('customers'), (req, res) => {
  const c = one('SELECT * FROM customers WHERE id=?', Number(req.params.id) || 0);
  if (!c) return res.status(404).send(show(req, 'Customer not found', ''));
  const t = all('SELECT * FROM tickets WHERE customer_id=? ORDER BY id DESC', c.id);
  res.send(show(req, c.company || c.name, h`<dl class="facts"><div><dt>Contact</dt><dd>${c.name}, ${c.email}</dd></div><div><dt>Account</dt><dd>${c.kind === 'company' ? 'Company' : 'Individual'}</dd></div><div><dt>Country</dt><dd>${countryName(c.country)}</dd></div><div><dt>Home currency</dt><dd>${c.currency}</dd></div><div><dt>Email</dt><dd>${c.verified ? 'Confirmed' : 'Not confirmed'}</dd></div><div><dt>Two-step login</dt><dd>${c.totp ? 'On' : 'Off'}</dd></div><div><dt>Accepted terms</dt><dd>${c.accepted || when(c.created)}</dd></div></dl>
<form method="post" class="row"><button class="btn ${c.disabled ? '' : 'danger'}" name="do" value="${c.disabled ? 'enable' : 'disable'}">${c.disabled ? 'Allow log in again' : 'Block this account'}</button>${c.totp && h`<button class="btn plain" name="do" value="no2fa">Remove two-step login</button>`}</form><p class="row">${req.admin.can('tickets') && h`<a href="/admin/write?to=${c.id}">Write to them</a>`}<a href="/admin/customers/${c.id}/data">Download their information</a></p>${req.admin.can('fraud') && fraudCard(c.id)}${card(`Notes about ${c.name}`, notesCard(ofCustomer(c), `/admin/customers/${c.id}/notes`, req.admin))}${customerDocumentsCard(c, req.admin)}<h2>Tickets</h2>${table(['Reference', 'Subject', 'Status'], t.map((x) => [ref(x.id), req.admin.can('tickets') ? h`<a href="/admin/tickets/${x.id}">${x.subject}</a>` : x.subject, ST[x.status]]), 'No tickets yet.')}<h2>Close this account</h2><p>Deletes the account and its messages for good. Complaints and signed documents are kept. Do this only when the customer asked and you have checked that it is them.</p><form method="post" class="form">${field('Type their email address to confirm', 'confirm', { type: 'email', attrs: 'autocomplete="off"' })}<button class="btn danger" name="do" value="close">Close and delete</button></form>`));
});
admin.get('/customers/:id/data', need('customers'), (req, res) => {
  const id = Number(req.params.id) || 0;
  if (!one('SELECT 1 FROM customers WHERE id=?', id)) return res.redirect('/admin/customers');
  audit(req.admin, 'Downloaded customer information', `Customer ${id}`);
  download(res, `whitmore-customer-${id}.json`, 'application/json; charset=utf-8', JSON.stringify(personalData(id), null, 2));
});
admin.post('/customers/:id/notes', need('customers'), (req, res) => { const c = one('SELECT * FROM customers WHERE id=?', Number(req.params.id) || 0); if (!c) return res.redirect('/admin/customers'); saveNote(req, ofCustomer(c)); return res.redirect(`/admin/customers/${c.id}?ok=1`); });
admin.post('/customers/:id', need('customers'), (req, res) => {
  const id = Number(req.params.id) || 0, act = req.body.do;
  const c = one('SELECT * FROM customers WHERE id=?', id);
  if (!c) return res.redirect('/admin/customers');
  if (act === 'disable' || act === 'enable') { run('UPDATE customers SET disabled=? WHERE id=?', act === 'disable' ? 1 : 0, id); endAll('customer', id); audit(req.admin, act === 'disable' ? 'Blocked customer' : 'Unblocked customer', c.email); }
  if (act === 'close') {
    if (String(req.body.confirm || '').toLowerCase().trim() !== c.email) return res.status(400).send(show(req, 'Not closed', h`<p>The address you typed is not this customer's. <a href="/admin/customers/${id}">Go back</a></p>`));
    if (hasRetainedRecords(id)) return res.status(409).send(show(req, 'Not closed', h`<p>This customer has verification or test-finance records and needs a formal retention review.</p>`));
    closeAccount(id); audit(req.admin, 'Closed customer account', `Customer ${id}`); return res.redirect('/admin/customers?ok=1');
  }
  if (act === 'no2fa') { run('UPDATE customers SET totp=NULL WHERE id=?', id); noteEvent('twofa_removed', id); endAll('customer', id); audit(req.admin, 'Removed two-step login for customer', c.email); }
  res.redirect(`/admin/customers/${id}?ok=1`);
});

// ---- Plans and loans
const num = (label, name, v, min = 0) => field(label, name, { type: 'number', value: v, attrs: `min="${min}" step="any"` });
const rateLog = (id) => { const l = all('SELECT * FROM rates WHERE plan_id=? ORDER BY id DESC', id); return l.length > 0 && h`<h3>Rate history</h3><ul class="list">${l.map((r) => h`<li><b>${r.rate ? `${r.rate}% a year` : 'No rate'}</b><span>${r.who}, ${when(r.created)}</span></li>`)}</ul>`; };
const planForm = (p, kind) => h`<details class="edit" ${raw(p.id ? '' : 'data-new')}><summary>${p.id ? h`<b>${p.name}</b> ${!p.visible && h`<span class="tag">Hidden</span>`}` : `Add ${{ loan: 'a loan', fixed: 'a fixed term' }[kind] || 'an investment plan'}`}</summary><form method="post" class="form cols"><input type="hidden" name="id" value="${p.id || ''}"><input type="hidden" name="kind" value="${kind}">${field('Name', 'name', { value: p.name, attrs: 'maxlength="60"' })}${kind === 'loan' ? h`${num('Months', 'months', p.months, 1)}${num('Smallest loan, $', 'min', p.min)}${num('Largest loan, $', 'max', p.max)}${num('Security, % of the loan', 'security', p.security, Number(setting('loan_sale')) + 1)}${field('Interest, % a year. The loan is offered only when this is filled in', 'rate', { value: p.rate, optional: true, attrs: 'inputmode="decimal" maxlength="6"' })}` : kind === 'fixed' ? h`${num('Months', 'months', p.months, 1)}${num('Minimum, $', 'minimum', p.minimum)}${num('Days of return given up for leaving early, after the shortest time (0 means all)', 'exit', p.exit)}${field('Rate, % a year. Not shown on the site until opening', 'rate', { value: p.rate, optional: true, attrs: 'inputmode="decimal" maxlength="6"' })}` : h`${field('Term', 'term', { value: p.term })}${field('Withdrawing', 'notice', { value: p.notice })}${num('Minimum, $', 'minimum', p.minimum)}`}${area('Description', 'about', p.about || '', { rows: 2 })}${num('Position in the list', 'pos', p.pos ?? 9)}${select('Shown on the site', 'visible', [[1, 'Yes'], [0, 'No']], p.visible ?? 1)}<button class="btn">Save</button></form>${kind !== 'invest' && p.id && rateLog(p.id)}</details>`;
const planMonths = (p) => p.months ?? (parseInt(p.term, 10) || 0);
const plansPage = (req, msg) => show(req, 'Plans and loans', h`<p>Investment plans have no field for a return, because returns are worked out from each plan's recorded results and costs. A fixed term has a rate set in advance. It stays private until the plan opens, applies only to people who join after it is set, and every change is kept.</p>${[['invest', 'Investment plans'], ['fixed', 'Fixed terms'], ['loan', 'Loans']].map(([k, t]) => h`<h2>${t}</h2>${plans(k, true).map((p) => planForm(p, k))}${planForm({}, k)}`)}
<h2>Fees and loan levels</h2><form method="post" action="/admin/plans/fees" class="form cols">${num('Shortest time anyone can invest, months', 'min_months', setting('min_months'), 1)}${num('Management fee, % a year', 'management_fee', setting('management_fee'))}${num('Loan arrangement fee, % of the loan', 'loan_fee', setting('loan_fee'))}${num('Warn a borrower at this security, %', 'loan_warn', setting('loan_warn'), 101)}${num('Crypto may be sold at this security, %', 'loan_sale', setting('loan_sale'), 101)}${num('Hours to act after a warning', 'loan_hours', setting('loan_hours'), 1)}<button class="btn">Save</button></form>`, msg);
admin.get('/plans', need('plans'), (req, res) => res.send(plansPage(req)));
admin.post('/plans/fees', need('plans'), (req, res) => {
  const keys = ['min_months', 'management_fee', 'loan_fee', 'loan_warn', 'loan_sale', 'loan_hours'], v = Object.fromEntries(keys.map((k) => [k, Number(req.body[k] || setting(k))]));
  const bad = [v.management_fee, v.loan_fee].some((x) => !(x >= 0 && x <= 20)) ? 'Fees must be between 0 and 20%.' : !(v.loan_sale > 100 && v.loan_warn > v.loan_sale) ? 'The warning level must be above the sale level, and both above 100%.' : plans('loan', true).some((p) => p.security <= v.loan_warn) ? 'The warning level must be below the security each loan starts with.' : !(Number.isInteger(v.min_months) && v.min_months >= 1) ? 'The shortest time must be a whole number of months.' : [...plans('invest'), ...plans('fixed')].some((p) => planMonths(p) < v.min_months) ? 'Hide or lengthen the plans that are shorter than that first.' : !(v.loan_hours >= 1) ? 'Give borrowers at least one hour.' : '';
  if (bad) return res.status(400).send(plansPage(req, note('bad', bad)));
  for (const k of keys) if (String(v[k]) !== setting(k)) { audit(req.admin, 'Changed fee or level', `${k}: ${setting(k)} to ${v[k]}`); setSetting(k, v[k]); }
  res.redirect('/admin/plans?ok=1');
});
admin.post('/plans', need('plans'), (req, res) => {
  const b = req.body, kind = ['loan', 'fixed'].includes(b.kind) ? b.kind : 'invest', loan = kind === 'loan', fixed = kind === 'fixed', n = (k) => Number(b[k]);
  const data = loan ? { months: n('months'), min: n('min'), max: n('max'), security: n('security'), about: String(b.about) } : fixed ? { months: n('months'), minimum: n('minimum'), exit: n('exit'), about: String(b.about) } : { term: String(b.term), notice: String(b.notice), minimum: n('minimum'), about: String(b.about) };
  if (!b.name?.trim() || Object.values(data).some((v) => (typeof v === 'number' ? !(v >= 0) : !v.trim()))) return res.status(400).send(plansPage(req, note('bad', 'Fill in every box, using numbers where asked.')));
  if (loan && (data.max < data.min || data.security <= Number(setting('loan_warn')) || data.months < 1)) return res.status(400).send(plansPage(req, note('bad', `The largest loan must be above the smallest, the security above the ${setting('loan_warn')}% warning level, and the length at least one month.`)));
  if (loan) {
    data.rate = String(b.rate || '').trim();
    if (!Number.isInteger(data.months) || (data.rate && !(Number(data.rate) > 0 && Number(data.rate) <= 100))) return res.status(400).send(plansPage(req, note('bad', 'Use whole months, and an interest rate above 0 and up to 100, or leave it empty.')));
  }
  if (fixed) {
    data.rate = String(b.rate || '').trim();
    if (!Number.isInteger(data.months) || data.months < 1 || !Number.isInteger(data.exit) || (data.rate && !(Number(data.rate) > 0 && Number(data.rate) <= 100))) return res.status(400).send(plansPage(req, note('bad', 'Use whole months of at least one, whole days, and a rate above 0 and up to 100, or leave the rate empty.')));
  }
  if (!loan && b.visible !== '0' && planMonths(data) < Number(setting('min_months'))) return res.status(400).send(plansPage(req, note('bad', `The shortest investment time is ${setting('min_months')} months. Write the term in months, such as "6 months", or hide this plan.`)));
  const bad = checkClaims(b.name, data.about, data.term || '', data.notice || '');
  if (bad.length) return res.status(400).send(plansPage(req, stopped(bad)));
  const old = b.id && one('SELECT * FROM plans WHERE id=? AND kind=?', Number(b.id), kind);
  if (b.id && !old) return res.status(404).send(plansPage(req, note('bad', 'That plan no longer exists.')));
  let id = old?.id;
  if (old) run('UPDATE plans SET name=?,data=?,pos=?,visible=? WHERE id=?', b.name.trim(), JSON.stringify(data), n('pos') || 0, b.visible === '0' ? 0 : 1, old.id);
  else id = Number(run('INSERT INTO plans(kind,slug,name,data,pos,visible) VALUES(?,?,?,?,?,?)', kind, `${b.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now()}`, b.name.trim(), JSON.stringify(data), n('pos') || 0, b.visible === '0' ? 0 : 1).lastInsertRowid);
  if (kind !== 'invest' && data.rate !== (old ? JSON.parse(old.data).rate || '' : '')) run('INSERT INTO rates(plan_id,rate,who,created) VALUES(?,?,?,?)', id, data.rate, req.admin.name, now());
  audit(req.admin, old ? 'Changed plan' : 'Added plan', `${b.name}: ${old ? `${old.data} to ` : ''}${JSON.stringify(data)}`);
  res.redirect('/admin/plans?ok=1');
});

// ---- Competitor rates
const ratesPage = (req, msg) => show(req, 'Competitors', h`<p>AI reads each public page you list and reports the rates it shows. It advises on your fees and loan rates only. A plan's return comes from its own results.</p>
${all('SELECT * FROM competitors ORDER BY name').map((c) => h`<section class="rival"><h2>${c.name}</h2><p><a href="${c.url}" rel="noreferrer">${c.url}</a>${c.checked && h`<br><small>Read ${when(c.checked)}</small>`}</p>${c.error && note('bad', `Last check failed. ${c.error}`)}${c.rates && h`<h3>Rates on the page</h3>${md(c.rates)}<h3>What AI suggests</h3>${md(c.advice)}`}<form method="post" class="row"><input type="hidden" name="id" value="${c.id}"><button class="btn small" name="do" value="check">Check now</button><button class="btn small plain" name="do" value="remove">Remove</button></form></section>`)}
<h2>Add a competitor</h2><form method="post" class="form">${field('Company', 'name', { attrs: 'maxlength="80"' })}${field('Page that shows its rates', 'url', { type: 'url', attrs: 'placeholder="https://" maxlength="500"' })}<button class="btn" name="do" value="add">Add</button></form>
<h2>How checks run</h2><form method="post" class="form cols">${select('AI provider', 'provider', Object.entries(PROVIDERS), setting('job_research_provider'))}${select('Check every week by itself', 'weekly', [[0, 'No'], [1, 'Yes']], setting('rates_weekly'))}<button class="btn" name="do" value="save">Save</button></form><p>AI can misread a page. Open the page yourself before you act on a rate.</p>`, msg);
admin.get('/rates', need('plans'), (req, res) => res.send(ratesPage(req)));
admin.post('/rates', need('plans'), limit('rates', 60, 60), async (req, res) => {
  const b = req.body, c = one('SELECT * FROM competitors WHERE id=?', Number(b.id) || 0);
  if (b.do === 'add') {
    if (!b.name?.trim() || !/^https:\/\/[^\s/]+\.[^\s]+$/i.test(b.url || '') || b.url.length > 500) return res.status(400).send(ratesPage(req, note('bad', 'Add a name and a web address that starts with https://')));
    run('INSERT INTO competitors(name,url) VALUES(?,?)', b.name.trim().slice(0, 80), b.url.trim()); audit(req.admin, 'Added competitor', `${b.name}: ${b.url}`);
  } else if (b.do === 'save' && PROVIDERS[b.provider]) { setSetting('job_research_provider', b.provider); setSetting('rates_weekly', b.weekly === '1' ? '1' : '0'); audit(req.admin, 'Changed competitor checks', `${PROVIDERS[b.provider]}, weekly ${b.weekly === '1' ? 'on' : 'off'}`);
  } else if (c && b.do === 'remove') { run('DELETE FROM competitors WHERE id=?', c.id); audit(req.admin, 'Removed competitor', c.name);
  } else if (c && b.do === 'check') { await checkRates(c); return res.redirect('/admin/rates'); }
  res.redirect('/admin/rates?ok=1');
});

// ---- Pages
const pagesView = (req, msg, tried = {}) => show(req, 'Pages', h`<p>Use a blank line between paragraphs, <code>## </code> for a heading, <code>- </code> for a list and <code>**bold**</code>. Words in double braces, such as <code>{{loan_warn}}</code>, show the current figure from Plans and loans. <code>{{status}}</code> says what is open now. In <code>[[before||after]]</code>, the first words show until the website is opened under Platform availability, and the second words from then on.</p>${[...new Set(Object.values(BLOCKS).map((b) => b.page))].map((p) => h`<details class="edit" ${raw(Object.keys(tried).some((k) => BLOCKS[k].page === p) ? 'open' : '')}><summary><b>${p}</b></summary><form method="post" class="form">${Object.entries(BLOCKS).filter(([, b]) => b.page === p).map(([k, b]) => area(b.label, k, tried[k] ?? blockRaw(k), { rows: Math.min(18, 2 + Math.ceil(blockRaw(k).length / 90)) }))}<button class="btn">Save ${p}</button></form></details>`)}`, msg);
admin.get('/pages', need('content'), (req, res) => res.send(pagesView(req)));
admin.post('/pages', need('content'), (req, res) => {
  const e = Object.entries(req.body).filter(([k, v]) => k in BLOCKS && typeof v === 'string' && v.trim());
  const bad = checkClaims(...e.map(([, v]) => v));
  if (bad.length) return res.status(400).send(pagesView(req, stopped(bad), Object.fromEntries(e)));
  for (const [k, v] of e) if (v.replace(/\r/g, '') !== blockRaw(k)) { audit(req.admin, 'Edited page', `${BLOCKS[k].page}, ${BLOCKS[k].label}. Before: ${blockRaw(k)}`); run('INSERT INTO blocks VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, v); }
  res.redirect('/admin/pages?ok=1');
});

// ---- Articles
admin.get('/articles', need('content'), (req, res) => res.send(show(req, 'Articles', h`<form method="post" action="/admin/articles/draft" class="bar">${field('Ask AI to write about', 'topic', { attrs: 'maxlength="200" placeholder="For example, how bitcoin halving works"' })}<button class="btn small">Write it</button><a class="btn small plain" href="/admin/articles/new">Write my own</a></form><p>Marketing AI is in <b>${MODES[setting('job_marketing_mode')]}</b> mode. ${setting('job_marketing_mode') === 'auto' ? 'Articles that pass the wording check are published straight away.' : 'Articles are saved as drafts for you to publish.'}</p><details class="edit"><summary><b>One guide a week</b> ${setting('guide_weekly') === '1' ? `On, ${guideTopics().length} topics left` : 'Off'}</summary><form method="post" action="/admin/articles/weekly" class="form">${select('Write one guide a week from this list', 'on', [[0, 'No'], [1, 'Yes']], setting('guide_weekly'))}${area('Topics, one per line', 'topics', setting('guide_topics'), { rows: 8, optional: true, hint: 'AI takes the first one each week and removes it from the list. The first is written within an hour of saving.' })}<button class="btn">Save</button></form></details>${table(['Title', 'Topic', 'State', 'Updated'], all('SELECT * FROM articles ORDER BY updated DESC').map((a) => [h`<a href="/admin/articles/${a.id}">${a.title}</a>`, a.topic, a.status === 'published' ? 'Published' : 'Draft', when(a.updated)]), 'No articles yet.')}`)));
const artForm = (req, a, msg) => show(req, a.id ? 'Edit article' : 'New article', h`<form method="post" action="/admin/articles/${a.id || 'new'}" class="form">${field('Title', 'title', { value: a.title, attrs: 'maxlength="120"' })}${area('Summary', 'summary', a.summary || '', { rows: 2, hint: 'One or two sentences that answer the title. Search engines and AI tools quote this.' })}${select('Topic', 'topic', TOPICS.map((t) => [t, t]), a.topic)}${area('Article', 'body', a.body || '', { rows: 24 })}${creditFields(a)}<div class="row"><button class="btn" name="status" value="published">Publish</button><button class="btn plain" name="status" value="draft">${a.status === 'published' ? 'Unpublish and save' : 'Save draft'}</button>${a.status === 'published' && h`<a href="/learn/${a.slug}">View on the site</a>`}</div></form>`, msg);
admin.post('/articles/weekly', need('content'), (req, res) => {
  setSetting('guide_weekly', req.body.on === '1' ? '1' : '0'); setSetting('guide_topics', String(req.body.topics || '').replace(/\r/g, '').slice(0, 5000)); setSetting('guide_next', 0);
  audit(req.admin, 'Changed weekly guide', `${req.body.on === '1' ? 'On' : 'Off'}, ${guideTopics().length} topics`); res.redirect('/admin/articles?ok=1');
});
admin.post('/articles/draft', need('content'), limit('aiart', 20, 60), async (req, res) => {
  try {
    res.redirect(`/admin/articles/${await writeGuide(String(req.body.topic || '').slice(0, 200), req.admin)}`);
  } catch (e) { res.send(show(req, 'Articles', h`<p><a href="/admin/articles">Back to articles</a></p>`, note('bad', `AI could not write this. ${e.message}`))); }
});
admin.get('/articles/:id', need('content'), (req, res) => { const a = req.params.id === 'new' ? {} : one('SELECT * FROM articles WHERE id=?', Number(req.params.id) || 0); return a ? res.send(artForm(req, a)) : res.redirect('/admin/articles'); });
admin.post('/articles/:id', need('content'), (req, res) => {
  const b = req.body, old = one('SELECT * FROM articles WHERE id=?', Number(req.params.id) || 0);
  const a = { ...old, title: String(b.title || '').trim(), summary: String(b.summary || '').trim(), topic: b.topic, body: String(b.body || '').trim() };
  if (!a.title || !a.summary || !a.body || !TOPICS.includes(a.topic)) return res.status(400).send(artForm(req, a, note('bad', 'Add a title, summary, topic and text.')));
  const st = b.status === 'published' ? 'published' : 'draft';
  const bad = st === 'published' ? checkClaims(a.title, a.summary, a.body) : [];
  if (bad.length) return res.status(400).send(artForm(req, a, stopped(bad)));
  const c = readCredit(b, old, [old?.title, old?.summary, old?.body], [a.title, a.summary, a.body]);
  if (c.error) return res.status(400).send(artForm(req, { ...a, ...c }, note('bad', c.error)));
  let id = old?.id;
  if (old) run('UPDATE articles SET title=?,summary=?,topic=?,body=?,status=?,updated=? WHERE id=?', a.title, a.summary, a.topic, a.body, st, now(), id);
  else { const s = a.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70) || 'article'; id = Number(run('INSERT INTO articles(slug,title,summary,topic,body,status,updated) VALUES(?,?,?,?,?,?,?)', one('SELECT 1 FROM articles WHERE slug=?', s) ? `${s}-${Date.now()}` : s, a.title, a.summary, a.topic, a.body, st, now()).lastInsertRowid); }
  run("UPDATE articles SET author_id=?,reviewer_id=?,reviewed=?,published=coalesce(published,?) WHERE id=?", c.author_id, c.reviewer_id, c.reviewed, st === 'published' && old?.status !== 'published' ? now() : null, id);
  audit(req.admin, st === 'published' ? 'Published article' : 'Saved article draft', a.title);
  res.redirect(`/admin/articles/${id}?ok=1`);
});

// ---- Marketing contacts
const contactsPage = (req, msg) => { const q = `%${String(req.query.q || '').trim()}%`; return show(req, 'Contacts', h`<p>People who confirm the newsletter on the website appear here by themselves. <a href="/admin/newsletters">Newsletters</a> go only to them. You can also keep a list of people from elsewhere here. They do not get the newsletter until they confirm it on the website.</p><div class="bar"><form class="find"><input name="q" aria-label="Search contacts" placeholder="Email, name, company or source" value="${req.query.q || ''}"><button class="btn small">Search</button></form><a class="btn small plain" href="/admin/contacts/export">Download all as a spreadsheet</a></div><form method="post" class="form">${field('Where these contacts came from', 'source', { hint: 'For example, newsletter sign-ups at the March event', attrs: 'maxlength="120"' })}<label>Contact file<small>A CSV with an "email" column. "name" and "company" are optional.</small><input type="file" id="csv-file" accept=".csv,text/csv"></label>${area('Or paste the rows', 'csv', '', { rows: 6 })}<label class="check"><input type="checkbox" name="agree" required> <span>These people gave permission to be contacted.</span></label><button class="btn">Add contacts</button></form>${table(['Email', 'Name', 'Company', 'Source', 'Newsletter'], all("SELECT * FROM contacts WHERE email LIKE ? OR coalesce(name,'') LIKE ? OR coalesce(company,'') LIKE ? OR source LIKE ? ORDER BY id DESC LIMIT 300", q, q, q, q).map((c) => [c.email, c.name, c.company, c.source, c.unsubscribed ? 'Unsubscribed' : h`${c.confirmed ? 'Subscribed' : 'Not confirmed'}<form method="post" action="/admin/contacts/off"><input type="hidden" name="id" value="${c.id}"><button class="linkish">Never email</button></form>`]), 'No contacts found.')}`, msg); };
admin.get('/contacts', need('contacts'), (req, res) => res.send(contactsPage(req)));
admin.post('/contacts', need('contacts'), (req, res) => {
  const [head = [], ...rows] = parseCsv(String(req.body.csv || '').replace(/^\uFEFF/, ''));
  const at = (k) => head.findIndex((x) => x.toLowerCase() === k);
  if (at('email') < 0 || !req.body.agree || !req.body.source?.trim()) return res.status(400).send(contactsPage(req, note('bad', 'The first row needs a column named "email", and the source and permission boxes must be filled in.')));
  let added = 0, skipped = 0;
  db.exec('BEGIN');
  try {
    for (const r of rows) { const e = (r[at('email')] || '').toLowerCase(); if (isEmail(e) && run('INSERT INTO contacts(email,name,company,source,created) VALUES(?,?,?,?,?) ON CONFLICT(email) DO NOTHING', e, r[at('name')] ?? null, r[at('company')] ?? null, req.body.source.trim().slice(0, 120), now()).changes) added++; else skipped++; }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  audit(req.admin, 'Added contacts', `${added} added, ${skipped} skipped. Source: ${req.body.source}`);
  res.send(contactsPage(req, note('good', `${added} added. ${skipped} skipped because they were already listed, had unsubscribed or were not valid.`)));
});

// ---- Email designs and outbox
const TN = { verify: 'Confirm email', reset: 'Reset password', invite: 'Admin invitation', received: 'Message received', reply: 'Ticket reply', newsletter: 'Confirm newsletter', alert: 'New ticket, to your team', call_booked: 'Call booked or moved', call_reminder: 'Call reminder', call_cancelled: 'Call cancelled', sales_alert: 'Sales alerts, to your team', webinar_joined: 'Place at a webinar', webinar_reminder: 'Webinar reminder', webinar_note: 'Webinar news', review_ask: 'Request for a review', money: 'Deposits and withdrawals', document: 'Documents to sign, reminders and signed copies' };
const emailPage = (req, msg) => show(req, 'Email', h`<h2>Designs</h2><p>Words in double braces, such as <code>{{name}}</code>, are filled in when the email is sent.</p>${all('SELECT * FROM templates').map((t) => h`<details class="edit"><summary><b>${TN[t.key]}</b></summary><form method="post" class="form"><input type="hidden" name="key" value="${t.key}">${field('Subject', 'subject', { value: t.subject })}${area('Message', 'body', t.body, { rows: 9 })}<div class="row"><button class="btn">Save</button><a href="/admin/email/preview/${t.key}" target="_blank">Preview the saved design</a></div></form></details>`)}<h2>Outbox</h2>${table(['To', 'Subject', 'State', 'Created'], all('SELECT * FROM outbox ORDER BY id DESC LIMIT 100').map((m) => [m.recipient, m.subject, m.status === 'sent' ? 'Sent' : m.status === 'skipped' ? 'Not sent, they unsubscribed' : m.status === 'failed' ? `Failed: ${m.error}` : m.error ? `Trying again. ${m.error}` : setting('smtp_host') ? 'Sending' : 'Waiting for email server', when(m.created)]), 'No emails yet.')}<form method="post" action="/admin/email/retry"><button class="btn small plain">Retry failed emails</button></form>`, msg);
admin.get('/email', need('email'), (req, res) => res.send(emailPage(req)));
admin.get('/email/preview/:key', need('email'), (req, res) => { const t = one('SELECT * FROM templates WHERE key=?', req.params.key); res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'").send(design((t?.body || '').replace(/\{\{link\}\}/g, 'https://example.com').replace(/\{\{(\w+)\}\}/g, '[$1]'))); });
admin.post('/email/retry', need('email'), (req, res) => { run("UPDATE outbox SET status='queued',tries=0,next_at=NULL WHERE status='failed'"); res.redirect('/admin/email?ok=1'); });
admin.post('/email', need('email'), (req, res) => {
  const { key, subject = '', body = '' } = req.body, t = one('SELECT * FROM templates WHERE key=?', key);
  if (!t || !subject.trim() || !body.trim()) return res.redirect('/admin/email');
  const must = { newsletter: 'link', alert: 'link', verify: 'link', reset: 'link', invite: 'link', reply: 'message', call_booked: 'link', call_reminder: 'link', call_cancelled: 'link', sales_alert: 'link', webinar_joined: 'link', webinar_reminder: 'link', webinar_note: 'message', review_ask: 'link' }[key];
  if (must && !body.includes(`{{${must}}}`)) return res.status(400).send(emailPage(req, note('bad', `This email needs {{${must}}} in the message, or it will not work.`)));
  if (['received', 'reply'].includes(key) && !subject.includes('[{{ref}}]')) return res.status(400).send(emailPage(req, note('bad', 'Keep [{{ref}}] in the subject so replies reach the right ticket.')));
  const bad = checkClaims(subject, body);
  if (bad.length) return res.status(400).send(emailPage(req, stopped(bad)));
  run('UPDATE templates SET subject=?,body=? WHERE key=?', subject, body, key); audit(req.admin, 'Changed email design', TN[key]);
  res.redirect('/admin/email?ok=1');
});

// ---- AI
const secret = (label, name) => field(label, name, { type: 'password', optional: true, hint: setting(name) ? 'Saved. Leave empty to keep it.' : 'Not set', attrs: 'autocomplete="off"' });
const aiPage = (req, msg) => show(req, 'AI', h`<h2>What each job does</h2><form method="post" class="form"><input type="hidden" name="part" value="jobs"><div class="jobs">${Object.entries(JOBS).map(([j, t]) => h`<fieldset><legend>${t}</legend>${select('Provider', `job_${j}_provider`, Object.entries(PROVIDERS), setting(`job_${j}_provider`))}<div class="modes">${Object.entries(MODES).map(([m, mt]) => h`<label><input type="radio" name="job_${j}_mode" value="${m}" ${raw(setting(`job_${j}_mode`) === m ? 'checked' : '')}><b>${mt}</b><small>${j === 'chat' ? { auto: 'The AI answers visitors itself and calls a person for hard cases', semi: 'The AI answers simple questions and calls a person for the rest', manual: 'The AI only suggests answers to your team' }[m] : j === 'marketing' ? { auto: 'Publishes articles that pass the wording check', semi: 'Saves a draft for you to publish', manual: 'Saves a draft for you to publish' }[m] : { auto: 'Answers customers itself and passes hard cases to a person', semi: 'Answers simple questions and drafts the rest', manual: 'Drafts only, your team sends' }[m]}</small></label>`)}</div></fieldset>`)}</div>${area('Notes for the AI', 'ai_notes', setting('ai_notes'), { optional: true, hint: 'Facts it may use, such as office hours. It cannot override the safety rules.' })}<button class="btn">Save jobs</button></form>
<p class="note">In every mode, AI cannot say the service is open, ask for money, promise returns or claim licences. Replies that do are held for a person.</p>
<h2>Providers</h2><div class="jobs">${Object.entries(PROVIDERS).map(([p, t]) => h`<form method="post" class="form panel"><h3>${t}</h3><input type="hidden" name="part" value="${p}">${select('Switched on', `${p}_on`, [[0, 'No'], [1, 'Yes']], setting(`${p}_on`))}${field('Model', `${p}_model`, { value: setting(`${p}_model`) })}${secret('API key', `${p}_key`)}<div class="row"><button class="btn small">Save</button><button class="btn small plain" name="test" value="1">Save and test</button></div></form>`)}</div>`, msg);
admin.get('/ai', need('ai'), (req, res) => res.send(aiPage(req)));
admin.post('/ai', need('ai'), async (req, res) => {
  const b = req.body;
  if (b.part === 'jobs') {
    for (const j of Object.keys(JOBS)) { if (PROVIDERS[b[`job_${j}_provider`]] && MODES[b[`job_${j}_mode`]]) { setSetting(`job_${j}_provider`, b[`job_${j}_provider`]); setSetting(`job_${j}_mode`, b[`job_${j}_mode`]); audit(req.admin, 'Set AI job', `${JOBS[j]}: ${PROVIDERS[b[`job_${j}_provider`]]}, ${MODES[b[`job_${j}_mode`]]}`); } }
    setSetting('ai_notes', String(b.ai_notes || '').slice(0, 4000));
  } else if (PROVIDERS[b.part]) {
    const p = b.part;
    setSetting(`${p}_on`, b[`${p}_on`] === '1' ? '1' : '0'); if (b[`${p}_model`]?.trim()) setSetting(`${p}_model`, b[`${p}_model`].trim()); if (b[`${p}_key`]?.trim()) setSetting(`${p}_key`, b[`${p}_key`].trim());
    audit(req.admin, 'Changed AI provider', `${PROVIDERS[p]}: ${setting(`${p}_on`) === '1' ? 'on' : 'off'}, ${setting(`${p}_model`)}`);
    if (b.test) { try { await askJson(p, 'Return only JSON: {"answer": "ready"}.', [{ role: 'user', content: 'Say ready.' }], ['answer']); return res.send(aiPage(req, note('good', `${PROVIDERS[p]} answered. It is working.`))); } catch (e) { return res.send(aiPage(req, note('bad', `Test failed. ${e.message}`))); } }
  }
  res.redirect('/admin/ai?ok=1');
});

// ---- Market prices and news
const marketPage = (req, msg) => show(req, 'Prices and news', h`<p>These are public market prices and headlines from other companies. They do not change any Whitmore rate.</p>
<h2>Sources</h2><ul class="list">${[['prices', 'Prices, every minute'], ['charts', 'Seven-day charts, every 15 minutes'], ['fx', 'Exchange rates, every 6 hours'], ['news', 'News, every 10 minutes']].map(([k, t]) => { const s = status(k); return h`<li><b>${t}</b><span>${s.fetched ? `Last worked ${when(s.fetched)}` : 'Not loaded yet'}${s.error ? `. Problem: ${s.error}` : ''}</span></li>`; })}</ul>${newsProblems().length > 0 && h`<p class="note bad">${newsProblems().join(' ')}</p>`}
<form method="post" class="form"><button class="btn plain" name="do" value="refresh">Update all now</button></form>
<h2>What to show</h2><form method="post" class="form">${select('Prices and exchange rates', 'market_on', [[1, 'Shown'], [0, 'Hidden']], setting('market_on'))}${field('Coins, in order', 'market_coins', { value: setting('market_coins'), hint: `Choose from ${Object.keys(COINS).join(', ')}. The first four appear on the home page.` })}${select('News', 'news_on', [[1, 'Shown'], [0, 'Hidden']], setting('news_on'))}${area('News feeds, one per line', 'news_feeds', setting('news_feeds'), { hint: 'Name | https address of the RSS feed. Up to 10.', rows: 5, optional: true })}${area('Hide headlines that contain', 'news_block', setting('news_block'), { hint: 'Words separated by commas. Paste part of a headline to hide that one.', rows: 3, optional: true })}<button class="btn" name="do" value="save">Save</button></form>`, msg);
admin.get('/market', need('content'), (req, res) => res.send(marketPage(req)));
admin.post('/market', need('content'), limit('market', 20, 10), async (req, res) => {
  const b = req.body;
  if (b.do === 'save') {
    const lines = String(b.news_feeds || '').replace(/\r/g, '').trim(), list = String(b.market_coins || '').toUpperCase().split(/[\s,]+/).filter(Boolean), wrong = list.filter((c) => !(c in COINS));
    if (!list.length || wrong.length) return res.status(400).send(marketPage(req, note('bad', wrong.length ? `These coins are not available: ${wrong.join(', ')}.` : 'List at least one coin.')));
    if (lines && lines.split('\n').some((l) => !/^[^|]{1,40}\|\s*https:\/\/\S+$/.test(l.trim()))) return res.status(400).send(marketPage(req, note('bad', 'Write each feed as a name, then |, then an address starting with https://')));
    for (const [k, v] of [['market_on', b.market_on === '0' ? '0' : '1'], ['news_on', b.news_on === '0' ? '0' : '1'], ['market_coins', list.join(', ')], ['news_feeds', lines], ['news_block', String(b.news_block || '').slice(0, 2000)]]) if (setting(k) !== v) { audit(req.admin, 'Changed prices and news', `${k}: ${setting(k)} to ${v}`); setSetting(k, v); }
  }
  refreshCharts(); await Promise.all([refreshPrices(), refreshFx(), refreshNews()]);
  res.redirect('/admin/market?ok=1');
});

// ---- Settings
const microsoft = (req, msg) => {
  const on = msOn(), ready = !!setting('ms_app'), boss = req.admin.can('super');
  return h`<h2 id="microsoft">Microsoft email</h2>${msg || ''}<p><span class="state ${on ? 'on' : 'off'}">${on ? 'Connected' : 'Off'}</span> ${on ? h`<b>${msAddress()}</b> handles conversations: new mail in its inbox becomes a ticket, and replies you send go out from it. Notifications and marketing use the email server below.` : 'Sign in with Microsoft instead of using a mailbox password. The website can then read new mail in the inbox and send from it. It cannot delete or change anything there.'}</p>
${on && isFree(msAddress()) && h`<p class="note bad">This is a free Microsoft address. Since November 2026 people report that email sent from these through an app often never arrives. Use a Microsoft 365 business address for customers.</p>`}
${!boss ? h`<p>Only a super admin can connect or disconnect the mailbox.</p>` : h`${on ? h`<form method="post" action="/admin/microsoft" class="form"><div class="row"><button class="btn" name="do" value="test">Send me a test</button><button class="btn plain" name="do" value="off">Disconnect</button></div></form>` : ready && h`<p>Your app is saved. Sign in with the support mailbox, not a personal one, because every new email in it becomes a ticket.</p><p><a class="btn" href="/admin/microsoft/start">Sign in with Microsoft</a></p>`}
<details class="edit" ${raw(ready ? '' : 'open')}><summary><b>${ready ? 'Change the app' : 'Add your Microsoft app'}</b></summary><ol class="steps"><li>Open <a href="https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade" target="_blank" rel="noopener">App registrations</a> in Microsoft Entra and press New registration.</li><li>Give it a name, and choose accounts in this organizational directory only.</li><li>Under Redirect URI choose <b>Web</b> to use a secret, or <b>Public client/native (mobile &amp; desktop)</b> to go without one. Paste <code>${CALLBACK}</code> and press Register.</li><li>Copy the Application (client) ID and the Directory (tenant) ID from the overview.</li><li>Open API permissions, Add a permission, Microsoft Graph, Delegated permissions. Tick <code>Mail.Read</code>, <code>Mail.Send</code>, <code>User.Read</code> and <code>offline_access</code>. Then press Grant admin consent.</li><li>Only if you chose Web: open Certificates &amp; secrets and press New client secret. Copy the Value at once, because Microsoft shows it only one time.</li></ol>
<form method="post" action="/admin/microsoft" class="form">${field('Application (client) ID', 'app', { value: setting('ms_app'), attrs: 'autocomplete="off" spellcheck="false"' })}${field('Directory (tenant) ID', 'tenant', { value: setting('ms_tenant'), optional: true, hint: 'Use the ID from the overview page. The word common works only if your app accepts accounts from any organization.', attrs: 'autocomplete="off" spellcheck="false"' })}${field('Client secret value', 'secret', { type: 'password', optional: true, hint: setting('ms_secret') ? 'Saved. Leave empty to keep it.' : 'Needed only if the redirect address is under Web. Stored encrypted. Never send it to anyone in a chat.', attrs: 'autocomplete="off"' })}${setting('ms_secret') && h`<label class="check"><input type="checkbox" name="open" value="1"> <span>Remove the saved secret</span></label>`}<button class="btn" name="do" value="save">Save app</button></form></details>`}`;
};
admin.post('/microsoft', need('super'), limit('microsoft', 20, 10), (req, res) => {
  const b = req.body, w = (k) => String(b[k] || '').trim();
  if (b.do === 'off') { audit(req.admin, 'Disconnected the Microsoft mailbox', msAddress()); msDisconnect(); return res.redirect('/admin/settings?ok=1#microsoft'); }
  if (b.do === 'test') { if (!msOn()) return res.redirect('/admin/settings#microsoft'); queue(req.admin.email, 'Test from your website', `Hello ${req.admin.name},\n\nYour Microsoft mailbox is connected and can send email.`); return res.send(settingsPage(req, note('good', `A test is on its way to ${req.admin.email}. If it does not arrive, look at System health and the outbox under Email.`))); }
  const bad = msSave({ app: w('app'), tenant: w('tenant'), secret: w('secret'), open: b.open === '1' });
  if (bad) return res.status(400).send(settingsPage(req, null, { microsoft: note('bad', bad) }));
  audit(req.admin, 'Saved the Microsoft app'); res.redirect('/admin/settings?ok=1#microsoft');
});
// A link, not a form, because our own rules stop forms from leading to another website.
admin.get('/microsoft/start', need('super'), (req, res) => res.redirect(setting('ms_app') ? msStart(req.admin) : '/admin/settings#microsoft'));
admin.get('/microsoft/callback', need('super'), limit('microsoft', 20, 10), async (req, res) => {
  try { audit(req.admin, 'Connected the Microsoft mailbox', await msFinish(req.admin, req.query)); res.redirect('/admin/settings?ok=1#microsoft'); } catch (e) { res.status(400).send(settingsPage(req, null, { microsoft: note('bad', e.message) })); }
});
const robots = () => {
  const site = setting('turnstile_site'), ready = site && setting('turnstile_secret'), on = humanOn(), hidden = h`<input type="hidden" name="part" value="turnstile">`;
  return h`<h2 id="robots">Keep robots out of forms</h2><p><span class="state ${on ? 'on' : 'off'}">${on ? 'On' : 'Off'}</span> Cloudflare Turnstile checks people on the contact, newsletter, registration, log in and password forms, and when a new chat starts. This admin area is protected by two-step login instead, so a mistake here can never lock you out.</p>
${ready && !on && h`<form method="post" class="form">${hidden}<p>Your keys are saved. Finish the check below, then turn it on.</p>${humanBox({ force: true })}<button class="btn" name="do" value="on">Check and turn on</button></form><script src="${asset('human.js')}" type="module"></script>`}
${on && h`<form method="post" class="form">${hidden}<button class="btn plain" name="do" value="off">Turn off</button></form>`}
<details class="edit" ${raw(ready ? '' : 'open')}><summary><b>${ready ? 'Change the keys' : 'Add your keys'}</b></summary><ol class="steps"><li>In your <a href="https://dash.cloudflare.com/?to=/:account/turnstile" target="_blank" rel="noopener">Cloudflare dashboard</a>, open Turnstile and add a widget.</li><li>Add the hostname <code>${new URL(SITE_URL).hostname}</code> and choose the Managed mode.</li><li>Copy the two keys here.</li></ol><form method="post" class="form live">${hidden}${field('Site key', 'turnstile_site', { value: site, attrs: 'autocomplete="off" spellcheck="false"' })}${field('Secret key', 'turnstile_secret', { type: 'password', optional: !!setting('turnstile_secret'), hint: setting('turnstile_secret') ? 'Saved. Leave empty to keep it.' : 'Stored encrypted. Never send it to anyone in a chat.', attrs: 'autocomplete="off"' })}<button class="btn" name="do" value="keys">Save keys</button></form></details>`;
};
const searchEngines = () => {
  const s = one("SELECT * FROM feeds WHERE key='indexnow'"), told = s?.data ? Object.keys(JSON.parse(s.data)).length : 0, hidden = h`<input type="hidden" name="part" value="search">`;
  return h`<h2 id="search">Search engines</h2><p>The website tells Bing, Yandex, Naver and Seznam about new and changed pages by itself. Google does not take part, so it needs the steps below. A search engine decides for itself whether and when to list a page.</p><p>${s?.fetched ? `${told} pages sent. Last sent ${when(s.fetched)}.` : 'Nothing sent yet.'}${s?.error ? ` Last problem: ${s.error}` : ''}</p>
<form method="post" class="form">${hidden}<div class="row"><button class="btn plain" name="do" value="send">Send all pages now</button></div></form>
<ol class="steps"><li>Open <a href="https://search.google.com/search-console" target="_blank" rel="noopener">Google Search Console</a>, add <code>${SITE_URL}</code> as a URL prefix, and choose the HTML tag method.</li><li>Paste the tag here and save. Then press Verify at Google.</li><li>In Search Console, open Sitemaps and add <code>${SITE_URL}/sitemap.xml</code>.</li><li><a href="https://www.bing.com/webmasters" target="_blank" rel="noopener">Bing Webmaster Tools</a> can copy the website from Google in one step, or takes its own tag.</li></ol>
<form method="post" class="form live">${hidden}${field('Google tag or code', 'google_tag', { value: setting('google_tag'), optional: true, attrs: 'autocomplete="off" spellcheck="false"' })}${field('Bing tag or code', 'bing_tag', { value: setting('bing_tag'), optional: true, attrs: 'autocomplete="off" spellcheck="false"' })}${select('Tell search engines about changed pages', 'indexnow_on', [[1, 'Yes, by itself'], [0, 'No']], setting('indexnow_on'))}<button class="btn" name="do" value="save">Save</button></form>`;
};
const settingsPage = (req, msg, at = {}) => { const off = setting('countries_off').split(','); return show(req, 'Settings', h`${req.admin.can('super') && card('Go live', h`<p>Open the services that have a licence, or switch everything off.</p><p><a class="btn" href="/admin/go-live">Go live</a></p>`)}<h2>Look</h2><form method="post" class="form live"><input type="hidden" name="part" value="look">${select('Shine on the public website', 'shine', [[1, 'Soft, on the brighter green'], [2, 'Strong, on a darker green'], [3, 'Full, on near black']], setting('shine'))}<button class="btn">Save look</button></form>
<h2>Company</h2><form method="post" class="form live"><input type="hidden" name="part" value="company">${['legal_name', 'support_email', 'alert_email', 'legal_date', 'postal_address'].map((k) => field({ legal_name: 'Registered legal name', postal_address: 'Postal address for newsletter emails', support_email: 'Support email', alert_email: 'Email your team about new tickets at', legal_date: 'Date of the current legal pages' }[k], k, { value: setting(k), optional: k !== 'support_email', hint: { alert_email: 'Leave empty for no alerts. The email has a link to the ticket, never the customer\'s words.', postal_address: 'Never shown on the website. United States law requires one in marketing emails, and a PO box is allowed.', legal_date: 'Shown on Terms, Privacy and the other legal pages, and saved with each new account.' }[k] }))}${area('Social accounts', 'socials', setting('socials'), { rows: 3, optional: true, hint: 'One on each line, name then a bar then the address. LinkedIn | https://...' })}<button class="btn">Save company</button></form>
${microsoft(req, at.microsoft)}
<h2>Email server</h2><p>This sends notifications, such as sign-in and password emails, and marketing. Replies to them come back into the app. Conversations use the Microsoft mailbox above when it is connected.</p><form method="post" class="form cols live"><input type="hidden" name="part" value="mail">${field('Sending server (SMTP)', 'smtp_host', { value: setting('smtp_host'), optional: true, attrs: 'placeholder="smtp.example.com"' })}${field('Port', 'smtp_port', { type: 'number', value: setting('smtp_port') })}${field('Username', 'smtp_user', { value: setting('smtp_user'), optional: true, attrs: 'autocomplete="off"' })}${secret('Password', 'smtp_pass')}${field('Send from', 'smtp_from', { value: setting('smtp_from'), optional: true, attrs: 'placeholder="Whitmore <support@whitmoredigitalcapital.com>"' })}<span></span>${field('Receiving server (IMAP)', 'imap_host', { value: setting('imap_host'), optional: true, hint: 'New mail in this inbox becomes tickets', attrs: 'placeholder="imap.example.com"' })}${field('Port', 'imap_port', { type: 'number', value: setting('imap_port'), hint: 'Usually 993' })}${field('Username', 'imap_user', { value: setting('imap_user'), optional: true, attrs: 'autocomplete="off"' })}${secret('Password', 'imap_pass')}<div class="row"><button class="btn">Save email server</button></div></form>
<form class="bar" id="smtp-test">${field('Send a test email to', 'to', { type: 'email', value: req.admin.email, attrs: 'autocomplete="off"' })}<button class="btn plain">Send a test</button></form><p class="note" id="smtp-said" role="status" hidden></p>
${robots()}${searchEngines()}
<h2>Countries where people can register</h2><p>African countries and sanctioned countries are not on this list and cannot be added here. Banned countries are closed too. A super admin can lift a ban under <a href="/admin/bans">Banned countries</a>.</p><form method="post" class="form live"><input type="hidden" name="part" value="countries">${Object.entries(REGIONS).map(([r, l]) => h`<details class="edit"><summary><b>${r}</b> ${l.filter((c) => !off.includes(c) && !excluded(c)).length} of ${l.length} open</summary><div class="checks">${l.map((c) => [countryName(c), c]).sort().map(([n, c]) => h`<label class="check"><input type="checkbox" name="on" value="${c}" ${raw(excluded(c) ? 'disabled' : off.includes(c) ? '' : 'checked')}> <span>${n}${excluded(c) && ' (banned)'}</span></label>`)}</div></details>`)}<button class="btn">Save countries</button></form>`, msg); };
admin.get('/settings', need('settings'), (req, res) => res.send(settingsPage(req)));
admin.post('/settings', need('settings'), async (req, res) => {
  const b = req.body, words = (k) => String(b[k] || '').trim();
  const ajax = req.get('x-ajax') === '1';
  const fail = (m) => ajax ? res.status(400).json({ error: m }) : res.status(400).send(settingsPage(req, note('bad', m)));
  const done = (hash = '') => ajax ? res.json({ ok: 'Saved.' }) : res.redirect('/admin/settings?ok=1' + hash);
  if (b.part === 'turnstile') {
    if (b.do === 'on') {
      const r = await askCloudflare(b['cf-turnstile-response']);
      if (r !== 'yes') return res.status(400).send(settingsPage(req, note('bad', r === 'no' ? 'Cloudflare did not pass the check. Wait for the box to show Success, then press the button again.' : one("SELECT error FROM health WHERE key='turnstile'")?.error || 'Cloudflare did not answer.')));
      setSetting('turnstile_on', '1'); audit(req.admin, 'Turned on the robot check'); return res.send(settingsPage(req, note('good', 'The check is on for every public form.')));
    }
    if (b.do === 'off') { setSetting('turnstile_on', '0'); audit(req.admin, 'Turned off the robot check'); return res.redirect('/admin/settings?ok=1#robots'); }
    if (!/^[\w.-]{10,100}$/.test(words('turnstile_site')) || (words('turnstile_secret') && !/^[\w.-]{10,100}$/.test(words('turnstile_secret')))) return fail('Those keys do not look right. Copy both from Cloudflare again.');
    const same = words('turnstile_site') === setting('turnstile_site') && !words('turnstile_secret');
    if (!same) { setSetting('turnstile_on', '0'); setSetting('turnstile_site', words('turnstile_site')); if (words('turnstile_secret')) setSetting('turnstile_secret', words('turnstile_secret')); audit(req.admin, 'Changed the Cloudflare keys'); }
    return done('#robots');
  }
  if (b.part === 'search') {
    if (b.do === 'send') { const r = await submit(true); return res.status(r.error ? 400 : 200).send(settingsPage(req, r.error ? note('bad', r.error) : note('good', `${r.sent} pages sent to the search engines.`))); }
    // The whole tag or only its code may be pasted.
    const code = (k) => words(k).match(/content=["']([^"']+)["']/)?.[1] || words(k), g = code('google_tag'), bing = code('bing_tag');
    if ([g, bing].some((x) => x && !/^[\w-]{8,120}$/.test(x))) return fail('That tag does not look right. Copy the whole tag again.');
    setSetting('google_tag', g); setSetting('bing_tag', bing); setSetting('indexnow_on', b.indexnow_on === '0' ? '0' : '1'); audit(req.admin, 'Changed settings', 'search engines');
    return done('#search');
  }
  if (b.part === 'look') { if (['1', '2', '3'].includes(b.shine)) setSetting('shine', b.shine); } else if (b.part === 'countries') { const on = [b.on || []].flat(); setSetting('countries_off', Object.values(REGIONS).flat().filter((c) => (excluded(c) ? setting('countries_off').split(',').includes(c) : !on.includes(c))).join(',')); } else {
    const keys = b.part === 'company' ? ['legal_name', 'postal_address', 'support_email', 'alert_email', 'legal_date', 'socials'] : b.part === 'mail' ? Object.keys(SETTINGS).filter((k) => /^(smtp|imap)_/.test(k)) : [];
    const bad = b.part === 'company' ? checkClaims(b.legal_name || '', b.postal_address || '') : [];
    if (bad.length) return ajax ? res.status(400).json({ error: 'Not saved. The site cannot say this: ' + bad.join('; ') }) : res.status(400).send(settingsPage(req, stopped(bad)));
    if (b.alert_email && !isEmail(b.alert_email.trim())) return fail('The address for team alerts does not look right.');
    for (const k of keys) if (k in b && !(k.endsWith('_pass') && !b[k])) setSetting(k, String(b[k]).trim().slice(0, 400));
  }
  audit(req.admin, 'Changed settings', b.part);
  done();
});

// ---- Team (super admins only)
const teamPage = (req, msg) => show(req, 'Team', h`${all('SELECT * FROM admins ORDER BY id').map((a) => h`<details class="edit"><summary><b>${a.name}</b> ${a.email}, ${a.role === 'super' ? 'super admin' : 'admin'}${a.disabled ? ', blocked' : a.totp ? '' : ', not set up yet'}</summary>${a.id === req.admin.id ? h`<p>This is you. Another super admin can change your access.</p>` : h`<form method="post" class="form"><input type="hidden" name="id" value="${a.id}">${roleFields(a)}<div class="row"><button class="btn" name="do" value="save">Save access</button><button class="btn plain" name="do" value="invite">Send a new setup link</button><button class="btn ${a.disabled ? 'plain' : 'danger'}" name="do" value="${a.disabled ? 'enable' : 'disable'}">${a.disabled ? 'Allow log in' : 'Block'}</button></div></form>`}</details>`)}
<h2>Add an admin</h2><form method="post" class="form">${field('Name', 'name', { attrs: 'maxlength="80"' })}${field('Email', 'email', { type: 'email' })}${roleFields({ role: 'admin', perms: '["tickets"]' })}<button class="btn" name="do" value="add">Send invitation</button></form>${card('Which ticks for which job in sales', table(['Job', 'Tick', 'What they get'], TEAM_ROLES))}`, msg);
const roleFields = (a) => h`${select('Role', 'role', [['admin', 'Admin, only what is ticked below'], ['super', 'Super admin (identity documents still need their own tick below)']], a.role)}<fieldset><legend>Can use</legend><div class="checks">${Object.entries(PERMS).map(([k, t]) => h`<label class="check"><input type="checkbox" name="perms" value="${k}" ${raw(JSON.parse(a.perms).includes(k) ? 'checked' : '')}> <span>${t}</span></label>`)}</div></fieldset>`;
admin.get('/team', need('super'), (req, res) => res.send(teamPage(req)));
export function invite(id) { const a = one('SELECT * FROM admins WHERE id=?', id); const url = link(`/admin/setup?t=${makeToken('invite', id, 2 * 864e5)}`); sendTemplate('invite', a.email, { name: a.name, link: url }); return url; }
admin.post('/team', need('super'), (req, res) => {
  const b = req.body, role = b.role === 'super' ? 'super' : 'admin', perms = JSON.stringify([b.perms || []].flat().filter((p) => p in PERMS));
  if (b.do === 'add') {
    const email = String(b.email || '').toLowerCase().trim();
    if (!isEmail(email) || !b.name?.trim() || one('SELECT 1 FROM admins WHERE email=?', email)) return res.status(400).send(teamPage(req, note('bad', 'Enter a name and a valid email address that is not already on the team.')));
    const id = Number(run('INSERT INTO admins(email,name,role,perms,created) VALUES(?,?,?,?,?)', email, b.name.trim().slice(0, 80), role, perms, now()).lastInsertRowid);
    const url = invite(id); audit(req.admin, 'Added admin', `${email}, ${role}`);
    return res.send(teamPage(req, h`<div class="note good"><p>Invitation created. It is emailed once the email server is set up. You can also pass on this link, which works for 48 hours:</p><p><code>${url}</code></p></div>`));
  }
  const a = one('SELECT * FROM admins WHERE id=?', Number(b.id) || 0);
  if (!a || a.id === req.admin.id) return res.redirect('/admin/team');
  if (b.do === 'save') { run('UPDATE admins SET role=?,perms=? WHERE id=?', role, perms, a.id); audit(req.admin, 'Changed admin access', `${a.email}: ${role} ${perms}`); }
  if (b.do === 'disable' || b.do === 'enable') { setAdminDisabled(a.id, b.do === 'disable'); audit(req.admin, b.do === 'disable' ? 'Blocked admin' : 'Unblocked admin', a.email); }
  if (b.do === 'invite' && a.disabled) return res.status(409).send('Enable this administrator before sending a setup link.');
  if (b.do === 'invite') { const url = invite(a.id); audit(req.admin, 'Sent new admin link', a.email); return res.send(teamPage(req, h`<div class="note good"><p>New link, works for 48 hours. It resets this person's password and two-step login:</p><p><code>${url}</code></p></div>`)); }
  res.redirect('/admin/team?ok=1');
});
admin.get('/activity', need('audit'), (req, res) => { const p = Math.max(1, Number(req.query.p) || 1); const l = all('SELECT * FROM audit ORDER BY id DESC LIMIT 100 OFFSET ?', (p - 1) * 100); res.send(show(req, 'Activity', h`<p><a class="btn small plain" href="/admin/activity/export">Download as a spreadsheet</a></p>${table(['When', 'Who', 'What', 'Detail'], l.map((a) => [when(a.created), a.who, a.action, a.detail]), 'Nothing recorded yet.')}<p class="row">${p > 1 && h`<a href="?p=${p - 1}">Newer</a>`}${l.length === 100 && h`<a href="?p=${p + 1}">Older</a>`}</p>`)); });
export { md };
