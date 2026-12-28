/** The page for writing one email to one person. */
import { h, raw } from './html.js';
import { field, area, select, note } from './views.js';
import { all } from './db.js';
import { need, limit } from './auth.js';
import { card } from './panel.js';
import { productName } from './approvals.js';
import { readLetter, fill } from './sales-mail.js';
import { askWords, wordsWait } from './sales-ai.js';
import * as C from './crm.js';
import * as W from './letters.js';

const LANGUAGES = [['en', 'English'], ['es', 'Spanish'], ['pt', 'Portuguese'], ['fr', 'French'], ['de', 'German']];
/** On the page of a person: the emails that someone wrote to them by hand. */
export const lettersCard = (p) => { const list = W.lettersOf(p.id); return list.length > 0 && card('Emails to them', h`<ul class="trail-log">${list.map((l) => { const t = readLetter(l.text), form = (b) => h`<form method="post" action="/admin/crm/letters/${l.id}" class="row">${b}</form>`; return h`<li><details><summary>${t?.subject || 'Email'}</summary><p class="said">${fill(t?.body || '', p)}</p></details><small>${l.who || 'Someone who left'}${l.ai === 1 && ', first draft by AI'}. ${l.said}</small>${W.goingOut(l) && form(h`<button class="btn small plain" name="do" value="drop">Take it back</button>`)}${l.item?.state === 'unknown' && form(h`<button class="btn small" name="do" value="arrived">It arrived</button><button class="btn small plain" name="do" value="lost">It did not</button>`)}</li>`; })}</ul>`); };

