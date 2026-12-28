/**
 * Email follow-up. A campaign has steps, and each person in it has a place. Every single message waits for a person on the approval list; nothing here writes or approves by itself.
 * Whether someone may still get the next step is worked out from the records each time, so a missed event or a restart changes nothing.
 */
import { all, one, run, now, setting, audit } from './db.js';
import { on } from './signals.js';
import * as C from './crm.js';
import { PRODUCTS, AUDIENCES, getCopy, saveCopy } from './approvals.js';
import { mayContact, stopped, PASSING } from './outreach-gate.js';
import { prepare, attempt, getItem, supplierSays } from './outreach.js';
import { post, letterProblem, service, coldOk, coldFull, onReport } from './sales-mail.js';
import { codeOf } from './suppression.js';
import { office, wall, workday, weekday, addDays } from './worktime.js';
import { tellSales } from './sales.js';

const wrong = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const later = (h) => new Date(Date.now() + h * 36e5).toISOString();
export const CONDITIONS = { always: 'Always', delivered: 'Only if the step before was delivered', not_talking: 'Only if we are not talking yet' };
export const CSTATES = { draft: 'Draft', running: 'Running', paused: 'Paused', ended: 'Ended' };
export const getCampaign = (id) => one('SELECT * FROM campaigns WHERE id=?', Number(id) || 0);
export const steps = (campaign) => all('SELECT * FROM campaign_steps WHERE campaign_id=? ORDER BY pos', campaign);
const getRun = (id) => one('SELECT * FROM campaign_people WHERE id=?', id);
export const approvedNow = (number) => one("SELECT * FROM copy_blocks WHERE number=? AND state='approved'", number);

