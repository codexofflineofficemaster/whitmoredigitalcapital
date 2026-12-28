/** The public compliance and proof pages, and the admin page where the team fills them in. */
import express, { Router } from 'express';
import { h, raw, md, date } from './html.js';
import { card } from './panel.js';
import { page, hero, note, field, area, select, asset, trustMenu } from './views.js';
import { PAGES, crumbs, related } from './pages.js';
import { need, limit } from './auth.js';
import { plans } from './db.js';
import { showFile } from './verification-web.js';
import { licences, currentLicence } from './markets.js';
import { plainName } from './countries.js';
import * as p from './proof.js';

const go = (url, text) => h`<a href="${url}" rel="noopener nofollow" target="_blank">${text}</a>`;
const facts = (rows) => h`<dl class="facts">${rows.filter(([, v]) => v).map(([t, v]) => h`<div><dt>${t}</dt><dd>${v}</dd></div>`)}</dl>`;
const report = (x) => h`<p>${x.mime && h`<a class="btn" href="/proof/file/${x.id}" target="_blank">Read the report (PDF)</a> `}${x.data.url && go(x.data.url, 'See it on the firm\'s own website')}</p>`;
const month = (m) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const pct = (s) => { const n = Number(s); return `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(2)}%`; };
/** The earlier versions of a figure stay in sight, each with the reason it was replaced. */
const fixes = (x, show) => x.before.length > 0 && h`<details><summary>Corrected ${x.before.length === 1 ? 'once' : `${x.before.length} times`}</summary><ul>${x.before.map((b, i) => { const by = x.before[i + 1] || x; return h`<li>First published as ${show(b)} on ${date(b.published)}. Corrected on ${by.published ? date(by.published) : 'publishing'}: ${by.reason}</li>`; })}</ul></details>`;
const band = (title, body, tint) => h`<section class="${tint ? 'tint' : ''}"><div class="wrap band"><h2>${title}</h2>${body}</div></section>`;