export function lettersAdmin(admin, { show, table, stopped }) {
  const may = need('sales'), gone = (req) => show(req, 'Person not found', h`<p>The record may be gone, or a colleague looks after this person.</p>`);
  const sees = (req, res, next) => { const d = C.getDeal(req.query.deal || req.body?.deal); if (!d || !C.maySeePerson(req.admin, d.person_id)) return res.status(404).send(gone(req)); req.deal = d; req.person = C.getPerson(d.person_id); return next(); };
  const page = (req, msg, v = {}) => {
    const d = req.deal, p = req.person, no = W.lettersWait(d, req.admin), texts = W.readyTexts(d.line), at = `/admin/crm/letters?deal=${d.id}`, open = W.pending(d.id), mark = (v2) => h`<input type="hidden" name="deal" value="${v2}">`, wait = wordsWait(d);
    return show(req, `Write to ${p.name}`, h`<p><a href="/admin/crm/people/${p.id}">Back to ${p.name}</a>. About ${productName(d.line).toLowerCase()}.</p>${no.length > 0 && h`<div class="note warn"><p><b>An email cannot leave yet.</b> This is missing:</p><ul>${no.map((x) => h`<li>${x}</li>`)}</ul></div>`}${open && h`<p class="note">Another email to this person is on its way. You can take it back on their page.</p>`}
<div class="grid2"><div>${card('Write your own', h`<form method="post" action="${at}" class="form">${mark(d.id)}<input type="hidden" name="ai" value="${v.ai || ''}">${v.ai && h`<p class="note">AI wrote this first draft. Read it, and change what does not fit.</p>`}${field('Subject', 'subject', { value: v.subject, attrs: 'maxlength="150"' })}${area('Email', 'text', v.text || 'Hello {{name}},\n\n', { rows: 11, hint: 'Their first name goes where {{name}} stands. Do not write private details, because a colleague reads it too.' })}${select('Language', 'language', LANGUAGES, v.language || 'en')}<button class="btn" name="do" value="write" ${raw(no.length || open ? 'disabled' : '')}>Send, once a second person approves</button><p class="fine">Someone with the role Compliance staff reads it under Approved words. It leaves by itself after that. Your name, our postal address and a way to leave are added for you.</p></form>
${wait ? h`<p class="fine">AI can write a first draft here once this is done: ${wait}</p>` : h`<form method="post" action="${at}" class="bar">${mark(d.id)}${field('What should it be about?', 'wish', { optional: true, value: v.wish, attrs: 'maxlength="300"' })}<button class="btn small plain" name="do" value="ai">Let AI write a first draft</button></form>`}`)}</div>
<div>${card('Or send an approved text', texts.length ? texts.map((c) => { const l = readLetter(c.text); return h`<details class="edit"><summary><b>${l.subject}</b> ${c.name}</summary><p class="said">${fill(l.body, p)}</p><form method="post" action="${at}">${mark(d.id)}<input type="hidden" name="copy" value="${c.number}"><button class="btn small" name="do" value="write" ${raw(no.length || open ? 'disabled' : '')}>Send this now</button></form></details>`; }) : h`<p>No approved text about this product yet. ${C.isManager(req.admin) ? h`<a href="/admin/inbox/campaigns/ready?line=${d.line}">Add ready-made ones</a>` : 'A sales manager can add ready-made ones.'}</p>`)}</div></div>`, msg, h``);
  };
  /** Without a deal: whom to write to. */
  const choose = (req) => {
    const q = String(req.query.q || '').trim().slice(0, 100), list = all(`SELECT d.id,d.line,d.stage,p.name,c.name firm FROM crm_deals d JOIN crm_people p ON p.id=d.person_id LEFT JOIN crm_companies c ON c.id=p.company_id WHERE ${C.seesDeal(req.admin)} AND d.stage NOT IN ('customer','closed') AND p.opted_out IS NULL AND EXISTS(SELECT 1 FROM crm_points x WHERE x.person_id=p.id AND x.kind='email') ${q ? 'AND (p.name LIKE ? OR c.name LIKE ?)' : ''} ORDER BY d.owner_id IS NOT ?,d.updated DESC LIMIT 50`, ...(q ? [`%${q}%`, `%${q}%`] : []), req.admin.id);
    return show(req, 'Write to someone', h`<form class="find"><input name="q" aria-label="Search people" placeholder="Find a name or a company" value="${q}"><button class="btn small">Search</button></form>${table(['Name', 'About', 'Stage'], list.map((d) => [h`<a href="/admin/crm/letters?deal=${d.id}">${d.name}</a>${d.firm && h`<br><small>${d.firm}</small>`}`, productName(d.line), C.STAGES[d.stage]]), 'Nobody with an email address yet. Add someone, or find new customers first.')}`);
  };
  admin.get('/crm/letters', may, (req, res, next) => (req.query.deal ? next() : res.send(choose(req))), sees, (req, res) => res.send(page(req)));
  admin.post('/crm/letters', may, limit('letters', 60, 10), sees, async (req, res) => {
    const b = req.body;
    try {
      if (b.do === 'ai') { const r = await askWords(req.deal, b.wish, req.admin); return res.send(page(req, '', { ...r, ai: '1', wish: b.wish })); }
      W.write({ ...b, deal: req.deal.id }, req.admin, { ai: b.ai === '1' }); return res.redirect(303, `/admin/crm/people/${req.person.id}?ok=1`);
    } catch (e) { if (!e.status) throw e; return res.status(e.status).send(page(req, e.claims ? stopped(e.claims) : note('bad', e.message), b)); }
  });
  admin.post('/crm/letters/:id', may, (req, res) => {
    const l = W.getLetter(req.params.id); if (!l || !C.maySeePerson(req.admin, l.person_id)) return res.status(404).send(gone(req));
    try { if (req.body.do === 'drop') W.drop({ ...l, item: null }, req.admin); else W.settle(l, req.body.do, req.admin); return res.redirect(303, `/admin/crm/people/${l.person_id}?ok=1`); } catch (e) { if (!e.status) throw e; return res.status(e.status).send(show(req, 'Email', h`<p><a href="/admin/crm/people/${l.person_id}">Back</a></p>`, note('bad', e.message))); }
  });
}