// ---- Making a campaign
export function saveCampaign(b, admin, id = null) {
  const t = (k, n = 200) => String(b[k] ?? '').trim().slice(0, n), old = id && getCampaign(id), num = (k, lo, hi, name) => { const n = Number(b[k]); if (b[k] === '' || !(n >= lo && n <= hi)) wrong(`${name}: choose a number from ${lo} to ${hi}.`); return n; };
  if (old && !['draft', 'paused'].includes(old.state)) wrong('Pause the campaign before you change it.', 409); if (!t('name', 100)) wrong('Give the campaign a name.');
  if (!Object.hasOwn(PRODUCTS, b.line) || !Object.hasOwn(AUDIENCES, b.audience)) wrong('Choose a product and an audience.');
  if (old && (old.line !== b.line || old.audience !== b.audience) && one('SELECT 1 FROM campaign_people WHERE campaign_id=?', old.id)) wrong('People were added already, so the product and the audience stay as they are.', 409);
  const cold = b.cold === '1' ? 1 : 0; if (cold && b.audience === 'private') wrong('Cold email is never for private people.'); if (cold && !t('supplier')) wrong('Write which agreement with the address supplier allows this use.');
  const list = [0, 1, 2, 3, 4].map((i) => ({ copy: Number(b[`copy${i}`]) || 0, wait: Number(b[`wait${i}`]) || 0, only: b[`only${i}`] })).filter((s) => s.copy);
  if (!list.length) wrong('Choose at least one text.'); if (new Set(list.map((s) => s.copy)).size < list.length) wrong('Use each text once.');
  list.forEach((s, i) => { const c = approvedNow(s.copy); if (!c || c.product !== b.line) wrong(`Step ${i + 1}: choose an approved text for this product.`); if (letterProblem(c.text)) wrong(`Step ${i + 1}: ${letterProblem(c.text)}`); if (i && !(s.wait >= 1 && s.wait <= 60)) wrong(`Step ${i + 1}: wait 1 to 60 working days.`); if (!Object.hasOwn(CONDITIONS, s.only)) wrong('Choose a condition.'); });
  const v = [t('name', 100), b.line, b.audience, cold, t('supplier', 500), num('task_days', 1, 30, 'Days until a task'), num('rest_days', 7, 730, 'Days of rest'), num('day_max', 1, 500, 'Emails each day'), num('max_bounce', 0.1, 10, 'Bounces'), num('max_complaint', 0.01, 0.3, 'Spam reports'), num('max_optout', 0.1, 20, 'Opt-outs')];
  return C.whole(() => {
    const n = old ? old.id : Number(run('INSERT INTO campaigns(name,line,audience,cold,supplier,task_days,rest_days,day_max,max_bounce,max_complaint,max_optout,created_by,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)', ...v, admin.id, now(), now()).lastInsertRowid);
    if (old) run('UPDATE campaigns SET name=?,line=?,audience=?,cold=?,supplier=?,task_days=?,rest_days=?,day_max=?,max_bounce=?,max_complaint=?,max_optout=?,updated=? WHERE id=?', ...v, now(), n);
    run('DELETE FROM campaign_steps WHERE campaign_id=?', n); list.forEach((s, i) => run('INSERT INTO campaign_steps(campaign_id,pos,wait,copy_number,only_if) VALUES(?,?,?,?,?)', n, i + 1, i ? s.wait : 0, s.copy, i ? s.only : 'always'));
    audit(admin, 'Saved an email campaign', `Campaign ${n}`); return n;
  });
}
export function setState(c, to, admin, why = '') {
  const said = String(why || '').trim().slice(0, 300); if (!{ running: ['draft', 'paused'], paused: ['running'], ended: ['draft', 'running', 'paused'] }[to]?.includes(c.state)) wrong('That is not possible now.', 409);
  if (to === 'running' && c.state === 'paused' && !said) wrong('Write what was looked at before it goes on.');
  // Starting again counts from zero, so that the old numbers do not stop it at once.
  run('UPDATE campaigns SET state=?,why=?,health_from=CASE WHEN ?=\'running\' THEN ? ELSE health_from END,updated=? WHERE id=?', to, said || null, to, now(), now(), c.id); if (admin) audit(admin, `Email campaign: ${CSTATES[to].toLowerCase()}`, `Campaign ${c.id}. ${said}`);
  if (to === 'ended') for (const r of all("SELECT * FROM campaign_people WHERE campaign_id=? AND state='active'", c.id)) stopRun(r, 'The campaign ended.');
}
/** Cold: we found them, and they never agreed. */
const agreed = (p, line) => !!one("SELECT 1 FROM consents WHERE person_id=? AND channel='email' AND purpose=? AND withdrawn IS NULL", p.id, line);
export const isCold = (p, line) => !p.inbound && !agreed(p, line);
/** Adds one deal. Returns '' or why not. */
export function enrol(c, dealId, admin) {
  const d = C.getDeal(dealId), p = d && C.getPerson(d.person_id); if (!d || !C.maySeePerson(admin, p.id)) return 'Deal not found.'; if (c.state === 'ended') return 'The campaign ended.';
  if (d.line !== c.line) return 'Their deal is about another product.'; if (p.audience !== c.audience) return `They are not ${AUDIENCES[c.audience].toLowerCase()}.`; if (['customer', 'closed'].includes(d.stage)) return 'Their deal is finished.';
  if (p.opted_out) return 'They asked us not to contact them.'; if (p.paused) return 'Selling to them is paused.'; if (deadAddress(p)) return 'Their email address does not work.'; if (!C.pointsOf(p.id).some((x) => x.kind === 'email')) return 'There is no email address.';
  if (isCold(p, c.line) && !c.cold) return 'They did not contact us and did not agree. Only a campaign for cold email may include them.';
  if (one("SELECT 1 FROM campaign_people WHERE person_id=? AND (campaign_id=? OR state='active')", p.id, c.id)) return 'They are in this campaign, or in another one, already.'; if (one('SELECT 1 FROM campaign_people WHERE person_id=? AND rest_until>?', p.id, now())) return 'They rest after an earlier campaign.';
  run('INSERT INTO campaign_people(campaign_id,person_id,deal_id,next_at,added_by,created,updated) VALUES(?,?,?,?,?,?,?)', c.id, p.id, d.id, now(), admin.id, now(), now()); C.event(p.id, `Added to the email campaign "${c.name}".`, { deal: d.id, admin: admin.id }); return '';
}

