/** Steps to go live: the page with every step, the card on the overview, and signing for work that was done elsewhere. The steps themselves are in src/launch.js. */
import { h, raw, date } from './html.js';
import { saveRules, twoPerson } from './money.js';
import { separateReviewer } from './review-policy.js';
import { whole } from './crm.js';
import { field, note, select } from './views.js';
import { now, setting, setSetting, audit } from './db.js';
import { limit } from './auth.js';
import { card } from './panel.js';
import { icon } from './art.js';
import { maySee } from './admin-menu.js';
import { liveNow } from './go-live.js';
import * as L from './launch.js';

const url = '/admin/launch', SEES = ['super', 'settings', 'rules', 'plans', 'money', 'proof', 'content'];
/** The number beside the link in the menu: needed steps that are not finished, while nothing is open yet. */
export const launchCount = () => (liveNow().services ? 0 : L.left().length);
/** How a finished step is known. Only the first kind was looked at by the site itself. */
const known = (s) => (s.sign_ ? `Signed by ${s.sign_.who}. Done by ${s.sign_.person} on ${date(s.sign_.day)}. Proof: ${s.sign_.proof}` : s.how === 'check' ? 'Checked by the site' : 'Filled in. The site cannot tell whether it is right');
const bar = (n, of) => h`<progress class="progress" max="${of || 1}" value="${n}">${n} of ${of}</progress>`;

/** The next steps, on the overview. It goes away when the website is open. */
export function launchCard(a) {
  if (!maySee(a, ['super', 'settings'])) return ''; if (liveNow().services) return '';
  const must = L.list().filter((s) => s.must), left = must.filter((s) => !s.done);
  return card('Steps to go live', h`<p>${left.length ? `${must.length - left.length} of ${must.length} needed steps are done.` : 'Every needed step is done. You can go live.'}</p>${bar(must.length - left.length, must.length)}${left.length > 0 && h`<ul class="todo">${left.slice(0, 3).map((s) => h`<li><a href="${url}?open=${s.key}#${s.key}">${s.title}</a></li>`)}</ul>`}`, { more: left.length ? h`<a href="${url}">See all steps</a>` : h`<a href="/admin/go-live">Go live</a>` });
}

