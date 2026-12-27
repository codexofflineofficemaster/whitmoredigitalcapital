/** Admin pages for being found: questions, countries, authors and reviewers, and the monthly report on Google and AI tools. */
import { excluded } from './markets.js';
import { h, date, when } from './html.js';
import { field, area, select, note } from './views.js';
import { all, one, run, now, setting, setSetting, audit } from './db.js';
import { need, limit } from './auth.js';
import { checkClaims, checkOthers } from './claims.js';
import { REGIONS, PROVIDERS } from './defaults.js';
import { TOPICS } from './guides.js';
import { csv, download } from './admin-more.js';
import { rulesFor } from './knowledge.js';
import { STANCES, RULES, plainName, slugOf } from './countries.js';
import { DRAFTS } from './country-drafts.js';
import * as T from './tracking.js';

const today = () => now().slice(0, 10), clean = (s, n) => String(s || '').replace(/\r/g, '').trim().slice(0, n);
const slugFrom = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
const unique = (table, s) => { let out = s, i = 2; while (one(`SELECT 1 FROM ${table} WHERE slug=?`, out)) out = `${s}-${i++}`; return out; };

// ---- Who wrote a page and who checked it. Used by articles and by questions.
export function creditFields(a) {
  const list = all('SELECT id,name,title,visible FROM writers ORDER BY name');
  if (!list.length) return h`<p class="fine">No author or reviewer is shown. Add real people under <a href="/admin/authors">Authors and reviewers</a>, and you can choose them here.</p>`;
  const pick = [['', 'Nobody'], ...list.map((w) => [w.id, `${w.name}, ${w.title}${w.visible ? '' : ' (hidden)'}`])];
  return h`<fieldset class="panel"><legend>Who wrote it and who checked it</legend>${select('Author', 'author_id', pick, a.author_id ?? '')}${select('Reviewer', 'reviewer_id', pick, a.reviewer_id ?? '', 'Someone other than the author.')}<label class="check"><input type="checkbox" name="checked" value="1"> <span>The reviewer has read this exact text and approved it today</span></label><p class="fine">${a.reviewed ? `Shown as checked on ${date(a.reviewed)}. Changing the text removes this until it is checked again.` : 'The reviewer is shown on the website only after you tick this.'}</p></fieldset>`;
}
/** was and is: the text before and after. A check counts only for the text that was read, so a change removes it. */
export function readCredit(b, old, was, is) {
  const id = (v) => (one('SELECT id FROM writers WHERE id=?', Number(v) || 0)?.id ?? null), same = (x) => x.map((s) => clean(s, 1e6)).join('\n');
  // Forms without these boxes keep what was saved.
  const author_id = 'author_id' in b ? id(b.author_id) : old?.author_id ?? null, reviewer_id = 'reviewer_id' in b ? id(b.reviewer_id) : old?.reviewer_id ?? null;
  const out = { author_id, reviewer_id, reviewed: old?.reviewed && old.reviewer_id === reviewer_id && same(was) === same(is) ? old.reviewed : null };
  if (author_id && author_id === reviewer_id) return { ...out, error: 'The reviewer has to be a different person from the author.' };
  if (b.checked === '1') { if (!reviewer_id) return { ...out, error: 'Choose the reviewer who approved the text.' }; out.reviewed = today(); }
  return out;
}