// ---- Who has to be left alone
const deadAddress = (p) => C.pointsOf(p.id).some((x) => x.kind === 'email' && one('SELECT 1 FROM mail_dead WHERE code=?', x.code));
/** Why this person gets nothing more, or ''. Any answer, booking, opt-out, complaint or bounce ends it. */
export function whyStop(r) {
  const p = C.getPerson(r.person_id), d = C.getDeal(r.deal_id), c = getCampaign(r.campaign_id); if (!p || !d) return 'The record is gone.';
  if (p.opted_out) return 'They asked us to stop.'; if (deadAddress(p)) return 'Their email address does not work.';
  const t = one("SELECT max(t.category='complaint') bad,count(*) n FROM messages m JOIN tickets t ON t.id=m.ticket_id JOIN inbox i ON i.ticket_id=t.id WHERE i.person_id=? AND m.author='customer' AND m.intake=0 AND m.created>=?", p.id, r.created);
  if (t.bad) return 'They made a complaint.'; if (t.n) return 'They answered.'; if (p.paused) return 'Selling to them is paused.';
  if (one("SELECT 1 FROM crm_meetings WHERE person_id=? AND created>=? AND status<>'cancelled'", p.id, r.created) || one("SELECT 1 FROM sales_calls s JOIN crm_refs x ON x.lead_id=s.lead_id WHERE x.person_id=? AND s.created>=? AND s.status<>'cancelled'", p.id, r.created)) return 'They booked a meeting.';
  return ['customer', 'closed'].includes(d.stage) ? 'Their deal is finished.' : c.state === 'ended' ? 'The campaign ended.' : '';
}
export function stopRun(r, why) {
  C.whole(() => {
    if (!run("UPDATE campaign_people SET state='stopped',why=?,updated=? WHERE id=? AND state='active'", why, now(), r.id).changes) return;
    run("UPDATE mail_reviews SET state='stopped',updated=? WHERE run_id=? AND state='waiting'", now(), r.id);
    for (const { item_id } of all("SELECT item_id FROM mail_reviews WHERE run_id=? AND item_id IS NOT NULL", r.id)) cancelItem(item_id, why);
    C.event(r.person_id, `Email follow-up stopped. ${why}`, { deal: r.deal_id });
  });
}
const cancelItem = (id, why) => run("UPDATE outreach_items SET state='cancelled',why=?,updated=? WHERE id=? AND state='waiting'", why, now(), id).changes;
on('reply', ({ person }) => { for (const r of all("SELECT * FROM campaign_people WHERE person_id=? AND state='active'", person)) stopRun(r, whyStop(r) || 'They answered.'); });