const VIEW = {
  '/compliance': (d) => {
    const c = p.items('company', d)[0]?.data, lic = d ? p.items('licence', true) : p.shown('licence'), firms = p.items('partner', d);
    return h`${hero('Check who we are', 'Our company and its permissions. Look them up in the public registers and compare the details yourself.')}
${c && h`<section class="wrap band"><h2>The company</h2>${facts([['Registered name', c.registered_name], ['Registration number', c.number], ['Country', c.country], ['Registered on', c.registered && date(c.registered)], ['Registered address', c.address], ['Compliance officer', c.officer]])}${c.about && h`<div class="prose">${md(c.about)}</div>`}</section>`}
${lic.length > 0 && band('Licences and registrations', h`<p>A registration is not an approval of our plans, and it does not protect you from a loss.</p>${lic.map(({ data: l }) => h`<article class="proof"><h3>${l.regulator}</h3>${facts([['Kind', l.type], ['Number', l.number], ['Where', l.country], ['Last checked', l.checked && date(l.checked)], ['Public register', l.register_url && go(l.register_url, 'Open the entry')]])}${md(l.scope || '')}</article>`)}`, true)}
${firms.length > 0 && band('Firms we work with', firms.map(({ data: f }) => h`<article class="proof"><h3>${f.role}: ${f.firm}</h3>${md(f.does || '')}<p>${f.since && `Since ${date(f.since)}. `}${f.url && go(f.url, 'Their website')}</p></article>`))}
<section class="wrap band"><p class="note"><b>Crypto is not covered by a government scheme.</b> You could lose some or all of your money. <a href="/risk">The risks</a></p></section>${related(['/proof', '/results', '/leadership', '/custody', '/transparency'])}`;
  },
  '/proof': (d) => {
    const acc = p.chains('accounts', d).sort((a, b) => b.data.period_end.localeCompare(a.data.period_end)), res = p.chains('reserves', d).sort((a, b) => b.data.date.localeCompare(a.data.date));
    return h`${hero('Accounts and reserves', 'What we hold, what we owe to customers, and what an outside firm found when it checked.')}
${res.length > 0 && h`<section class="wrap band"><h2>Proof of reserves</h2><p>A proof of reserves shows one day. It does not show other debts, or what happened the day after. <a href="/learn/proof-of-reserves">What it can and cannot tell you</a></p>${res.map((x) => h`<article class="proof"><h3>${x.data.date && date(x.data.date)}, checked by ${x.data.firm}</h3><div class="scroll"><table class="wide"><thead><tr><th>Coin</th><th>Held</th><th>Owed to customers</th><th>Held for each 100 owed</th></tr></thead><tbody>${p.reserveLines(x.data.lines).map((l) => { const c = p.cover(l); return h`<tr><td>${l.coin}</td><td data-name="Held">${l.held}</td><td data-name="Owed to customers">${l.owed}</td><td data-name="Held for each 100 owed">${c ? h`${c.text.replace('%', '')}${c.short && h` <b class="loss">Less than owed</b>`}` : 'Nothing owed'}</td></tr>`; })}</tbody></table></div>${md(x.data.method || '')}${report(x)}${fixes(x, (b) => p.reserveLines(b.data.lines).map((l) => `${l.coin}: ${l.held} held, ${l.owed} owed`).join('; '))}</article>`)}</section>`}
${acc.length > 0 && band('Audited accounts', acc.map((x) => h`<article class="proof"><h3>Year to ${x.data.period_end && date(x.data.period_end)}</h3>${facts([['Auditor', x.data.auditor], ['Opinion', x.data.opinion], ['Signed', x.data.signed && date(x.data.signed)]])}${md(x.data.summary || '')}${report(x)}${fixes(x, (b) => `"${b.data.opinion}" by ${b.data.auditor}`)}</article>`), true)}${related(['/compliance', '/results', '/custody', '/risk'])}`;
  },
  '/results': (d) => {
    const every = p.chains('result', d).filter((x) => x.data.plan && x.data.month && Number(x.data.start) > 0 && x.data.change && x.data.costs), slugs = plans('invest', true).map((x) => x.slug).filter((s) => every.some((x) => x.data.plan === s));
    return h`${hero('Monthly results, after fees', 'Every month of every plan, up or down. Everyone in a plan gets the same percentage.')}
<section class="wrap band"><p class="note warn"><b>Past results do not tell you what comes next.</b> A plan can lose money, and you could lose some or all of yours. <a href="/risk">The risks</a> and <a href="/fees">every fee</a></p></section>
${slugs.map((slug, i) => {
    const got = new Map(every.filter((x) => x.data.plan === slug).map((x) => [x.data.month, x])), keys = [...got.keys()].sort(), list = [];
    // A month that is missing between two published ones is shown as missing, so a bad month cannot be left out quietly.
    for (let m = keys[0]; m <= keys.at(-1);) { list.push(m); const [y, n] = m.split('-').map(Number); m = n === 12 ? `${y + 1}-01` : `${y}-${String(n + 1).padStart(2, '0')}`; }
    const nets = keys.map((k) => Number(p.figures(got.get(k).data).net)), complete = list.length === keys.length, total = (nets.reduce((a, n) => a * (1 + n / 100), 1) - 1) * 100;
    return band(p.planName(slug), h`${facts([['Months published', String(keys.length)], ['Months with a loss', String(nets.filter((n) => n < 0).length)], ['Worst month', pct(Math.min(...nets))], ['Best month', pct(Math.max(...nets))], ['All months together', complete ? pct(total) : 'Not shown, because a month is missing']])}<div class="scroll"><table class="wide"><thead><tr><th>Month</th><th>Before fees</th><th>Fees and costs</th><th>After fees</th></tr></thead><tbody>${list.reverse().map((m) => { const x = got.get(m); if (!x) return h`<tr><td>${month(m)}</td><td colspan="3">Not published</td></tr>`; const f = p.figures(x.data); return h`<tr><td>${month(m)}${x.data.note && h`<br><small>${x.data.note}</small>`}${fixes(x, (b) => `${pct(p.figures(b.data).net)} after fees`)}</td><td data-name="Before fees">${pct(f.gross)}</td><td data-name="Fees and costs">${pct(f.fees).replace('+', '')}</td><td data-name="After fees"><b class="${Number(f.net) < 0 ? 'loss' : ''}">${pct(f.net)}</b></td></tr>`; })}</tbody></table></div>`, i % 2);
  })}
<section class="wrap band prose"><h2>How the sum is done</h2><p>We take what the plan earned or lost in the month, less fees and costs, and divide it by the value of the plan at the start of the month. A figure that turns out to be wrong stays here, with the correction beside it.</p></section>${related(['/how-returns-are-earned', '/learn/reading-a-monthly-result', '/fees', '/risk'])}`;
  },
  '/leadership': (d) => {
    const l = p.items('leader', d).sort((a, b) => Number(a.data.pos || 99) - Number(b.data.pos || 99));
    return h`${hero('The people who run Whitmore', 'Real names and real backgrounds. Look them up before you trust us.')}<section class="wrap band leaders">${l.map((x) => h`<article>${x.mime && h`<img src="/proof/file/${x.id}?v=${x.bytes}" alt="${x.data.name}" width="320" height="320" loading="lazy">`}<h2>${x.data.name}</h2><p class="role">${x.data.role}</p>${md(x.data.bio || '')}${x.data.url && h`<p>${go(x.data.url, 'Public profile')}</p>`}</article>`)}</section>${related(['/about', '/compliance', '/contact'])}`;
  },
};