export function searchAdmin(admin, { show, table, stopped }) {
  const may = need('content');
  // ---- Authors and reviewers
  const person = (w = {}, open = false) => h`<details class="edit" ${open ? 'open' : ''}><summary><b>${w.id ? w.name : 'Add a person'}</b> ${w.id ? `${w.title}${w.visible ? '' : ', hidden'}` : ''}</summary><form method="post" action="/admin/authors" class="form"><input type="hidden" name="id" value="${w.id || ''}">${field('Full name', 'name', { value: w.name, attrs: 'maxlength="80"' })}${field('Job title', 'title', { value: w.title, attrs: 'maxlength="120" placeholder="For example, chartered accountant"' })}${area('Qualifications, one per line', 'qualifications', w.qualifications || '', { rows: 3, hint: 'Only what they can prove, with the body that gave it and the year.' })}${area('About them', 'about', w.about || '', { rows: 5, hint: 'Two or three sentences on their experience with this subject.' })}${area('Public profiles, one address per line', 'links', w.links || '', { rows: 2, optional: true, hint: 'LinkedIn, or their entry in a professional register. https:// only.' })}<label class="check"><input type="checkbox" name="real" value="1" required> <span>This is a real person who agreed to be named here, and I have seen proof of these qualifications</span></label>${w.id && select('Shown on the website', 'visible', [[1, 'Yes'], [0, 'No']], w.visible)}<div class="row"><button class="btn" name="do" value="save">Save</button>${w.slug && w.visible === 1 && h`<a href="/authors/${w.slug}">View on the site</a>`}</div></form>${w.id && h`<form method="post" action="/admin/authors" class="form"><input type="hidden" name="id" value="${w.id}"><button class="btn danger small" name="do" value="delete">Remove this person from every page</button></form>`}</details>`;
  const authors = (req, msg, v) => show(req, 'Authors and reviewers', h`<p>Search engines and AI tools trust pages about money more when a named, qualified person stands behind them. Add only real people. Nobody is shown until you choose them on an article or a question.</p>${v && person(v, true)}${all('SELECT * FROM writers ORDER BY name').filter((w) => w.id !== v?.id).map((w) => person(w))}${!v && person()}`, msg);
  admin.get('/authors', may, (req, res) => res.send(authors(req)));
  admin.post('/authors', may, (req, res) => {
    const b = req.body, old = one('SELECT * FROM writers WHERE id=?', Number(b.id) || 0);
    if (b.do === 'delete') {
      if (old) { for (const t of ['articles', 'answers']) { run(`UPDATE ${t} SET author_id=NULL WHERE author_id=?`, old.id); run(`UPDATE ${t} SET reviewer_id=NULL,reviewed=NULL WHERE reviewer_id=?`, old.id); } run('DELETE FROM writers WHERE id=?', old.id); audit(req.admin, 'Removed an author or reviewer', old.name); }
      return res.redirect('/admin/authors?gone=1');
    }
    const w = { id: old?.id, slug: old?.slug, name: clean(b.name, 80), title: clean(b.title, 120), qualifications: clean(b.qualifications, 1000), about: clean(b.about, 3000), links: clean(b.links, 1000), visible: old && b.visible === '0' ? 0 : 1 };
    const fail = (m) => res.status(400).send(authors(req, m, w));
    if (!w.name || !w.title || !w.qualifications || !w.about) return fail(note('bad', 'Add the name, job title, qualifications and a few words about them.'));
    if (b.real !== '1') return fail(note('bad', 'Confirm that this is a real person who agreed, and that you have seen proof of the qualifications.'));
    if (w.links.split('\n').some((x) => x.trim() && !/^https:\/\/[^\s/]+\.\S+$/.test(x.trim()))) return fail(note('bad', 'Profile addresses must start with https://, one on each line.'));
    const bad = checkOthers(w.title, w.qualifications, w.about); if (bad.length) return fail(stopped(bad));
    if (old) run('UPDATE writers SET name=?,title=?,qualifications=?,about=?,links=?,visible=?,confirmed=? WHERE id=?', w.name, w.title, w.qualifications, w.about, w.links, w.visible, today(), old.id);
    else run('INSERT INTO writers(slug,name,title,qualifications,about,links,confirmed) VALUES(?,?,?,?,?,?,?)', unique('writers', slugFrom(w.name) || 'author'), w.name, w.title, w.qualifications, w.about, w.links, today());
    audit(req.admin, old ? 'Changed an author or reviewer' : 'Added an author or reviewer', `${w.name}. Confirmed as real and qualified.`); res.redirect('/admin/authors?ok=1');
  });

  // ---- Questions
  const form = (req, a, msg) => show(req, a.id ? 'Edit question' : 'New question', h`<form method="post" action="/admin/answers/${a.id || 'new'}" class="form">${field('Question', 'question', { value: a.question, attrs: 'maxlength="140"', hint: 'The way a person would type or say it.' })}${area('Short answer', 'short', a.short || '', { rows: 3, hint: 'Two or three sentences, 20 to 60 words, that answer the question without the rest of the page. This is the part that AI tools and Google quote.' })}${select('Topic', 'topic', TOPICS.map((t) => [t, t]), a.topic)}${area('Full explanation', 'body', a.body || '', { rows: 20 })}${field('Read next', 'related', { value: a.related, optional: true, hint: 'Addresses on this website, with commas between them. For example /loans, /learn/margin-calls', attrs: 'maxlength="300"' })}${creditFields(a)}<div class="row"><button class="btn" name="status" value="published">Publish</button><button class="btn plain" name="status" value="draft">${a.status === 'published' ? 'Unpublish and save' : 'Save draft'}</button>${a.status === 'published' && a.slug && h`<a href="/answers/${a.slug}">View on the site</a>`}</div></form>`, msg);
  admin.get('/answers', may, (req, res) => res.send(show(req, 'Questions', h`<p>Each question has a page of its own that starts with a short answer. The page address never changes, so that links to it keep working.</p><p><a class="btn small" href="/admin/answers/new">Write a question</a></p>${table(['Question', 'Topic', 'State', 'Checked by', 'Updated'], all('SELECT a.*,w.name AS checker FROM answers a LEFT JOIN writers w ON w.id=a.reviewer_id AND a.reviewed IS NOT NULL ORDER BY a.updated DESC,a.id').map((a) => [h`<a href="/admin/answers/${a.id}">${a.question}</a>`, a.topic, a.status === 'published' ? 'Published' : 'Draft', a.checker || 'Nobody yet', when(a.updated)]), 'No questions yet.')}`)));
  admin.get('/answers/:id', may, (req, res) => { const a = req.params.id === 'new' ? {} : one('SELECT * FROM answers WHERE id=?', Number(req.params.id) || 0); return a ? res.send(form(req, a)) : res.redirect('/admin/answers'); });
  admin.post('/answers/:id', may, (req, res) => {
    const b = req.body, old = one('SELECT * FROM answers WHERE id=?', Number(req.params.id) || 0);
    if (!old && req.params.id !== 'new') return res.redirect('/admin/answers');
    const a = { ...old, question: clean(b.question, 140), short: clean(b.short, 600), topic: b.topic, body: clean(b.body, 40000), related: clean(b.related, 300) }, c = readCredit(b, old, [old?.question, old?.short, old?.body], [a.question, a.short, a.body]);
    Object.assign(a, c);
    const fail = (m) => res.status(400).send(form(req, a, m));
    if (!a.question || !a.short || !a.body || !TOPICS.includes(a.topic)) return fail(note('bad', 'Add a question, a short answer, a topic and an explanation.'));
    if (a.related && !a.related.split(/,\s*/).filter(Boolean).every((p) => /^\/[\w/-]*$/.test(p))) return fail(note('bad', 'Read next takes addresses on this website, such as /loans, with commas between them.'));
    if (c.error) return fail(note('bad', c.error));
    const st = b.status === 'published' ? 'published' : 'draft', bad = st === 'published' ? checkClaims(a.question, a.short, a.body) : [];
    if (bad.length) return fail(stopped(bad));
    const id = old?.id ?? Number(run("INSERT INTO answers(slug,question,short,topic,body,status,updated) VALUES(?,'','',?,'','draft',?)", unique('answers', slugFrom(a.question) || 'question'), a.topic, now()).lastInsertRowid);
    run('UPDATE answers SET question=?,short=?,topic=?,body=?,related=?,status=?,updated=?,published=coalesce(published,?),author_id=?,reviewer_id=?,reviewed=? WHERE id=?', a.question, a.short, a.topic, a.body, a.related, st, now(), st === 'published' ? now() : null, c.author_id, c.reviewer_id, c.reviewed, id);
    audit(req.admin, st === 'published' ? 'Published question' : 'Saved question draft', a.question); res.redirect(`/admin/answers/${id}?ok=1`);
  });

  // ---- Countries
  const listed = (c) => Object.values(REGIONS).flat().includes(c), off = () => setting('countries_off').split(','), draftOf = (c, r) => (r ? null : DRAFTS[c]);
  const state = (c, r) => (off().includes(c) ? 'No page, because registration is closed' : !r ? (DRAFTS[c] ? 'Draft waiting for review, not on the website' : 'Page only, not in search engines') : r.stance === 'barred' ? 'Page with a warning, not in search engines' : 'In search engines');
  admin.get('/countries', may, (req, res) => {
    const rows = Object.values(REGIONS).flat().map((c) => [plainName(c), c, rulesFor(c)]).sort((a, b) => a[0].localeCompare(b[0])), waiting = rows.filter(([, c, r]) => draftOf(c, r)), warned = waiting.filter(([, c]) => DRAFTS[c].stance === 'barred' && !excluded(c)), odd = rows.filter(([, c, r]) => r && (r.stance === 'barred') !== excluded(c));
    res.send(show(req, 'Countries', h`${odd.length > 0 && h`<div class="note warn"><p><b>The page and the list of banned countries say different things for:</b> ${odd.map(([n]) => n).join(', ')}. Change the text here, or the ban under <a href="/admin/bans">Banned countries</a>.</p></div>`}${waiting.length > 0 && h`<div class="note"><p><b>${waiting.length} drafts wait for review.</b> Open a country, read its sources and the points nobody could confirm, and save it. Until then its page says that the rules have not been checked.</p>${warned.length > 0 && h`<p>These drafts found that crypto services are banned or not permitted, but the countries are not on the list of <a href="/admin/bans">banned countries</a>: ${warned.map(([n]) => n).join(', ')}.</p>`}</div>`}<p>There is a page for every country where people can register. A page is offered to search engines once its local rules are written down with a source, because pages that say the same thing about every country count against a website.</p>${table(['Country', 'Rules', 'Checked', 'State'], rows.map(([n, c, r]) => [h`<a href="/admin/countries/${c}">${n}</a>`, r ? STANCES[r.stance] : DRAFTS[c] ? `Draft: ${STANCES[DRAFTS[c].stance]}` : 'Not written yet', r ? date(r.checked) : '', state(c, r)]), '')}`));
  });
  const country = (req, c, v, msg) => show(req, plainName(c), h`<p>${state(c, rulesFor(c))}. ${!off().includes(c) && h`<a href="/countries/${slugOf(c)}">View on the site</a>`}</p>${draftOf(c, rulesFor(c)) && h`<div class="note warn"><p><b>This is a draft from ${date(DRAFTS[c].checked)}. It is not on the website.</b> Read the sources and correct the text. Saving puts it on the page.</p><h3>Not confirmed</h3><ul>${DRAFTS[c].unsure.map((x) => h`<li>${x}</li>`)}</ul></div>`}<form method="post" action="/admin/countries/${c}" class="form">${select('Position on crypto services', 'stance', Object.entries(STANCES), v.stance)}${field('Regulator', 'regulator', { value: v.regulator, attrs: 'maxlength="160"' })}${area('The rules', 'rules', v.rules || '', { rows: 10, hint: 'What the law says about crypto companies there. Do not say that Whitmore has a licence.' })}${area('Sources, one per line', 'sources', Array.isArray(v.sources) ? v.sources.map((s) => s.join(' | ')).join('\n') : v.sources || '', { rows: 4, hint: 'Name, a bar, then the address. Central bank notice | https://...' })}<label class="check"><input type="checkbox" name="read" value="1" required> <span>I have read these sources today, and they say this</span></label><div class="row"><button class="btn" name="do" value="save">Save</button></div></form>${v.own && h`<form method="post" action="/admin/countries/${c}" class="form"><button class="btn plain" name="do" value="reset">${RULES[c] ? 'Go back to the text the site came with' : 'Remove these rules'}</button></form>`}`, msg);
  admin.get('/countries/:code', may, (req, res) => (listed(req.params.code) ? res.send(country(req, req.params.code, rulesFor(req.params.code) || DRAFTS[req.params.code] || {})) : res.redirect('/admin/countries')));
  admin.post('/countries/:code', may, (req, res) => {
    const c = req.params.code, b = req.body; if (!listed(c)) return res.redirect('/admin/countries');
    if (b.do === 'reset') { run('DELETE FROM country_notes WHERE code=?', c); audit(req.admin, 'Reset the rules of a country', plainName(c)); return res.redirect(`/admin/countries/${c}?ok=1`); }
    const v = { stance: b.stance, regulator: clean(b.regulator, 160), rules: clean(b.rules, 6000), sources: clean(b.sources, 2000), own: !!one('SELECT 1 FROM country_notes WHERE code=?', c) }, fail = (m) => res.status(400).send(country(req, c, v, m));
    if (!Object.hasOwn(STANCES, v.stance) || !v.regulator || !v.rules) return fail(note('bad', 'Add the position, the regulator and the rules.'));
    const lines = v.sources.split('\n').filter((l) => l.trim());
    if (!lines.length || !lines.every((l) => /^[^|]+\|\s*https:\/\/\S+$/.test(l.trim()))) return fail(note('bad', 'Add at least one source, written as: name | https://address'));
    if (b.read !== '1') return fail(note('bad', 'Confirm that you have read the sources.'));
    const bad = checkOthers(v.regulator, v.rules); if (bad.length) return fail(stopped(bad));
    run('INSERT INTO country_notes VALUES(?,?,?,?,?,?) ON CONFLICT(code) DO UPDATE SET stance=excluded.stance,regulator=excluded.regulator,rules=excluded.rules,sources=excluded.sources,checked=excluded.checked', c, v.stance, v.regulator, v.rules, lines.join('\n'), today());
    audit(req.admin, 'Changed the rules of a country', plainName(c)); res.redirect(`/admin/countries/${c}?ok=1`);
  });

  // ---- The monthly report
  const monthName = (m) => new Date(`${m}-15T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }), num = (n) => Math.round(n).toLocaleString('en-US'), place = (n) => (n == null ? '' : n.toFixed(1));
  const change = (a, b, lower = false) => { if (a == null || b == null || a === b) return ''; const d = a - b; return h`<small class="move ${(lower ? d < 0 : d > 0) ? 'up' : 'down'}">${d > 0 ? '+' : '−'}${lower ? Math.abs(d).toFixed(1) : num(Math.abs(d))}</small>`; };
  const find = (g, p) => g?.phrases.find((x) => x.name.toLowerCase() === p.toLowerCase());
  const LIST = { todo: 'To do', sent: 'Sent, waiting', live: 'Live' };
  const googlePart = (g, old) => h`<div class="tiles">${[['Clicks from Google', g.total.clicks, old?.total.clicks], ['Times shown', g.total.shown, old?.total.shown], ['Average position', g.total.place, old?.total.place, true], ['Clicks from Google’s AI answers', g.ai?.total.clicks, old?.ai?.total.clicks]].map(([t, v, w, low]) => h`<div class="tile"><div><b>${v == null ? '–' : low ? place(v) : num(v)}</b><small>${t}</small> ${change(v, w, low)}</div></div>`)}</div><p class="fine">Position 1 is the top of the page. The small figures compare with the month before.</p>
<div class="grid2"><div>${table(['What people searched', 'Position', 'Shown', 'Clicks'], g.phrases.slice(0, 25).map((x) => [x.name, place(x.place), num(x.shown), num(x.clicks)]), 'Google did not list any searches for this month.')}</div><div>${table(['Page', 'Position', 'Clicks'], g.pages.slice(0, 25).map((x) => [x.name.replace(/^https?:\/\/[^/]+/, '') || '/', place(x.place), num(x.clicks)]), 'No pages were shown.')}</div></div>`;
  const aiPart = (list) => h`${table(['AI tool', 'Asked', 'Named Whitmore', 'Linked to the website', 'Failed'], Object.entries(Object.groupBy(list, (x) => x.provider)).map(([p, l]) => [PROVIDERS[p] || p, l.length, l.filter((x) => x.named).length, l.filter((x) => x.linked).length, l.filter((x) => x.error).length]), '')}${list.map((x) => h`<details class="edit"><summary><b>${x.question}</b> ${PROVIDERS[x.provider] || x.provider}: ${x.error ? 'failed' : `${x.named ? 'named' : 'not named'}, ${x.linked ? 'linked' : 'not linked'}`}</summary>${x.error ? h`<p>${x.error}</p>` : h`${x.sites.length > 0 && h`<p><b>Websites it quoted:</b> ${x.sites.join(', ')}</p>`}<p class="said">${x.answer}</p>`}</details>`)}`;
  const reportPage = (req, msg) => {
    const have = T.months(), m = have.includes(req.query.month) ? req.query.month : have[0], g = m && T.google(m), prev = m && T.google(T.before(m)), ai = m ? T.mentions(m) : [], six = have.filter((x) => T.google(x)).slice(0, 6).reverse(), tools = T.aiTools(), keys = req.admin.can('settings'), err = one("SELECT error FROM health WHERE key='google_search'")?.error;
    return show(req, 'Search and AI', h`${m ? h`<div class="bar"><form method="get" class="bar">${select('Month', 'month', have.map((x) => [x, monthName(x)]), m)}<button class="btn small plain">Show</button></form><a class="btn small plain" href="/admin/search/export?month=${m}">Download as a spreadsheet</a></div>` : h`<p>No report yet. Connect Google or turn on the AI check below, and the first report appears here.</p>`}
${m && h`<h2>Google, ${monthName(m)}</h2>${g ? googlePart(g, prev) : h`<p>No Google figures for this month.</p>`}`}
${six.length > 0 && h`<h2>The searches you follow</h2>${table(['Search', ...six.map((x) => monthName(x).replace(/ \d+$/, ''))], T.phrases().map((p) => [p, ...six.map((x) => { const f = find(T.google(x), p); return f ? place(f.place) : 'Not seen'; })]), 'Add searches to follow below.')}<p class="fine">“Not seen” means that nobody was shown the website for exactly these words.</p>`}
${m && h`<h2>AI tools, ${monthName(m)}</h2>${ai.length ? aiPart(ai) : h`<p>No AI answers for this month.</p>`}`}
<h2>What to follow</h2><form method="post" class="form"><input type="hidden" name="part" value="follow">${area('Searches on Google, one per line', 'phrases', setting('track_phrases'), { rows: 6, optional: true })}${area('Questions for AI tools, one per line', 'questions', setting('track_questions'), { rows: 7, optional: true, hint: 'Up to 20. Leave out the name Whitmore, because an AI tool repeats a name that is in the question.' })}${select('Ask AI tools once a month', 'track_ai', [[0, 'No'], [1, 'Yes']], setting('track_ai'), `Each question is one paid request, with web search, to each connected tool: ${tools.length ? tools.map((p) => PROVIDERS[p]).join(' and ') : 'none is connected yet. Anthropic and OpenAI can do this, and DeepSeek cannot'}.`)}<button class="btn">Save</button></form>
${tools.length > 0 && h`<form method="post" class="form"><input type="hidden" name="part" value="ask"><p>${T.busy() ? 'The AI tools are being asked now. Reload this page in a few minutes.' : 'Ask the questions that have no answer yet this month.'}</p><button class="btn plain" ${T.busy() ? 'disabled' : ''}>Ask now</button></form>`}<p class="fine">These are answers from the AI companies’ developer services. What a person sees in an app can differ, so read this as a trend and not as an exact score.</p>
<h2 id="google">Google Search Console</h2><p>${T.googleReady() && setting('google_on') === '1' ? `Connected as ${T.googleMail()}. Last month’s figures arrive on the 5th.` : 'Not connected.'}${err ? ` Last problem: ${err}` : ''}</p>${T.googleReady() && setting('google_on') === '1' && h`<form method="post" class="form"><input type="hidden" name="part" value="fetch"><button class="btn plain">Get last month now</button></form>`}
${keys ? h`<details class="edit"><summary><b>${T.googleReady() ? 'Change the connection' : 'Connect it'}</b></summary><ol class="steps"><li>Verify the website in Search Console first, under <a href="/admin/settings#search">Settings, Search engines</a>.</li><li>In the <a href="https://console.cloud.google.com/apis/library/searchconsole.googleapis.com" target="_blank" rel="noopener">Google Cloud console</a>, create a project and turn on the Google Search Console API.</li><li>Under IAM, Service accounts, create a service account. It needs no roles. Open it, choose Keys, then Add key, JSON. A file is downloaded.</li><li>In Search Console, open Settings, Users and permissions, and add the email address of the service account with Restricted access.</li><li>Paste everything in the file here.</li></ol><form method="post" class="form"><input type="hidden" name="part" value="google">${field('Property, exactly as Search Console shows it', 'site', { value: setting('google_site'), attrs: 'placeholder="https://whitmoredigitalcapital.com/ or sc-domain:whitmoredigitalcapital.com" autocomplete="off" spellcheck="false"' })}${area('Key file', 'key', '', { rows: 5, optional: !!T.googleMail(), hint: T.googleMail() ? 'Saved. Leave empty to keep it.' : 'Stored encrypted. Never send it to anyone in a chat.' })}<div class="row"><button class="btn" name="do" value="save">Save and test</button>${T.googleMail() && h`<button class="btn plain" name="do" value="off" formnovalidate>Disconnect and delete the key</button>`}</div></form></details>` : h`<p>Someone who can change settings has to connect it.</p>`}
<h2 id="listings">Directories and press</h2><p>Use the wording and logo from the <a href="/press">press page</a>, so that every listing says the same. A listing marked as live, with its address, is also given to search engines as a profile of ours.</p>${all('SELECT * FROM listings ORDER BY id').map((l) => listing(l))}${listing()}`, msg);
  };
  const listing = (l = {}) => h`<details class="edit"><summary><b>${l.id ? l.name : 'Add a listing or a press contact'}</b> ${l.id ? LIST[l.status] : ''}</summary><form method="post" action="/admin/search" class="form cols"><input type="hidden" name="part" value="listing"><input type="hidden" name="id" value="${l.id || ''}">${field('Name', 'name', { value: l.name, attrs: 'maxlength="100"' })}${select('State', 'status', Object.entries(LIST), l.status)}${field('Address of the listing', 'url', { value: l.url, optional: true, attrs: 'maxlength="300" placeholder="https://"' })}${field('Note', 'note', { value: l.note, optional: true, attrs: 'maxlength="400"' })}<div class="row"><button class="btn" name="do" value="save">Save</button>${l.id && h`<button class="btn plain" name="do" value="delete" formnovalidate>Delete</button>`}</div></form></details>`;
  admin.get('/search', may, (req, res) => res.send(reportPage(req)));
  admin.post('/search', may, limit('search-report', 40, 10), async (req, res) => {
    const b = req.body, bad = (m) => res.status(400).send(reportPage(req, note('bad', m))), done = (at = '') => res.redirect(`/admin/search?ok=1${at}`);
    if (b.part === 'follow') {
      const q = clean(b.questions, 4000).split('\n').map((x) => x.trim()).filter(Boolean);
      if (q.length > 20) return bad('Keep it to 20 questions, because each one is a paid request.');
      const own = q.find(T.namesUs); if (own) return bad(`Take the name Whitmore out of this question: ${own}`);
      setSetting('track_phrases', clean(b.phrases, 4000)); setSetting('track_questions', q.join('\n')); setSetting('track_ai', b.track_ai === '1' ? '1' : '0');
      audit(req.admin, 'Changed the search report', `${T.phrases().length} searches, ${q.length} questions, monthly AI check ${b.track_ai === '1' ? 'on' : 'off'}`); return done();
    }
    if (b.part === 'ask') {
      if (!T.aiTools().length) return bad('Connect Anthropic or OpenAI under AI first.');
      if (!T.busy()) { audit(req.admin, 'Asked the AI tools for the search report'); T.askAll().catch((e) => console.error(e.message)); }
      return res.send(reportPage(req, note('good', 'The AI tools are being asked now. Reload this page in a few minutes.')));
    }
    if (b.part === 'fetch') { try { await T.fetchGoogle(T.before(T.monthOf())); return done(); } catch (e) { return bad(e.message); } }
    if (b.part === 'google') {
      if (!req.admin.can('settings')) return res.status(403).send(reportPage(req, note('bad', 'Someone who can change settings has to do this.')));
      if (b.do === 'off') { T.connect('', ''); setSetting('google_on', '0'); audit(req.admin, 'Disconnected Google Search Console'); return done('#google'); }
      const site = clean(b.site, 200);
      if (!/^(https?:\/\/[^\s/]+\/|sc-domain:[^\s/]+)$/.test(site)) return bad('Copy the property as Search Console shows it: https://whitmoredigitalcapital.com/ with the slash at the end, or sc-domain:whitmoredigitalcapital.com');
      let key; try { key = clean(b.key, 10000) ? T.readKey(clean(b.key, 10000)) : setting('google_key'); } catch (e) { return bad(e.message); }
      if (!key) return bad('Paste the key file.');
      T.connect(key, site); setSetting('google_on', '0');
      try { await T.fetchGoogle(T.before(T.monthOf())); } catch (e) { return bad(`Saved, but not working yet. ${e.message}`); }
      setSetting('google_on', '1'); audit(req.admin, 'Connected Google Search Console', site); return done('#google');
    }
    if (b.part === 'listing') {
      const l = { name: clean(b.name, 100), status: Object.hasOwn(LIST, b.status) ? b.status : 'todo', url: clean(b.url, 300), note: clean(b.note, 400) }, id = Number(b.id) || 0;
      if (b.do === 'delete') { run('DELETE FROM listings WHERE id=?', id); return res.redirect('/admin/search?gone=1#listings'); }
      if (!l.name) return bad('Give the listing a name.');
      if (l.url && !/^https:\/\/\S+$/.test(l.url)) return bad('The address of a listing must start with https://');
      if (l.status === 'live' && !l.url) return bad('Add the address of the listing before you mark it as live.');
      if (id) run('UPDATE listings SET name=?,status=?,url=?,note=?,updated=? WHERE id=?', l.name, l.status, l.url, l.note, now(), id); else run('INSERT INTO listings(name,status,url,note,updated) VALUES(?,?,?,?,?)', l.name, l.status, l.url, l.note, now());
      audit(req.admin, 'Changed a directory listing', `${l.name}, ${LIST[l.status]}`); return done('#listings');
    }
    return res.redirect('/admin/search');
  });
  admin.get('/search/export', may, (req, res) => {
    const m = T.months().includes(req.query.month) ? req.query.month : null; if (!m) return res.redirect('/admin/search');
    const g = T.google(m), rows = [['part', 'name', 'position', 'shown', 'clicks', 'named Whitmore', 'linked', 'detail']], put = (part, l) => l.forEach((x) => rows.push([part, x.name, place(x.place), x.shown, x.clicks]));
    if (g) { put('Google total', [{ ...g.total, name: 'All searches' }]); if (g.ai) { put('Google AI total', [{ ...g.ai.total, name: 'All AI answers' }]); put('Google AI page', g.ai.pages); } put('Google search', g.phrases); put('Google page', g.pages); put('Google country', g.countries); }
    for (const x of T.mentions(m)) rows.push([PROVIDERS[x.provider] || x.provider, x.question, '', '', '', x.error ? '' : x.named ? 'yes' : 'no', x.error ? '' : x.linked ? 'yes' : 'no', x.error || x.sites.join(' ')]);
    audit(req.admin, 'Exported the search report', m); download(res, `whitmore-search-${m}.csv`, 'text/csv; charset=utf-8', csv(rows));
  });
}