// ---- Health
const mark = (campaign, kind, item) => run('INSERT OR IGNORE INTO campaign_marks(campaign_id,kind,item_id,created) VALUES(?,?,?,?)', campaign, kind, item, now()).changes;
export function health(c, since = null) {
  const n = (kind) => one('SELECT count(*) n FROM campaign_marks WHERE campaign_id=? AND kind=? AND created>=?', c.id, kind, since || '').n, sent = one("SELECT count(*) n FROM outreach_items WHERE campaign=? AND channel='email' AND state IN ('sent','unknown') AND coalesce(sent,updated)>=?", String(c.id), since || '').n;
  return { sent, delivered: n('delivered'), bounced: n('bounced'), complained: n('complained'), optout: n('optout') };
}
/** One spam report among a few emails is already above any level, so a person looks. Bounces and opt-outs count from 20 emails, or from the third one. */
function checkHealth(c) {
  if (c.state !== 'running') return; const x = health(c, c.health_from), rate = (n) => (x.sent ? (n / x.sent) * 100 : n ? 100 : 0), over = (n, most) => rate(n) >= most && (x.sent >= 20 || n >= 3);
  const why = x.complained && rate(x.complained) >= c.max_complaint ? `Spam reports: ${x.complained} of ${x.sent}.` : over(x.bounced, c.max_bounce) ? `Bounces: ${x.bounced} of ${x.sent}.` : over(x.optout, c.max_optout) ? `Opt-outs: ${x.optout} of ${x.sent}.` : '';
  if (why) { setState(c, 'paused', null, `Paused by itself. ${why}`); tellSales(c.created_by, `The campaign "${c.name}" paused itself`, why, `/admin/inbox/campaigns/${c.id}`); }
}
/** A report from the email service. The same one counts once. */
export function heard({ event, item, kind }) {
  if (!supplierSays(item.id, event, kind) || kind === 'other') return;
  const c = getCampaign(item.campaign); if (c) mark(c.id, kind, item.id);
  // An email that was reported surely arrived there.
  if (kind !== 'other' && item.state === 'unknown') arrived(item.id);
  if (kind === 'bounced') { for (const x of C.pointsOf(item.person_id)) if (x.id === item.point_id) run('INSERT OR IGNORE INTO mail_dead VALUES(?,?,?)', x.code, 'It bounced', now()); C.addTask(item.person_id, 'The email address does not work. Correct it', workday(1), { deal: item.deal_id }); }
  if (kind === 'complained') C.optOut(item.person_id, { reason: 'They reported our email as spam.' });
  for (const r of all("SELECT * FROM campaign_people WHERE person_id=? AND state='active'", item.person_id)) { const why = whyStop(r); if (why) stopRun(r, why); }
  if (c) checkHealth(getCampaign(c.id));
}
onReport(heard);
/** A bounce that came back to our own mailbox as a letter. */
export const bounced = (itemId, raw, to = '') => {
  // Without our number, the last sales email to the address that failed is meant.
  const item = getItem(itemId) || (to && one("SELECT i.* FROM outreach_items i JOIN crm_points p ON p.id=i.point_id WHERE p.code=? AND i.channel='email' AND i.purpose='sales' AND i.state IN ('sent','unknown') ORDER BY coalesce(i.sent,i.updated) DESC LIMIT 1", codeOf('email', to)));
  if (item && /\b(status:\s*)?5\.\d{1,3}\.\d{1,3}\b|\b55[0-4]\b/i.test(raw)) heard({ event: `letter:${item.id}`, item, kind: 'bounced' });
};