/** Puts the live pages in the site map, the search, the menu and the text for AI tools, and takes the others out. */
export function syncProof() {
  const live = Object.keys(p.PAGE).filter(p.pageLive);
  for (const path of Object.keys(p.PAGE)) { if (live.includes(path)) PAGES.set(path, { title: p.PAGE[path].title, desc: p.PAGE[path].desc, body: () => VIEW[path](false) }); else PAGES.delete(path); }
  trustMenu(live.map((path) => [path, p.PAGE[path].title, p.PAGE[path].menu]));
}
export const proofPages = Router();
const render = (req, path, drafts) => page(req, { title: p.PAGE[path].title, desc: p.PAGE[path].desc, index: !drafts, schema: [crumbs(['Home', '/'], [p.PAGE[path].title, path])], body: VIEW[path](drafts) });
for (const path of Object.keys(p.PAGE)) proofPages.get(path, (req, res, next) => (p.pageLive(path) ? res.send(render(req, path, false)) : next()));
proofPages.get('/proof/file/:id', (req, res, next) => {
  const x = p.item(req.params.id), staff = req.admin?.can('proof');
  if (!x?.mime || !(staff || (p.proofOn() && x.status === 'published'))) return next();
  return showFile(res, p.file(x.id), `whitmore-${x.kind}-${x.id}`, staff ? 'no-store' : 'public, max-age=3600');
});

