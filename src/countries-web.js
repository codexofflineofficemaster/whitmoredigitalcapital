/**
 * Admin, Countries: everything about one country in one place. Whether people can register, the ban, the licences, which services are open,
 * the legal approvals for outreach, and the text of its page. Each part is still kept once, in the module that owns it.
 */
import { h, raw, date } from './html.js';
import { field, area, select, note } from './views.js';
import { all, one, run, now, setting, setSetting, audit } from './db.js';
import { need } from './auth.js';
import { card } from './panel.js';
import { checkOthers } from './claims.js';
import { REGIONS } from './defaults.js';
import { rulesFor } from './knowledge.js';
import { STANCES, RULES, plainName, slugOf } from './countries.js';
import { DRAFTS } from './country-drafts.js';
import * as M from './markets.js';
import { serviceNow } from './go-live.js';
import { rules as approvals, productName, CHANNELS } from './approvals.js';

const WHO = ['content', 'settings', 'rules'], today = () => now().slice(0, 10), clean = (s, n) => String(s || '').replace(/\r/g, '').trim().slice(0, n);
export const mayCountries = (a) => WHO.some((p) => a.can(p));
/** The pages that belong together, for whoever may open them. */
export const countryTabs = (req, on) => h`<nav class="seg crm-tabs" aria-label="Countries">${[['/admin/countries', 'All countries', mayCountries(req.admin)], ['/admin/licences', 'Licences', req.admin.can('rules')], ['/admin/bans', 'Banned countries', req.admin.can('super')], ['/admin/go-live', 'Go live', req.admin.can('super')]].filter(([, , ok]) => ok).map(([u, t]) => h`<a href="${u}" ${raw(u === on ? 'aria-current="page"' : '')}>${t}</a>`)}</nav>`;
const closed = () => setting('countries_off').split(',').filter(Boolean);
/** A text for the page that waits until a person has read its sources. The website never uses it. */
const draftOf = (c, r = rulesFor(c)) => (r ? null : DRAFTS[c]);
/** banned, closed or open: whether someone there can make an account. */
const joining = (c, off = closed()) => (M.excluded(c) ? 'Banned' : off.includes(c) ? 'Closed' : 'Open');
/** One country changes. The rest of the list stays as it is. */
function setJoining(c, open, admin) { setSetting('countries_off', [...closed().filter((x) => x !== c), ...(open ? [] : [c])].join(',')); audit(admin, open ? 'Opened registration in a country' : 'Closed registration in a country', plainName(c)); }