// ---- The steps
const passed = (iso, n) => { let day = wall(iso, office()).slice(0, 10); for (let left = n; left > 0;) { day = addDays(day, 1); if (weekday(day) < 6) left--; } return wall(now(), office()).slice(0, 10) >= day; };
const reviewsOf = (r) => all('SELECT * FROM mail_reviews WHERE run_id=? ORDER BY pos,again', r.id);
function advance(r) {
  const c = getCampaign(r.campaign_id), next = one('SELECT * FROM campaign_steps WHERE campaign_id=? AND pos=?', r.campaign_id, r.pos + 1); run('UPDATE campaign_people SET pos=pos+1,next_at=?,updated=? WHERE id=? AND pos=?', workday(next ? next.wait : c.task_days), now(), r.id, r.pos);
}
const runOf = (item) => one('SELECT p.* FROM campaign_people p JOIN mail_reviews v ON v.run_id=p.id WHERE v.item_id=?', item), reviewOf = (item) => one('SELECT * FROM mail_reviews WHERE item_id=?', item);
function arrived(item) { run("UPDATE outreach_items SET state='sent',why=NULL,sent=coalesce(sent,updated),updated=? WHERE id=? AND state='unknown'", now(), item); const r = runOf(item); if (r?.state === 'active' && reviewOf(item).pos === r.pos) advance(r); }
const task = (r, title) => { const d = C.getDeal(r.deal_id); C.addTask(r.person_id, title, now(), { deal: r.deal_id, owner: d?.owner_kind === 'person' ? d.owner_id : null }); };
/** Brings everyone to where they should be. Safe to repeat, also after a restart. */
export function sweep() {
  for (const r of all("SELECT * FROM campaign_people WHERE state='active' ORDER BY id")) {
    const why = whyStop(r); if (why) { stopRun(r, why); continue; }
    const c = getCampaign(r.campaign_id), mine = reviewsOf(r), last = mine.filter((v) => v.pos === r.pos).at(-1), item = last?.item_id && getItem(last.item_id), sent = mine.map((v) => v.item_id && getItem(v.item_id)).filter((x) => x?.state === 'sent').at(-1);
    if (item?.state === 'sent') { advance(r); continue; }
    if (item?.state === 'unknown') { if (mark(c.id, 'unsure', item.id)) task(r, 'Nobody knows whether an email arrived. Decide under Email campaigns, Approve emails'); continue; }
    if (['blocked', 'failed', 'cancelled'].includes(item?.state)) { stopRun(r, `A message was not sent. ${item.why || ''}`.trim()); if (item.state === 'failed') task(r, 'An email could not be sent. Look at the reason'); continue; }
    if (sent && passed(sent.sent, c.task_days) && mark(c.id, 'task', `person-${r.id}`)) task(r, `No answer in ${c.task_days} working days. Decide what to do next`);
    if (last || c.state !== 'running' || r.next_at > now()) continue;
    const s = one('SELECT * FROM campaign_steps WHERE campaign_id=? AND pos=?', c.id, r.pos);
    if (!s) { run("UPDATE campaign_people SET state='finished',why='No answer. They rest now.',rest_until=?,updated=? WHERE id=?", later(c.rest_days * 24), now(), r.id); continue; }
    const fits = s.only_if === 'delivered' ? sent?.supplier_status === 'delivered' || (service().quiet && !!sent && sent.supplier_status !== 'bounced') : s.only_if === 'not_talking' ? ['new', 'allowed'].includes(C.getDeal(r.deal_id).stage) : true, copy = approvedNow(s.copy_number); if (!copy) continue;
    run('INSERT OR IGNORE INTO mail_reviews(run_id,pos,copy_id,state,created,updated) VALUES(?,?,?,?,?,?)', r.id, r.pos, copy.id, fits ? 'waiting' : 'skipped', now(), now()); if (!fits) advance(r);
  }
  // Opt-outs count for the campaign that wrote last, also after its last step.
  for (const r of all('SELECT r.* FROM campaign_people r JOIN crm_people p ON p.id=r.person_id WHERE p.opted_out>=r.created')) {
    const x = one("SELECT id FROM outreach_items WHERE person_id=? AND campaign=? AND state='sent' ORDER BY sent DESC LIMIT 1", r.person_id, String(r.campaign_id));
    if (x && !one("SELECT 1 FROM campaign_marks WHERE item_id=? AND kind='complained'", x.id) && mark(r.campaign_id, 'optout', x.id)) checkHealth(getCampaign(r.campaign_id));
  }
}