export function proofAdmin(admin, show) {
  const url = '/admin/proof', may = need('proof'), slow = limit('proof', 200, 60, (r) => r.admin.id);
  const input = ([k, label, type, o = {}], d) => {
    // A draft may have gaps, so the browser never insists. The form says which boxes can stay empty when it is published.
    const opt = { ...o, value: d[k], optional: true, hint: o.optional ? `Optional. ${o.hint || ''}`.trim() : o.hint };
    if (type === 'choice') return select(label, k, [['', 'Choose'], ...o.of.map((x) => [x, x])], d[k], o.hint);
    if (type === 'plan') return select(label, k, [['', 'Choose'], ...plans('invest', true).map((x) => [x.slug, x.name])], d[k], o.hint);
    if (type === 'licence') return h`${select(label, k, [['', 'Choose'], ...licences().filter((l) => l.state === 'active').map((l) => [l.id, `${plainName(l.country)}${l.region && `, ${l.region}`}: ${l.regulator}, ${l.number}`])], currentLicence(d[k])?.id ?? '', o.hint)}<p class="fine">Not in the list? A licence is added once, under <a href="/admin/licences">Licences</a>.</p>`;
    if (type === 'long' || type === 'lines') return area(label, k, d[k] ?? '', { rows: type === 'lines' ? 5 : 4, ...opt });
    return field(label, k, { ...opt, type: type === 'date' ? 'date' : type === 'url' ? 'url' : 'text', attrs: `maxlength="300"${type === 'money' ? ' inputmode="decimal"' : ''}` });
  };
  const button = (id, action, label, cls = 'plain') => h`<form method="post" action="${url}/item/${id}/${action}"><button class="btn small ${cls}">${label}</button></form>`;
  const CONFIRM = { licence: 'I opened the public register today and every detail matches', accounts: 'These figures come from the signed report', reserves: 'These figures come from the outside firm\'s report', result: 'These figures come from the plan\'s real records, and are final for the month', leader: 'This person agreed to appear, and every fact can be checked', partner: 'There is a signed agreement with this firm', company: 'The details match the public company register' };
  const edit = (kind, x, sent) => {
    const k = p.PROOF[kind], d = sent || x?.data || {}, locked = x?.status === 'published' && k.locked;
    if (locked) return h`${facts(k.fields.filter(([f]) => f !== 'lines').map(([f, label]) => [label, x.data[f]]))}${kind === 'result' && facts([['After fees', pct(p.figures(x.data).net)]])}<p>Published ${date(x.published)}. It cannot be changed or deleted.</p>${button(x.id, 'correct', 'Add a correction')}`;
    return h`<form method="post" action="${url}/save/${kind}" class="form"><input type="hidden" name="id" value="${x?.id || ''}">${k.fields.map((f) => input(f, d))}${x?.corrects && field('Why this is corrected. Shown on the website', 'reason', { value: sent?.reason ?? x.reason, attrs: 'maxlength="500"' })}<button class="btn">${x?.status === 'published' ? 'Save on the website' : 'Save draft'}</button></form>
${x && k.file && h`<form class="form" data-evidence-upload data-max="15" method="post" action="${url}/item/${x.id}/file"><label>${k.file === 'photo' ? 'Photo, JPEG or PNG' : 'The full report, PDF'}${x.mime && h`<small>Uploaded. <a href="/proof/file/${x.id}" target="_blank">See it</a></small>`}<input type="file" required accept="${k.file === 'photo' ? 'image/jpeg,image/png' : 'application/pdf'}"></label><button class="btn small plain">${x.mime ? 'Replace' : 'Upload'}</button><p role="status"></p></form>`}
${x?.status === 'draft' && h`<form method="post" action="${url}/item/${x.id}/publish" class="form"><label class="check"><input type="checkbox" name="checked" value="1" required> <span>${CONFIRM[kind]}</span></label><button class="btn">Publish${k.locked ? '. It cannot be changed afterwards' : ''}</button></form>${button(x.id, 'delete', 'Delete this draft')}`}${x?.status === 'published' && button(x.id, 'unpublish', 'Take it off the website')}`;
  };
  const screen = (req, msg = '', sent = null) => {
    const on = p.proofOn(), at = Number(sent?.id || req.query.open) || 0;
    return show(req, 'Compliance and proof pages', h`${card('', h`<div class="row"><div><b>${on ? 'These pages are on.' : 'These pages are off.'}</b><p>${on ? 'Each page appears on the website by itself once you publish something on it.' : 'Visitors cannot see any of them. Nothing is lost.'} This button does not change the identity and sanctions checks, which always stay on.</p></div><form method="post" action="${url}/switch"><button class="btn ${on ? 'danger' : ''}" name="on" value="${on ? 0 : 1}">${on ? 'Turn all of them off' : 'Turn them on'}</button></form></div>
<ul class="list">${Object.entries(p.PAGE).map(([path, x]) => h`<li><div><b>${x.title}</b><br><small>${p.pageLive(path) ? h`On the website: <a href="${path}">${path}</a>` : on ? 'Not on the website: nothing is published on it yet' : 'Off'}</small></div><a href="${url}/preview${path}" target="_blank">Preview with drafts</a></li>`)}</ul>`)}
${Object.entries(p.PROOF).map(([kind, k]) => { const list = p.items(kind, true).reverse(), fresh = sent?.kind === kind && !sent.id; return h`<h2>${k.name}</h2>${list.map((x) => h`<details class="edit" ${raw(x.id === at || (k.single && sent?.kind === kind) ? 'open' : '')}><summary><b>${k.title(x.data) || 'No name yet'}</b> <span class="tag">${x.status === 'published' ? (x.data.inForce === false ? 'Hidden, the licence is not in force' : 'On the website') : x.corrects ? 'Correction, draft' : 'Draft'}</span></summary>${edit(kind, x, x.id === at || (k.single && sent?.kind === kind) ? sent?.body : null)}</details>`)}${!(k.single && list.length) && h`<details class="edit" data-new ${raw(fresh ? 'open' : '')}><summary>Add ${k.one}</summary>${edit(kind, null, fresh ? sent.body : null)}</details>`}`; })}<script type="module" src="${asset('verification.js')}"></script>`, msg);
  };
  const act = (work) => (req, res) => { try { const id = work(req); syncProof(); res.redirect(303, `${url}?ok=1${id ? `&open=${id}` : ''}`); } catch (e) { if (!e.status) throw e; res.status(e.status).send(screen(req, note('bad', e.message), { id: Number(req.body.id || req.params.id) || 0, kind: req.params.kind, body: req.params.kind ? req.body : null })); } };
  admin.get('/proof', may, (req, res) => res.send(screen(req)));
  admin.get('/proof/preview/:page', may, (req, res, next) => { const path = `/${req.params.page}`; return Object.hasOwn(VIEW, path) ? res.send(render(req, path, true)) : next(); });
  admin.post('/proof/switch', may, act((r) => { p.setProof(r.admin, r.body.on === '1'); }));
  admin.post('/proof/save/:kind', may, slow, act((r) => p.save(r.admin, r.params.kind, Number(r.body.id) || 0, r.body)));
  admin.post('/proof/item/:id/file', may, slow, express.raw({ type: 'application/octet-stream', limit: '15mb' }), (req, res) => { try { p.attach(req.admin, req.params.id, req.body); syncProof(); res.json({ ok: true }); } catch (e) { if (!e.status) throw e; res.status(e.status).json({ error: e.message }); } });
  const DO = { publish: (r) => { p.publish(r.admin, r.params.id, r.body.checked); return Number(r.params.id); }, unpublish: (r) => { p.unpublish(r.admin, r.params.id); return Number(r.params.id); }, correct: (r) => p.correct(r.admin, r.params.id), delete: (r) => { p.remove(r.admin, r.params.id); } };
  for (const [name, work] of Object.entries(DO)) admin.post(`/proof/item/:id/${name}`, may, slow, act(work));
}
syncProof();
