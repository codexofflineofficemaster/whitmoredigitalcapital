/**
 * One page about one customer, for everyone on the team: the account, money, investments, loans, identity check, documents, tickets, sales and marketing emails.
 * Each part shows only to a person whose permissions cover it, and links to the page where that work is done.
 */
import { h, when, date } from './html.js';
import { card } from './panel.js';
import { field } from './views.js';
import { all, one, run, now, audit } from './db.js';
import { need, endAll } from './auth.js';
import { countryName } from './defaults.js';
import { download } from './admin-more.js';
import { ref } from './tickets.js';
import { ofCustomer, addNote, dropNote, notesCard } from './people.js';
import { personalData, closeAccount, hasRetainedRecords } from './privacy.js';
import { fraudCard } from './safety-web.js';
import { noteEvent } from './fraud.js';
import { customerDocumentsCard } from './documents-web.js';
import { SERIES } from './series-copy.js';
import { suppressed, leftNews } from './suppression.js';
import { currentCase, caseValidity } from './verification.js';
import { hits, screeningPassed } from './compliance.js';
import { SERVICES } from './markets.js';
import { serviceNow } from './go-live.js';
import { dealsOf, maySeePerson, isManager, STAGES } from './crm.js';
import { productName } from './approvals.js';
import { mayCountries } from './countries-web.js';
import { DEPOSIT_STATE } from './money-web.js';
import { investState, nowWorth } from './invest-web.js';
import { investments } from './invest.js';
import { loans, usd, owed } from './loans.js';
import * as m from './money.js';

/** Whoever works with a customer's money, loan, identity or fraud alerts can open the page. Changing the account needs the Customers permission. */
const WHO = ['customers', 'money', 'loans', 'kyc_review', 'fraud'];
const IDENTITY = { draft: 'Started, not sent yet', submitted: 'Waiting for our reviewer', changes: 'Waiting for the customer', approved: 'Approved', rejected: 'Rejected' };
const PAYOUT = { held: 'Waiting for approval', approved: 'Waiting to be paid', sent: 'Completed', rejected: 'Rejected', cancelled: 'Cancelled by the customer' };
const LOAN = { draft: 'Not sent yet', submitted: 'Waiting for a decision', changes: 'Waiting for the customer', approved: 'Approved, waiting for the customer', pledged: 'Waiting to be paid out', active: 'Running', repaid: 'Repaid', declined: 'Declined', withdrawn: 'Withdrawn', written_off: 'Written off' };
const TICKET = { open: 'Waiting for us', waiting: 'Answered', closed: 'Closed' };