// ---- The approval list
export const getReview = (id) => one('SELECT v.*,r.campaign_id,r.person_id,r.deal_id,r.state rstate FROM mail_reviews v JOIN campaign_people r ON r.id=v.run_id WHERE v.id=?', Number(id) || 0);
/** Checks that hold for email on top of mayContact(). They are asked at the approval and again just before sending. */
export const mailProblems = (r, copyId) => { const c = getCampaign(r.campaign_id); return problems(C.getPerson(r.person_id), c.line, copyId, c); };
/** The same for any email. Without copyId the words are not looked at. c: the campaign, if there is one. */
export function problems(p, line, copyId, c = null) {
  const out = [], s = service(), bad = copyId ? letterProblem(getCopy(copyId)?.text) : '', cold = isCold(p, line);
  if (bad) out.push(bad); if (setting('mail_on') !== '1') out.push('Email follow-up is not live yet. A super admin turns it on under Go live.'); if (!setting('postal_address')) out.push('The postal address of the company is missing.'); if (deadAddress(p)) out.push('This email address does not work.');
  if (c && c.audience !== p.audience) out.push('This person is no longer of the kind that the campaign is for.');
  if (s.optIn && !agreed(p, line)) out.push(`${s.name} asks that every receiver agreed first, and there is no consent on record.`);
  if (cold) { if (p.audience === 'private') out.push('Cold email is never for private people.'); if ((c && !c.cold) || setting('cold_on') !== '1') out.push(c && !c.cold ? 'This campaign is not for people who never contacted us.' : 'Cold email is switched off, so nobody may write first to someone who never contacted us. A super admin decides that under Email campaigns, Sending.'); if (c && !c.supplier) out.push('Nobody noted that the address supplier allows this use.'); if (!coldOk()) out.push(`${s.name} does not allow cold email.`); }
  return out;
}
/** All checks for one message, without writing to the log. */
export const checks = (v, admin) => [...mayContact(v.deal_id, 'email', v.campaign_id, getCopy(v.copy_id)?.text ?? '', { actor: actorOf(v, admin), save: false }).reasons.filter((x) => !PASSING.has(x.code)).map((x) => x.reason), ...mailProblems(v, v.copy_id)];
const open = (v) => { if (!v || v.state !== 'waiting' || v.rstate !== 'active') wrong('This message is not waiting any more.', 409); const r = getRun(v.run_id), why = whyStop(r); if (why) { stopRun(r, why); wrong(`Follow-up stopped for this person. ${why}`, 409); } return r; };
/** Emails for a deal that AI handles leave in the name of the assistant, after a sales manager read them. */
const actorOf = (v, admin) => (C.getDeal(v.deal_id)?.owner_kind === 'ai' ? { kind: 'ai' } : { kind: 'person', id: admin.id });
export function approve(v, admin) {
  const r = open(v), c = getCampaign(v.campaign_id); if (actorOf(v, admin).kind === 'ai' && !C.isManager(admin)) wrong('AI handles this deal. A sales manager approves its emails, or you take the deal over first.', 403); if (c.state !== 'running') wrong('The campaign is not running.', 409);
  const bad = mailProblems(v, v.copy_id); if (bad.length) wrong(bad.join(' '), 409);
  return C.whole(() => {
    const p = prepare({ deal: r.deal_id, channel: 'email', campaign: c.id, copyId: v.copy_id, key: `campaign ${c.id}, person ${r.id}, step ${v.pos}, try ${v.again}`, actor: actorOf(v, admin) }); if (!p.item) return p;
    run("UPDATE mail_reviews SET state='approved',item_id=?,by_id=?,updated=? WHERE id=? AND state='waiting'", p.item.id, admin.id, now(), v.id); return p;
  }).item || wrong(checks(v, admin).join(' ') || 'This may not be sent now.', 409);
}
export function skip(v, admin) { const r = open(v); C.whole(() => { run("UPDATE mail_reviews SET state='skipped',by_id=?,updated=? WHERE id=?", admin.id, now(), v.id); advance(r); }); }
/** Other words for this one person. A second person approves them under Approved words before they can leave. */
export function edit(v, text, admin) {
  open(v); const c = getCopy(v.copy_id), bad = letterProblem(text); if (bad) wrong(bad); if (String(text).trim() === c.text) wrong('Nothing was changed.');
  const s = saveCopy({ name: `${c.name.slice(0, 90)}, for deal ${v.deal_id}`, product: c.product, language: c.language, text }, admin); if (s.claims) wrong(s.claims[0]); run('UPDATE mail_reviews SET copy_id=?,updated=? WHERE id=?', s.copy.id, now(), v.id);
}
/** After a restart or a lost connection, a person decides. Nothing is sent twice by itself. */
export function decide(v, did, admin) {
  const item = getItem(v?.item_id), r = v && getRun(v.run_id); if (item?.state !== 'unknown') wrong('This was decided already.', 409); audit(admin, did === 'arrived' ? 'Said that an email arrived' : 'Asked to send an email again', `Item ${item.id}`);
  if (did === 'arrived') return arrived(item.id); if (r.state !== 'active') wrong('Follow-up for this person has ended.', 409);
  return run('INSERT OR IGNORE INTO mail_reviews(run_id,pos,again,copy_id,created,updated) VALUES(?,?,?,?,?,?)', r.id, v.pos, v.again + 1, v.copy_id, now(), now());
}