export function launchAdmin(admin, { show }) {
  const may = (req, res, next) => (maySee(req.admin, SEES) ? next() : res.status(403).send('Your role does not include the steps to go live. Ask a super admin.'));
  const signForm = (s, a, tried) => (!a.can(s.sign || 'super') ? h`<p class="fine">${s.sign === 'rules' ? 'Someone with the role Compliance staff or Super admin' : 'A super admin'} signs for this.</p>`
    : s.wait ? h`<p class="note">${s.wait}</p>` : h`<form method="post" action="${url}/${s.key}" class="form sign"><p><b>Sign that this is done</b></p><input type="hidden" name="seen" value="${L.seen(s)}"><div class="form cols">${field('Who did it', 'person', { value: tried.person ?? (s.who === 'lawyer' ? setting('launch_lawyer') : ''), hint: 'Name of the person or company', attrs: 'maxlength="120"' })}${field('On which day', 'day', { type: 'date', value: tried.day ?? now().slice(0, 10), attrs: `max="${now().slice(0, 10)}"` })}</div>${field('Where the proof is', 'proof', { value: tried.proof, hint: 'For example the name of the letter or report, and where you keep it. Never write a password here.', attrs: 'maxlength="300"' })}<label class="check"><input type="checkbox" name="sure" value="1" required> <span>I have seen this proof, and it is true</span></label><button class="btn small" name="do" value="sign">Sign</button></form>`);
  const step = (s, a, tried, open) => h`<li id="${s.key}" class="${s.done ? 'done' : ''}"><span class="tick">${icon('check')}</span><details ${raw(open ? 'open' : '')}><summary><b>${s.title}</b><small>${s.done ? known(s) : s.again ? 'Something changed since this was signed, so it has to be done again' : L.whoName(s.who)}${s.note && `. ${s.note}`}</small>${!s.must && !s.done && s.stage !== 'after' && h`<span class="tag">Can wait</span>`}</summary>
<div class="step"><p>${s.why}</p>${!s.done && h`<ol>${s.do.map((x) => h`<li>${x}</li>`)}</ol>`}<p>${maySee(a, s.can) ? h`<a class="btn small ${s.done || s.how === 'word' ? 'plain' : ''}" href="${s.url}">Open the page</a>` : h`<small>The page for this needs a permission that you do not have. A super admin can open it.</small>`}</p>
${s.how === 'word' && (s.done ? a.can(s.sign || 'super') && h`<form method="post" action="${url}/${s.key}"><button class="btn small plain" name="do" value="undo">This is not done after all</button></form>` : signForm(s, a, tried))}</div></details></li>`;
  const page = (req, msg = '', failed = {}) => {
    const a = req.admin, all = L.list(), must = all.filter((s) => s.must), left = must.filter((s) => !s.done), live = liveNow().services > 0, who = Object.hasOwn(L.WHO, req.query.who) ? req.query.who : '', every = req.query.show === 'all';
    const list = all.filter((s) => (!who || s.who === who) && (every || !s.done || s.key === failed.key)), next = failed.key || req.query.open || (!who && left[0]?.key);
    const go = (o) => { const q = new URLSearchParams(Object.entries({ who, show: every ? 'all' : '', ...o }).filter(([, v]) => v)).toString(); return q ? `${url}?${q}` : url; }, chip = (t, o, on) => h`<a href="${go(o)}" ${raw(on ? 'aria-current="true"' : '')}>${t}</a>`;
    return show(req, 'Steps to go live', h`${card(live ? 'The website is open' : left.length ? `${left.length} ${left.length === 1 ? 'step' : 'steps'} left before you can go live` : 'Everything needed is done', h`<p>${must.length - left.length} of ${must.length} needed steps are done.${all.length > must.length && ` Another ${all.filter((s) => !s.must && !s.done).length} can wait until later.`}</p>${bar(must.length - left.length, must.length)}
${left.length ? live && h`<p class="note warn">Some needed steps are open again. Look at them soon.</p>` : a.can('super') ? h`<p><a class="btn" href="/admin/go-live">${live ? 'Open Go live' : 'Go live'}</a></p>` : h`<p>A super admin can press Go live.</p>`}<p class="fine">"Checked by the site" means that the site tested it. "Filled in" and "Signed" mean that a person said so, because the site cannot see it.</p>`)}
${a.can('super') && card('Approval settings', h`<form class="form" method="post" action="${url}/approval-settings">
<p>One person can complete both steps if they have the required permissions. Each decision is recorded. Choosing two people requires an independent reviewer.</p>
${select('Withdrawals and loan payouts', 'money', [[1, 'Two people'], [0, 'One person']], Number(twoPerson()))}
${select('Outreach, content, supplier terms and advertising', 'reviews', [[1, 'Two people'], [0, 'One person']], Number(separateReviewer()))}
<button class="btn small">Save approval settings</button></form>`)}
<nav class="seg crm-tabs" aria-label="Which steps">${chip('What is left', { show: '' }, !every)}${chip('Everything', { show: 'all' }, every)}</nav><nav class="seg crm-tabs" aria-label="Who does it">${chip('Everyone', { who: '' }, !who)}${Object.keys(L.WHO).map((k) => chip(L.whoName(k), { who: k }, who === k))}</nav>
${!list.length && h`<p class="note good">Nothing is left here.</p>`}${Object.entries(L.STAGES).map(([k, [title, about]]) => { const mine = list.filter((s) => s.stage === k), of = all.filter((s) => s.stage === k); return mine.length > 0 && card(title, h`<p>${about}</p><ul class="ready steps">${mine.map((s) => step(s, a, s.key === failed.key ? failed.body : {}, s.key === next))}</ul>`, { more: h`<small>${of.filter((s) => s.done).length} of ${of.length} done</small>` }); })}
${a.can('super') && h`<details class="edit"><summary><b>Name of your lawyer</b> ${setting('launch_lawyer') || 'Not entered'}</summary><form method="post" action="${url}" class="form">${field('Name', 'lawyer', { value: setting('launch_lawyer'), optional: true, hint: 'Shown on this page only, beside the steps for the lawyer.', attrs: 'maxlength="80"' })}<button class="btn small">Save</button></form></details>`}`, msg);
  };
  admin.get('/launch', may, (req, res) => res.send(page(req)));
  admin.post('/launch', may, (req, res) => { if (!req.admin.can('super')) return res.status(403).send('Only a super admin can change this.'); setSetting('launch_lawyer', String(req.body.lawyer || '').trim().slice(0, 80)); audit(req.admin, 'Changed the name of the lawyer', setting('launch_lawyer')); return res.redirect(303, `${url}?ok=1`); });
  admin.post('/launch/approval-settings', may, limit('approval-settings', 10, 10), (req, res) => {
    if (!req.admin.can('super')) return res.status(403).send('Only a super admin can change this.');
    const { money, reviews } = req.body;
    if (![money, reviews].every((v) => v === '0' || v === '1')) return res.status(400).send('Select both approval settings.');
    try {
      whole(() => {
        saveRules(req.admin.id, { two_person: money });
        setSetting('review_two_person', reviews);
        audit(req.admin, 'Changed outreach review policy', reviews === '0' ? 'One person' : 'Two people');
      });
    } catch (e) {
      if (!e.status) throw e;
      return res.status(e.status).send(page(req, note('bad', e.message)));
    }
    return res.redirect(303, `${url}?ok=1`);
  });
  admin.post('/launch/:key', may, limit('launch', 60, 10), (req, res) => {
    try { if (req.body.do === 'undo') L.undo(req.params.key, req.admin); else L.sign(req.params.key, req.body, req.admin); } catch (e) { if (!e.status) throw e; return res.status(e.status).send(page(req, note('bad', e.message), { key: req.params.key, body: req.body })); }
    return res.redirect(303, `${url}?ok=1&show=all#${req.params.key}`);
  });
}
