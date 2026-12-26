/** The Languages pages in admin: which languages the website offers, corrections, and sentences that are still in English. */
import { h, raw, when } from '../html.js';
import { area, select, note } from '../views.js';
import { all, one, run, now, setting, setSetting, audit } from '../db.js';
import { need, limit } from '../auth.js';
import { PROVIDERS } from '../defaults.js';
import { LANGUAGES, languages, fromFile, edits, refresh, known, inBook } from './index.js';
import { missing, words, fill, job, problem, connected } from './fill.js';

const name = (l) => LANGUAGES[l][1], number = (n) => n.toLocaleString('en-US');
const checked = (l) => setting('languages_checked').split(',').includes(l);

export function languagesAdmin(admin, { show, table }) {
  const may = need('content');
  const state = (l) => (languages().includes(l) ? 'On the website' : 'Off');
  const overview = (req, msg) => {
    const total = Object.keys(fromFile('es')).length, row = (l) => { const n = missing(l).length; return [h`<a href="/admin/languages/${l}">${name(l)}</a><br><small lang="${l}">${LANGUAGES[l][0]}</small>`, state(l), n ? `${number(Math.max(0, total - n))} of ${number(total)}` : 'All of them', checked(l) ? 'By a person' : n >= total ? '' : 'Not yet']; };
    const on = Object.keys(LANGUAGES).filter((l) => languages().includes(l) || Object.keys(fromFile(l)).length || one('SELECT 1 FROM translations WHERE lang=?', l)), off = Object.keys(LANGUAGES).filter((l) => !on.includes(l));
    return show(req, 'Languages', h`<p>Visitors choose their language in the header, and customers get their account and emails in it. English is always there, and it is the version that counts.</p>
${table(['Language', 'State', 'Sentences translated', 'Checked'], on.map(row), '')}
<h2>Add a language</h2>${off.length ? h`<p>Open it, let AI translate it, then put it on the website. ${!connected().length && h`This needs an AI provider under <a href="/admin/ai">AI</a>.`}</p><form class="form" action="/admin/languages/open">${select('Language', 'lang', off.map((l) => [l, `${name(l)}, ${LANGUAGES[l][0]}`]))}<button class="btn plain">Open</button></form>` : h`<p>Every language is already in use.</p>`}
<p class="note">Terms, privacy and the other legal pages stay in English, and so do the agreements that customers sign. A lawyer has to approve a translation of those. The page then says so in the reader's language.</p>`, msg);
  };
  const progress = () => h`<p class="note ${job.error ? 'bad' : job.running ? '' : 'good'}" role="status">${job.running ? h`Translating now: ${number(job.done)} of ${job.total ? number(job.total) : 'the list, which is being made'}. This page shows new figures when you load it again.` : job.error ? `Stopped after ${number(job.done)}. ${job.error}` : `Finished. ${number(job.done)} sentences were added${job.refused ? `, and ${number(job.refused)} were left out because a figure or a link did not match. Start again to try those once more` : ''}.`}</p>`;
  const entry = (l, x) => h`<details class="edit"><summary>${x.english.replace(/<[^>]+>/g, '')}</summary><form method="post" action="/admin/languages/${l}" class="form"><input type="hidden" name="do" value="save"><textarea name="english" hidden>${x.english}</textarea><p class="fine">English: <span>${x.english}</span></p>${area(name(l), 'text', x.text || '', { rows: Math.min(10, 2 + Math.ceil(x.english.length / 80)), optional: true, hint: x.by ? `${x.by === 'AI' ? 'Translated with AI' : `Written by ${x.by}`}, ${when(x.updated)}. Leave it empty to go back to the first version.` : x.path ? `Still in English on ${x.path}` : 'Came with the website' })}<button class="btn small">Save</button></form></details>`;
  /** What the team looks for, in either language. Without a search: the newest corrections, then what is still in English. */
  const found = (l, q) => {
    const own = edits(l), seen = new Set(own.map((x) => x.english)), open = all('SELECT english,path FROM untranslated WHERE lang=? ORDER BY path', l).filter((x) => !known(l)(x.english));
    if (!q) return [...own.slice(0, 20), ...open.slice(0, 30)];
    const has = (x) => x.english.toLowerCase().includes(q) || (x.text || '').toLowerCase().includes(q);
    return [...own, ...Object.entries(fromFile(l)).filter(([e]) => !seen.has(e)).map(([english, text]) => ({ english, text })), ...open].filter(has).slice(0, 60);
  };
  const page = (req, l, msg) => {
    const q = String(req.query.q || req.body?.q || '').trim().toLowerCase().slice(0, 100), left = missing(l), on = languages().includes(l), list = found(l, q), ai = connected();
    return show(req, name(l), h`${job.lang === l && progress()}<div class="grid2"><section class="card"><h2>On the website</h2><p>${left.length ? `${number(left.length)} sentences are still in English, about ${number(words(left))} words.` : 'Every sentence of the website, the account and the emails has a translation.'} Long guides, questions and country pages are counted apart.</p>
<form method="post" class="form"><input type="hidden" name="do" value="state"><label class="check"><input type="checkbox" name="on" value="1" ${raw(on ? 'checked' : '')}> <span>Visitors can choose ${name(l)}</span></label><label class="check"><input type="checkbox" name="checked" value="1" ${raw(checked(l) ? 'checked' : '')}> <span>A person who speaks ${name(l)} well has read the website in it</span></label><p class="fine">Until the second box is ticked, each page says that it was translated with AI and that the English version counts.</p><button class="btn">Save</button>${on && h` <a class="btn plain" href="/${l}">Open it</a>`}</form></section>
<section class="card"><h2>Translate with AI</h2>${job.running ? h`<form method="post" class="form"><input type="hidden" name="do" value="stop"><p>${name(job.lang)} is being translated.</p><button class="btn danger">Stop</button></form>` : ai.length ? h`<form method="post" class="form"><input type="hidden" name="do" value="fill">${select('Provider', 'provider', ai.map((p) => [p, PROVIDERS[p]]))}<label class="check"><input type="checkbox" name="guides" value="1" ${raw(on ? '' : 'disabled')}> <span>Also the long guides, questions and country pages${on ? '' : ', once the language is on the website'}</span></label><p class="fine">It fills only what is missing and never changes a translation you wrote. These are paid requests. All the guides and country pages together are about 33,000 words.</p><button class="btn">Start</button></form>` : h`<p>Connect a provider under <a href="/admin/ai">AI</a> first.</p>`}</section></div>
<h2>Correct a translation</h2><form class="bar"><label>Words to find, in English or ${name(l)}<input name="q" value="${q}" maxlength="100"></label><button class="btn plain">Find</button></form>
${q ? h`<p>${list.length ? `${list.length === 60 ? 'The first 60' : number(list.length)} found.` : 'Nothing found.'}</p>` : list.length > 0 && h`<p>Your latest corrections, and sentences that visitors have seen in English.</p>`}${list.map((x) => entry(l, x))}`, msg, h`<a class="btn plain" href="/admin/languages">All languages</a>`);
  };
  admin.get('/languages', may, (req, res) => res.send(overview(req)));
  admin.get('/languages/open', may, (req, res) => res.redirect(LANGUAGES[req.query.lang] ? `/admin/languages/${req.query.lang}` : '/admin/languages'));
  const one2 = (req, _res, next) => (Object.hasOwn(LANGUAGES, req.params.lang) ? next() : next('route'));
  admin.get('/languages/:lang', may, one2, (req, res) => res.send(page(req, req.params.lang)));
  admin.post('/languages/:lang', may, one2, limit('languages', 300, 10), (req, res) => {
    const b = req.body, l = req.params.lang, back = `/admin/languages/${l}`;
    if (b.do === 'state') {
      const on = b.on === '1', was = languages();
      if (on && !was.includes(l) && missing(l).length > Object.keys(fromFile('es')).length / 10) return res.status(400).send(page(req, l, note('bad', 'Most of the website is still in English. Translate it first, then put it on the website.')));
      const order = Object.keys(LANGUAGES), next = order.filter((x) => (x === l ? on : was.includes(x))), read = order.filter((x) => (x === l ? b.checked === '1' : checked(x)));
      setSetting('languages', next.join(',')); setSetting('languages_checked', read.join(',')); refresh(l);
      audit(req.admin, 'Changed a language', `${name(l)}: ${on ? 'on the website' : 'off'}, ${b.checked === '1' ? 'checked by a person' : 'not checked'}`);
    } else if (b.do === 'fill') {
      if (job.running) return res.status(409).send(page(req, l, note('bad', 'A translation is already running. Wait for it, or stop it.')));
      if (!connected().includes(b.provider)) return res.status(400).send(page(req, l, note('bad', 'That provider is not connected.')));
      audit(req.admin, 'Started a translation with AI', `${name(l)}, ${PROVIDERS[b.provider]}${b.guides ? ', with guides and country pages' : ''}`);
      fill(l, b.provider, { guides: b.guides === '1', base: `http://127.0.0.1:${req.socket.localPort}` });
      return res.redirect(back);
    } else if (b.do === 'stop') { job.stop = true; return res.redirect(back); } else if (b.do === 'save') {
      const e = String(b.english || '').replace(/\r/g, '').trim(), t = String(b.text || '').replace(/\s+/g, ' ').trim().slice(0, 8000);
      if (!inBook(l, e) && !one('SELECT 1 FROM untranslated WHERE lang=? AND english=?', l, e) && !Object.hasOwn(fromFile('es'), e)) return res.status(400).send(page(req, l, note('bad', 'That sentence is no longer on the website.')));
      if (!t) run('DELETE FROM translations WHERE lang=? AND english=?', l, e);
      else {
        const bad = problem(e, t); if (bad) return res.status(400).send(page(req, l, note('bad', `Not saved. ${bad}`)));
        run('INSERT INTO translations(lang,english,text,by,checked,updated) VALUES(?,?,?,?,1,?) ON CONFLICT(lang,english) DO UPDATE SET text=excluded.text,by=excluded.by,checked=1,updated=excluded.updated', l, e, t, req.admin.name, now());
        run('DELETE FROM untranslated WHERE lang=? AND english=?', l, e);
      }
      refresh(l); audit(req.admin, t ? 'Corrected a translation' : 'Removed a correction', `${name(l)}: ${e.slice(0, 200)}`);
    }
    res.redirect(`${back}?ok=1`);
  });
}