// ---- Sending
let busy = false;
/** Once a minute. send(item, person) is replaced in tests. */
export async function runMail(send = post) {
  if (busy) return; busy = true;
  try {
    sweep(); if (setting('mail_on') !== '1') return;
    for (const { id } of all("SELECT i.id FROM outreach_items i JOIN mail_reviews v ON v.item_id=i.id WHERE i.state='waiting' AND i.channel='email' AND i.send_at<=? ORDER BY i.send_at LIMIT 20", now())) {
      const r = runOf(id), c = r && getCampaign(r.campaign_id); if (!r || c.state !== 'running' || stopped(['all', 'channel:email', `campaign:${c.id}`])) continue;
      if (one("SELECT count(*) n FROM outreach_items WHERE campaign=? AND state IN ('sending','sent','unknown') AND coalesce(sent,updated)>?", String(c.id), later(-24)).n >= c.day_max) continue; if (isCold(C.getPerson(r.person_id), c.line) && coldFull()) continue;
      const x = await attempt(id, () => {
        // The last look, in the same step as sending: an answer or an opt-out of this very second still counts.
        const fresh = getRun(r.id), no = fresh?.state !== 'active' ? fresh?.why || 'Follow-up was stopped.' : whyStop(fresh) || (getCampaign(c.id).state !== 'running' ? 'The campaign was paused.' : '') || mailProblems(fresh, getItem(id).copy_id).join(' ');
        if (no) throw Object.assign(new Error(no), { refused: true }); return send(getItem(id), C.getPerson(r.person_id));
      });
      if (x.state === 'waiting') run('UPDATE outreach_items SET send_at=? WHERE id=?', later(1), id);
      if (x.state === 'sent') { C.event(r.person_id, `Email sent, step ${r.pos} of "${c.name}".`, { deal: r.deal_id }); const d = C.getDeal(r.deal_id); if (d.stage === 'allowed' || d.stage === 'new') { if (d.stage === 'new' && !C.canMove(d, 'allowed')) C.move(d.id, 'allowed', { why: 'A first approved message was sent.' }); } }
    }
    sweep();
  } finally { busy = false; }
}
/** Emails that wait for someone's decision, beside the menu. */
export const waitingFor = (admin) => all(`SELECT v.*,r.campaign_id,r.person_id,r.deal_id,r.state rstate,c.name campaign,c.state cstate FROM mail_reviews v JOIN campaign_people r ON r.id=v.run_id JOIN campaigns c ON c.id=r.campaign_id JOIN crm_deals d ON d.id=r.deal_id LEFT JOIN outreach_items i ON i.id=v.item_id WHERE r.state='active' AND (v.state='waiting' OR (i.state='unknown' AND NOT EXISTS(SELECT 1 FROM mail_reviews w WHERE w.run_id=v.run_id AND w.pos=v.pos AND w.again>v.again))) AND ${C.seesDeal(admin)} ORDER BY v.id LIMIT 200`);