export function customerAdmin(admin, { show, table }) {
  const open = (req, res, next) => (WHO.some((p) => req.admin.can(p)) ? next() : need('customers')(req, res, next)), may = need('customers');
  const found = (req, res, next) => { const c = one('SELECT * FROM customers WHERE id=?', Number(req.params.id) || 0); if (!c) return res.status(404).send(show(req, 'Customer not found', h`<p>The account may have been closed. <a href="/admin/customers">All customers</a></p>`)); req.customer = c; return next(); };
  const short = (rows, more) => h`${rows.length ? h`<ul class="list">${rows.slice(0, 8)}</ul>` : h`<p class="empty">None yet.</p>`}${rows.length > 8 && h`<p class="fine">The newest 8 of ${rows.length}.</p>`}${more}`;
  const line = (left, sub, right) => h`<li><div>${left}<br><small>${sub}</small></div><span>${right}</span></li>`;

  const account = (c, can) => h`<dl class="facts"><div><dt>Contact</dt><dd>${c.name}, ${c.email}</dd></div><div><dt>Account</dt><dd>${c.kind === 'company' ? 'Company' : 'Individual'}, since ${date(c.created)}</dd></div><div><dt>Country</dt><dd>${can.countries ? h`<a href="/admin/countries/${c.country}">${countryName(c.country)}</a>` : countryName(c.country)}</dd></div><div><dt>Home currency</dt><dd>${c.currency}</dd></div><div><dt>Email</dt><dd>${c.verified ? 'Confirmed' : 'Not confirmed'}</dd></div><div><dt>Two-step login</dt><dd>${c.totp ? 'On' : 'Off'}</dd></div><div><dt>Accepted terms</dt><dd>${c.accepted || when(c.created)}</dd></div><div><dt>State</dt><dd>${c.disabled ? 'Blocked' : 'Can log in'}</dd></div></dl>`;
  const money = (c) => {
    const o = m.overview(c.id, c.currency), cash = (t) => h`${new Intl.NumberFormat('en-US', { style: 'currency', currency: o.currency }).format(t.value)}${t.missing && h` <small>without coins that have no price</small>`}`, d = m.deposits(c.id), p = m.payouts(c.id);
    return h`${card('Money', h`<dl class="facts"><div><dt>Everything</dt><dd>${cash(o.total)}</dd></div><div><dt>Free to use</dt><dd>${cash(o.available)}</dd></div><div><dt>Invested, pledged or on hold</dt><dd>${cash({ value: o.invested.value + o.pledged.value + o.held.value, missing: o.invested.missing || o.pledged.missing || o.held.missing })}</dd></div></dl>${o.assets.length > 0 && h`<ul class="list">${o.assets.map((x) => h`<li><span>${m.assetName(x.asset)}</span><b>${m.units(x.asset, x.all)}</b></li>`)}</ul>`}`)}
${card('Deposits', short(d.map((x) => line(x.credited_atomic ? m.units(x.asset, x.credited_atomic) : `$${x.price_usd} in ${m.symbol(x.asset)}`, when(x.created), DEPOSIT_STATE(x)))), { more: h`<a href="/admin/money">All deposits</a>` })}
${card('Withdrawals', short(p.map((x) => line(m.units(x.asset, x.atomic_amount), when(x.created), PAYOUT[x.status]))), { more: h`<a href="/admin/money">All withdrawals</a>` })}
${card('Investments', short(investments(c.id).map((x) => line(x.plan_name, x.status === 'signing' ? 'Waiting for the customer to sign' : investState(x), m.units(x.asset, nowWorth(x))))), { more: h`<a href="/admin/investments">All investments</a>` })}`;
  };
  const lent = (c) => card('Loans', short(loans(c.id).map((x) => line(h`<a href="/admin/loans/${x.id}">${x.plan_name}</a>`, LOAN[x.status], x.status === 'active' ? h`${usd(owed(x))} owed` : usd(x.amount || x.asked)))), { more: h`<a href="/admin/loans">All loans</a>` });
  const identity = (c, reviewer) => {
    const k = currentCase(c.id), v = k && caseValidity(k.id), waiting = hits(c.id).filter((x) => x.status === 'open').length;
    return card('Identity check', h`<p>${k ? IDENTITY[k.status] : 'Not started'}${k?.status === 'approved' && v.valid_until && (v.valid_until > now() ? `, good until ${date(v.valid_until)}` : `, but it ran out on ${date(v.valid_until)}`)}.</p>${reviewer && h`<p>${waiting ? h`<b>${waiting} possible sanctions ${waiting === 1 ? 'match needs' : 'matches need'} a decision.</b>` : screeningPassed(c.id) ? 'The sanctions lists were checked and nothing is open.' : 'The sanctions check is not finished.'}</p><p>${k && k.status !== 'draft' && h`<a href="/admin/verification/${k.id}">Open the identity check</a> `}<a href="/admin/compliance">Sanctions and payments</a></p>`}`);
  };
  const services = (c) => card('Open to them', h`<ul class="list">${Object.entries(SERVICES).filter(([s]) => s !== 'outreach').map(([s, name]) => { const o = serviceNow(s, c.country); return h`<li><div>${name}${!o.allowed && h`<br><small>${o.reason}</small>`}</div><span class="state ${o.allowed ? 'on' : 'off'}">${o.allowed ? 'Open' : 'Closed'}</span></li>`; })}</ul>`);
  const selling = (c, a) => {
    const people = all('SELECT * FROM crm_people WHERE customer_id=? ORDER BY id', c.id), mine = people.filter((p) => maySeePerson(a, p.id));
    const deals = mine.flatMap((p) => dealsOf(p.id)).filter((d) => isManager(a) || d.owner_kind !== 'person' || d.owner_id === a.id), next = mine.flatMap((p) => all("SELECT * FROM crm_meetings WHERE person_id=? AND status='booked' ORDER BY starts", p.id));
    return card('Sales', h`${mine.length ? h`${mine.map((p) => h`<p><a href="/admin/crm/people/${p.id}">Customer record of ${p.name}</a></p>`)}${deals.length > 0 && h`<ul class="list">${deals.map((d) => h`<li><span>${productName(d.line)}</span><span>${STAGES[d.stage]}</span></li>`)}</ul>`}${next.map((x) => h`<p>Meeting ${when(x.starts)}${x.topic && `: ${x.topic}`}</p>`)}` : h`<p class="empty">${people.length ? 'A colleague looks after this customer.' : 'No customer record in sales yet.'}</p>`}`);
  };
  const marketing = (c, can) => {
    const x = one('SELECT * FROM contacts WHERE email=?', c.email), off = x?.confirmed && !leftNews(c.email) ? null : suppressed('email', c.email, 'email'), runs = all('SELECT series,status FROM sales_runs WHERE email=? ORDER BY rowid DESC', c.email), seats = all('SELECT w.id,w.title,w.starts FROM sales_seats s JOIN sales_webinars w ON w.id=s.webinar_id WHERE s.email=? AND s.gone=0 ORDER BY w.starts DESC LIMIT 5', c.email), review = one('SELECT * FROM sales_reviews WHERE customer_id=?', c.id);
    return card('Marketing emails', h`<p>${off ? h`<b>They asked for no marketing.</b> ${off.reason}.` : x?.confirmed ? `Gets the newsletter since ${date(x.confirmed)}.` : 'Has not joined the newsletter.'}</p>${runs.map((r) => h`<p>${SERIES[r.series]?.name || r.series}: ${{ active: 'running', done: 'finished', stopped: 'stopped' }[r.status] || r.status}</p>`)}${can('sales') && h`${seats.map((s) => h`<p>Webinar: <a href="/admin/webinars/${s.id}">${s.title}</a>, ${date(s.starts)}</p>`)}${review && h`<p>Wrote a <a href="/admin/reviews">review</a>: ${review.rating} of 5</p>`}`}`);
  };

  const page = (req, c) => {
    const can = req.admin.can, full = can('customers'), url = `/admin/customers/${c.id}`, t = full || can('tickets') ? all('SELECT * FROM tickets WHERE customer_id=? ORDER BY id DESC', c.id) : [];
    return show(req, c.company || c.name, h`${account(c, { countries: mayCountries(req.admin) })}
${full && h`<form method="post" class="row"><button class="btn ${c.disabled ? '' : 'danger'}" name="do" value="${c.disabled ? 'enable' : 'disable'}">${c.disabled ? 'Allow log in again' : 'Block this account'}</button>${c.totp && h`<button class="btn plain" name="do" value="no2fa">Remove two-step login</button>`}</form><p class="row">${can('tickets') && h`<a href="/admin/write?to=${c.id}">Write to them</a>`}<a href="${url}/data">Download their information</a></p>`}
<div class="grid2"><div>${can('money') && money(c)}${can('loans') && lent(c)}${customerDocumentsCard(c, req.admin)}${(full || can('tickets')) && card('Tickets', table(['Reference', 'Subject', 'Status'], t.map((x) => [ref(x.id), can('tickets') ? h`<a href="/admin/tickets/${x.id}">${x.subject}</a>` : x.subject, TICKET[x.status]]), 'No tickets yet.'))}</div>
<div>${identity(c, can('kyc_review'))}${services(c)}${can('sales') && selling(c, req.admin)}${(can('contacts') || can('sales')) && marketing(c, can)}${full && card(`Notes about ${c.name}`, notesCard(ofCustomer(c), `${url}/notes`, req.admin))}${can('fraud') && fraudCard(c.id)}</div></div>
${full && h`<h2>Close this account</h2><p>Deletes the account and its messages for good. Complaints and signed documents are kept. Do this only when the customer asked and you have checked that it is them.</p><form method="post" class="form">${field('Type their email address to confirm', 'confirm', { type: 'email', attrs: 'autocomplete="off"' })}<button class="btn danger" name="do" value="close">Close and delete</button></form>`}`);
  };

  admin.get('/customers', may, (req, res) => {
    const q = `%${String(req.query.q || '').trim()}%`, list = all('SELECT * FROM customers WHERE name LIKE ? OR email LIKE ? OR company LIKE ? ORDER BY id DESC LIMIT 200', q, q, q);
    res.send(show(req, 'Customers', h`<form class="find"><input name="q" aria-label="Search customers" placeholder="Name, email or company" value="${req.query.q || ''}"><button class="btn small">Search</button></form>${table(['Name', 'Email', 'Country', 'Currency', 'Joined', 'State'], list.map((c) => [h`<a href="/admin/customers/${c.id}">${c.company || c.name}</a>`, c.email, countryName(c.country), c.currency, when(c.created), c.disabled ? 'Blocked' : c.verified ? 'Email confirmed' : 'Email not confirmed']), 'No customers found.')}`));
  });
  admin.get('/customers/:id', open, found, (req, res) => res.send(page(req, req.customer)));
  admin.get('/customers/:id/data', may, found, (req, res) => {
    const { id } = req.customer; audit(req.admin, 'Downloaded customer information', `Customer ${id}`);
    download(res, `whitmore-customer-${id}.json`, 'application/json; charset=utf-8', JSON.stringify(personalData(id), null, 2));
  });
  admin.post('/customers/:id/notes', may, found, (req, res) => { const p = ofCustomer(req.customer); if (req.body.drop) dropNote(p, req.body.drop, req.admin); else addNote(p, req.body.note, req.admin); return res.redirect(`/admin/customers/${req.customer.id}?ok=1`); });
  admin.post('/customers/:id', may, found, (req, res) => {
    const c = req.customer, { id } = c, act = req.body.do;
    if (act === 'disable' || act === 'enable') { run('UPDATE customers SET disabled=? WHERE id=?', act === 'disable' ? 1 : 0, id); endAll('customer', id); audit(req.admin, act === 'disable' ? 'Blocked customer' : 'Unblocked customer', c.email); }
    if (act === 'close') {
      if (String(req.body.confirm || '').toLowerCase().trim() !== c.email) return res.status(400).send(show(req, 'Not closed', h`<p>The address you typed is not this customer's. <a href="/admin/customers/${id}">Go back</a></p>`));
      if (hasRetainedRecords(id)) return res.status(409).send(show(req, 'Not closed', h`<p>This customer has identity or money records that must be kept. <a href="/admin/customers/${id}">Go back</a></p>`));
      closeAccount(id); audit(req.admin, 'Closed customer account', `Customer ${id}`); return res.redirect('/admin/customers?ok=1');
    }
    if (act === 'no2fa') { run('UPDATE customers SET totp=NULL WHERE id=?', id); noteEvent('twofa_removed', id); endAll('customer', id); audit(req.admin, 'Removed two-step login for customer', c.email); }
    return res.redirect(`/admin/customers/${id}?ok=1`);
  });
}