export function countriesAdmin(admin, { show, table, stopped }) {
  const see = (req, res, next) => (mayCountries(req.admin) ? next() : need('content')(req, res, next)), listed = (c) => M.COUNTRIES.includes(c);
  const pageState = (c, r) => (closed().includes(c) ? 'No page, because registration is closed' : !r ? (DRAFTS[c] ? 'Draft waiting for review, not on the website' : 'Page only, not in search engines') : r.stance === 'barred' ? 'Page with a warning, not in search engines' : 'In search engines');
  const services = (c) => Object.entries(M.SERVICES).map(([s, name]) => ({ s, name, ...serviceNow(s, c) }));

  const list = (req, msg) => {
    const off = closed(), q = String(req.query.q || '').trim().toLowerCase(), every = M.COUNTRIES.map((c) => [plainName(c), c, rulesFor(c)]).sort((a, b) => a[0].localeCompare(b[0])), odd = every.filter(([, c, r]) => r && (r.stance === 'barred') !== M.excluded(c)), waiting = every.filter(([, c, r]) => draftOf(c, r)), warned = waiting.filter(([, c]) => DRAFTS[c].stance === 'barred' && !M.excluded(c)), rows = every.filter(([n]) => n.toLowerCase().includes(q));
    const licensed = Map.groupBy(M.licences().filter((l) => l.state === 'active'), (l) => l.country), live = Map.groupBy(all('SELECT country FROM market_services'), (x) => x.country);
    return show(req, 'Countries', h`${countryTabs(req, '/admin/countries')}${odd.length > 0 && h`<div class="note warn"><p><b>The page and the list of banned countries say different things for:</b> ${odd.map(([n]) => n).join(', ')}. Open the country and change its text, or the ban under Banned countries.</p></div>`}${waiting.length > 0 && h`<div class="note"><p><b>${waiting.length} drafts wait for review.</b> Open a country, read its sources and the points nobody could confirm, and save it. Until then its page says that the rules have not been checked.</p>${warned.length > 0 && h`<p>These drafts found that crypto services are banned or not permitted, but the countries are not on the list of <a href="/admin/bans">banned countries</a>: ${warned.map(([n]) => n).join(', ')}.</p>`}</div>`}
<p>Open a country to see everything about it. A service opens there only when the country is not banned, a licence is recorded, and a super admin pressed Go live.</p><form class="find"><input name="q" aria-label="Search countries" placeholder="Name of the country" value="${req.query.q || ''}"><button class="btn small">Search</button></form>
${table(['Country', 'New accounts', 'Licences', 'Open services', 'Rules on its page', 'In search engines'], rows.map(([n, c, r]) => [h`<a href="/admin/countries/${c}">${n}</a>`, joining(c, off), licensed.get(c)?.length || 'None', live.has(c) ? services(c).filter((x) => x.allowed).map((x) => x.name).join(', ') || 'None' : 'None', r ? h`${STANCES[r.stance]}<br><small>Checked ${date(r.checked)}</small>` : DRAFTS[c] ? h`Draft<br><small>${STANCES[DRAFTS[c].stance]}</small>` : 'Not written yet', !off.includes(c) && r && r.stance !== 'barred' ? 'Yes' : 'No']), 'No country has that name.')}
<p class="fine">A page is offered to search engines once its local rules are written down with a source, because pages that say the same thing about every country count against a website.</p>
${req.admin.can('settings') && card('Open or close many at once', h`<p>Tick the countries where people can make an account. Countries that are not on this list cannot be added here. A banned country stays closed.</p><form method="post" action="/admin/countries" class="form">${Object.entries(REGIONS).map(([r, l]) => h`<details class="edit"><summary><b>${r}</b> ${l.filter((c) => joining(c, off) === 'Open').length} of ${l.length} open</summary><div class="checks">${l.map((c) => [plainName(c), c]).sort((a, b) => a[0].localeCompare(b[0])).map(([n, c]) => h`<label class="check"><input type="checkbox" name="on" value="${c}" ${raw(M.excluded(c) ? 'disabled' : off.includes(c) ? '' : 'checked')}> <span>${n}${M.excluded(c) && ' (banned)'}</span></label>`)}</div></details>`)}<button class="btn">Save countries</button></form>`)}`, msg);
  };
  admin.get('/countries', see, (req, res) => res.send(list(req)));
  admin.post('/countries', need('settings'), (req, res) => {
    const on = [req.body.on || []].flat(), was = closed();
    setSetting('countries_off', M.COUNTRIES.filter((c) => (M.excluded(c) ? was.includes(c) : !on.includes(c))).join(',')); audit(req.admin, 'Changed the countries where people can register', closed().map(plainName).join(', ') || 'All open'); res.redirect('/admin/countries?ok=1');
  });

  const country = (req, c, v, msg) => {
    const can = req.admin.can, state = joining(c), own = M.licences().filter((l) => l.country === c), at = today(), rules = approvals().filter((r) => ['confirmed', 'recorded'].includes(r.state) && r.countries.includes(c)), people = one('SELECT count(*) n FROM customers WHERE country=?', c).n, url = `/admin/countries/${c}`;
    return show(req, plainName(c), h`${countryTabs(req, '')}<div class="grid2"><div>
${card('New accounts', h`<p><span class="state ${state === 'Open' ? 'on' : 'off'}">${state}</span> ${people} ${people === 1 ? 'customer lives' : 'customers live'} here.</p>${state === 'Banned' ? h`<p>The services are banned here, so nobody can register.${can('super') && h` <a href="/admin/bans?country=${c}">The ban and its reason</a>`}</p>` : h`${can('settings') && h`<form method="post" action="${url}/joining"><button class="btn small ${state === 'Open' ? 'danger' : ''}" name="open" value="${state === 'Open' ? 0 : 1}">${state === 'Open' ? 'Close registration here' : 'Open registration here'}</button></form>`}${can('super') && h`<p><a href="/admin/bans?country=${c}">Ban this country</a></p>`}`}<p class="fine">Closing a country never changes what existing customers there can do with their money.</p>`)}
${card('Services', h`<ul class="list">${services(c).map((x) => h`<li><div><b>${x.name}</b>${!x.allowed && h`<br><small>${x.reason}</small>`}</div><span class="state ${x.allowed ? 'on' : 'off'}">${x.allowed ? 'Open' : 'Closed'}</span></li>`)}</ul>${can('super') && h`<p><a href="/admin/go-live">Go live</a></p>`}`)}</div>
<div>${card('Licences', h`${own.length ? h`<ul class="list">${own.map((l) => h`<li><div><b>${l.regulator}</b><br><small>${l.number}. ${l.services.map((s) => M.SERVICES[s]).join(', ')}</small></div><span>${l.state === 'active' ? (l.expires && l.expires < at ? 'Ran out' : l.expires ? `Until ${date(l.expires)}` : 'No expiry') : 'Ended'}</span></li>`)}</ul>` : h`<p class="empty">None is recorded.</p>`}${can('rules') && h`<p><a href="/admin/licences?country=${c}">Add or change a licence</a></p>`}`)}
${can('rules') && card('Legal approvals for outreach', h`${rules.length ? h`<ul class="list">${rules.map((r) => h`<li><div><b>${r.effect === 'block' ? 'Blocked' : productName(r.product)}</b><br><small>${r.channels.map((k) => CHANNELS[k]).filter(Boolean).join(', ')}</small></div><span>${r.state === 'recorded' ? 'Waits for a second person' : r.valid_to && r.valid_to < at ? 'Ran out' : r.valid_to ? `Until ${date(r.valid_to)}` : 'No end'}</span></li>`)}</ul>` : h`<p class="empty">None, so nobody here can be written to first.</p>`}<p><a href="/admin/approvals">Legal approvals</a></p>`)}</div></div>
${card('Its page on the website', h`<p>${pageState(c, rulesFor(c))}. ${!closed().includes(c) && h`<a href="/countries/${slugOf(c)}">View on the site</a>`}</p>${draftOf(c) && h`<div class="note warn"><p><b>This is a draft from ${date(DRAFTS[c].checked)}. It is not on the website.</b> Read the sources and correct the text. Saving puts it on the page.</p><h3>Not confirmed</h3><ul>${DRAFTS[c].unsure.map((x) => h`<li>${x}</li>`)}</ul></div>`}${can('content') && h`<form method="post" action="${url}" class="form">${select('Position on crypto services', 'stance', Object.entries(STANCES), v.stance)}${field('Regulator', 'regulator', { value: v.regulator, attrs: 'maxlength="160"' })}${area('The rules', 'rules', v.rules || '', { rows: 10, hint: 'What the law says about crypto companies there. Do not say that Whitmore has a licence.' })}${area('Sources, one per line', 'sources', Array.isArray(v.sources) ? v.sources.map((s) => s.join(' | ')).join('\n') : v.sources || '', { rows: 4, hint: 'Name, a bar, then the address. Central bank notice | https://...' })}<label class="check"><input type="checkbox" name="read" value="1" required> <span>I have read these sources today, and they say this</span></label><div class="row"><button class="btn" name="do" value="save">Save</button></div></form>${v.own && h`<form method="post" action="${url}" class="form"><button class="btn plain" name="do" value="reset">${RULES[c] ? 'Go back to the text the site came with' : 'Remove these rules'}</button></form>`}`}`)}`, msg, h`<a class="btn plain" href="/admin/countries">All countries</a>`);
  };
  admin.get('/countries/:code', see, (req, res) => (listed(req.params.code) ? res.send(country(req, req.params.code, rulesFor(req.params.code) || DRAFTS[req.params.code] || {})) : res.redirect('/admin/countries')));
  admin.post('/countries/:code/joining', need('settings'), (req, res) => { const c = req.params.code; if (!listed(c)) return res.redirect('/admin/countries'); if (!M.excluded(c)) setJoining(c, req.body.open === '1', req.admin); return res.redirect(`/admin/countries/${c}?ok=1`); });
  admin.post('/countries/:code', need('content'), (req, res) => {
    const c = req.params.code, b = req.body; if (!listed(c)) return res.redirect('/admin/countries');
    if (b.do === 'reset') { run('DELETE FROM country_notes WHERE code=?', c); audit(req.admin, 'Reset the rules of a country', plainName(c)); return res.redirect(`/admin/countries/${c}?ok=1`); }
    const v = { stance: b.stance, regulator: clean(b.regulator, 160), rules: clean(b.rules, 6000), sources: clean(b.sources, 2000), own: !!one('SELECT 1 FROM country_notes WHERE code=?', c) }, fail = (m) => res.status(400).send(country(req, c, v, m));
    if (!Object.hasOwn(STANCES, v.stance) || !v.regulator || !v.rules) return fail(note('bad', 'Add the position, the regulator and the rules.'));
    const lines = v.sources.split('\n').filter((l) => l.trim());
    if (!lines.length || !lines.every((l) => /^[^|]+\|\s*https:\/\/\S+$/.test(l.trim()))) return fail(note('bad', 'Add at least one source, written as: name | https://address'));
    if (b.read !== '1') return fail(note('bad', 'Confirm that you have read the sources.'));
    const bad = checkOthers(v.regulator, v.rules); if (bad.length) return fail(stopped(bad));
    run('INSERT INTO country_notes VALUES(?,?,?,?,?,?) ON CONFLICT(code) DO UPDATE SET stance=excluded.stance,regulator=excluded.regulator,rules=excluded.rules,sources=excluded.sources,checked=excluded.checked', c, v.stance, v.regulator, v.rules, lines.join('\n'), today());
    audit(req.admin, 'Changed the rules of a country', plainName(c)); return res.redirect(`/admin/countries/${c}?ok=1`);
  });
}
