/**
 * How sales emails leave. `own` is the default: the email that is already set up under Settings (SMTP, or the Microsoft 365 mailbox), the same as for newsletters.
 * A separate service can be chosen under Email campaigns, Sending. `simulated` sends nothing at all and is for tests. Nothing leaves before Go live.
 */
import { Router, raw } from 'express';
import crypto from 'node:crypto';
import { resolveTxt } from 'node:dns/promises';
import { setting, setSetting, now, one } from './db.js';
import { SITE_URL } from './env.js';
import { compose, ownRoutes, sendOwn } from './mail.js';
import { addSwitch } from './go-live.js';
import { PRODUCTS, getCopy } from './approvals.js';
import { getItem } from './outreach.js';
import { date } from './html.js';

/** cold: the service allows a first email to someone who did not ask for it. optIn: it asks that every receiver agreed first. quiet: it does not report what was delivered. dkim: where its key is published. */
export const SERVICES = {
  own: { name: 'The email you already set up', cold: false, optIn: false, quiet: true, dkim: ['selector1', 'selector2', 'default', 'google', 'k1'] },
  simulated: { name: 'Simulated: nothing is sent', cold: true, optIn: false },
  resend: { name: 'Resend', cold: false, optIn: true, dkim: ['resend'] },
};
export const service = () => { const key = Object.hasOwn(SERVICES, setting('sales_mail_provider')) ? setting('sales_mail_provider') : 'own'; return { key, ...SERVICES[key] }; };
/** First emails to someone who never contacted us, from our own address: how many a day a super admin allows. 0 is none. */
const firstMax = () => Math.min(20, Math.max(0, Math.floor(Number(setting('first_day_max'))) || 0));
export const coldOk = () => !!service().cold || (service().key === 'own' && firstMax() > 0);
/** Whether today's number of first emails from our own address is used up. */
export const coldFull = () => service().key === 'own' && one("SELECT count(*) n FROM outreach_items i JOIN crm_people p ON p.id=i.person_id JOIN crm_deals d ON d.id=i.deal_id WHERE i.channel='email' AND i.purpose='sales' AND i.state IN ('sending','sent','unknown') AND coalesce(i.sent,i.updated)>? AND p.inbound IS NULL AND NOT EXISTS(SELECT 1 FROM consents c WHERE c.person_id=p.id AND c.channel='email' AND c.purpose=d.line AND c.withdrawn IS NULL)", new Date(Date.now() - 864e5).toISOString()).n >= firstMax();
/** The address that sales emails come from. */
export const sender = () => (service().key === 'own' ? ownRoutes()[0]?.from || '' : setting('sales_mail_from'));
const root = new URL(SITE_URL).hostname.replace(/^www\./, '');
export const domainOf = (from) => String(from || '').split('@')[1]?.toLowerCase() || '';
/** Marketing has a subdomain of its own, so that a problem there never touches emails about someone's account. */
export const badSender = (from) => (!/^[a-z0-9._-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(from || '') ? 'Give the full sender address.' : !domainOf(from).endsWith(`.${root}`) || domainOf(from) === `www.${root}` ? `Use an address on a subdomain of its own, such as team@news.${root}.` : '');
const dns = () => { try { return JSON.parse(setting('sales_mail_dns')); } catch { return null; } };
const FREE = /@(gmail|googlemail|outlook|hotmail|live|msn|yahoo|ymail|aol|icloud|gmx|proton|protonmail)\./i;
/** What is still missing before a real sales email can leave, or ''. */
export function mailMissing() {
  const s = service(), d = dns(), from = sender();
  if (s.key === 'simulated') return 'Sending is set to the simulation, so nothing leaves. Change it under Email campaigns, Sending.';
  if (s.key === 'own') return !from ? 'No email is set up yet. Connect Microsoft 365 or SMTP under Settings.' : FREE.test(from) ? `${from} is a free address. Sales emails need an address on your own domain.` : !setting('postal_address') ? 'The postal address of the company is missing. Add it under Settings.' : '';
  if (!setting('sales_mail_key')) return `The key for ${s.name} is missing.`; if (!setting('sales_mail_hook')) return `The signing secret for reports from ${s.name} is missing.`;
  if (badSender(from)) return badSender(from); if (!setting('postal_address')) return 'The postal address of the company is missing. Add it under Settings.';
  return d?.domain === domainOf(from) && d.ok ? '' : 'The records that prove who sends (SPF, DKIM and DMARC) are not confirmed yet. Check them under Email campaigns, Sending.';
}
const bySetting = (key, name, ready) => addSwitch({ key, name, service: 'outreach', ready, isOn: () => setting(key) === '1', set: (on) => setSetting(key, on ? '1' : '0') });
bySetting('mail_on', 'Email follow-up', mailMissing);
// This one asks for more, because cold email is off unless somebody wants it on purpose.
bySetting('cold_on', 'Cold email', () => (setting('cold_wanted') !== '1' ? 'Nobody asked for it. A super admin can do that under Email campaigns, Sending.' : mailMissing() || (coldOk() ? '' : service().key === 'own' ? 'The number of first emails a day is 0. Change it under Email campaigns, Sending.' : `${service().name} does not allow emails to people who did not agree first.`)));

/** Looks up the three public records. lookup is replaced in tests. */
export async function checkDomain(domain = domainOf(sender()), lookup = resolveTxt) {
  const has = async (names, re) => { for (const n of names) { try { if ((await lookup(n)).some((x) => re.test(x.join('')))) return true; } catch { /* not there */ } } return false; }, s = service().dkim || [];
  const [spf, dkim, dmarc] = await Promise.all([has([domain, `send.${domain}`], /^v=spf1\b/i), has(s.map((k) => `${k}._domainkey.${domain}`), /p=\S+/), has([`_dmarc.${domain}`, `_dmarc.${root}`], /^v=DMARC1\b/i)]);
  const r = { domain, at: now(), spf, dkim, dmarc, ok: spf && dkim && dmarc }; setSetting('sales_mail_dns', JSON.stringify(r)); return r;
}
export const lastCheck = dns;

// ---- The letter itself
const wrong = (message) => { throw Object.assign(new Error(message), { refused: true }); };
/** The first line of an approved text is its subject, so the subject is approved as well. */
export function readLetter(text) { const m = String(text || '').match(/^Subject:[ \t]*(\S[^\n]*)\n+([\s\S]+)$/i); return m ? { subject: m[1].trim(), body: m[2].trim() } : null; }
const firstName = (s) => (/^(visitor|not given)$|\(office\)$/i.test(s || '') ? '' : String(s || '').trim().split(/\s+/)[0].replace(/[^\p{L}\p{M}'’-]/gu, ''));
export const fill = (text, person) => String(text).replace(/ ?\{\{name\}\}/g, () => (firstName(person.name) ? ` ${firstName(person.name)}` : '')).trim();
/** Everything that would keep this text from leaving as a proper email. */
export function letterProblem(text) {
  const l = readLetter(text); if (!l) return 'The first line of the text must be the subject, such as "Subject: Your question about loans".';
  return /\{\{(?!name\}\})/.test(text) ? 'The text has a gap that nothing fills in. Only {{name}} is filled in.' : /^(re|fwd?)\s*:/i.test(l.subject) ? 'The subject may not look like an answer to something they wrote.' : '';
}
export function letter(item, person) {
  const text = getCopy(item.copy_id)?.text, l = readLetter(text), bad = letterProblem(text); if (bad) wrong(bad);
  const deal = one('SELECT line FROM crm_deals WHERE id=?', item.deal_id), yes = one("SELECT given,place FROM consents WHERE person_id=? AND channel='email' AND purpose=? AND withdrawn IS NULL ORDER BY id DESC LIMIT 1", person.id, deal?.line ?? ''), to = one('SELECT value FROM crm_points WHERE id=?', item.point_id)?.value; if (!to) wrong('The email address is gone.');
  const why = `This is an advertisement from ${setting('company_name')} about ${PRODUCTS[deal?.line]?.name.toLowerCase() || 'our services'}. ${yes ? `You receive it because you agreed to it on ${date(yes.given)} (${yes.place}).` : person.inbound ? 'You receive it because you contacted us.' : `You receive it because of your work. We have your address from: ${person.source}.`}`;
  // People can always tell whether a person or the assistant writes to them.
  const signed_ = item.actor_kind === 'ai' ? `\n\nThis email was prepared by the AI assistant of ${setting('company_name')}, and a person on our team read it before it was sent. To talk to a person, simply answer this email.` : item.campaign == null && item.actor_id ? `\n\n${one('SELECT name FROM admins WHERE id=?', item.actor_id)?.name || ''}\n${setting('company_name')}` : '';
  const m = compose({ subject: fill(l.subject, person).replace(/[\r\n]+/g, ' '), body: `Advertisement\n\n${fill(l.body, person)}${signed_}`, why }, to);
  if (!m.text.includes(why)) m.text = m.text.replace(/\nUnsubscribe: /, `\n${why}\nUnsubscribe: `);
  return { to, ...m, headers: { ...m.headers, 'Message-ID': `<wdc-${item.id}@${domainOf(sender()) || root}>` } };
}
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
/** For attempt() in src/outreach.js. An error with `refused` means that it surely was not sent. The supplier knows the number of the message, so asking twice never makes two emails. */
export async function post(item, person, { fetcher = fetch, wait = 1000, own = sendOwn } = {}) {
  const m = letter(item, person), s = service(); if (s.key === 'simulated') return `simulated-${item.id}`;
  const missing = mailMissing(); if (missing) wrong(missing);
  if (s.key === 'own') {
    const { 'Message-ID': messageId, ...headers } = m.headers;
    // Exchange may give an email another number. The second header keeps ours, so that a report about it finds the right one.
    try { return await own({ to: m.to, subject: m.subject, html: m.html, text: m.text, messageId, headers: { ...headers, 'X-Wdc-Item': messageId } }); }
    catch (e) { if (e.later && Date.now() - Date.parse(item.created) > 3 * 864e5) { delete e.later; e.refused = true; } throw e; }
  }
  let last;
  for (let i = 0; i < 2; i++) {
    if (i) await pause(wait);
    let r; try { r = await fetcher('https://api.resend.com/emails', { method: 'POST', signal: AbortSignal.timeout(15000), headers: { authorization: `Bearer ${setting('sales_mail_key')}`, 'content-type': 'application/json', 'idempotency-key': item.id }, body: JSON.stringify({ from: `${setting('company_name')} <${setting('sales_mail_from')}>`, to: [m.to], ...(setting('support_email') ? { reply_to: setting('support_email') } : {}), subject: m.subject, html: m.html, text: m.text, headers: m.headers, tags: [{ name: 'item', value: item.id }] }) }); } catch (e) { last = e; continue; }
    const b = await r.json().catch(() => ({})); if (r.ok && b.id) return b.id;
    last = new Error(`${s.name} answered ${r.status}. ${String(b.message || '').replace(/\S+@\S+/g, '(address)').slice(0, 200)}`); if (r.status < 500 && r.status !== 429 && r.status !== 409) { last.refused = true; break; } if (r.status === 429) last.refused = true;
  }
  throw last;
}

// ---- Reports from the service: delivered, bounced, complained
const same = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };
/** Signed the way Svix does it. A report older than five minutes is refused, so an old one cannot be played again. */
export function signed(headers, body, secret, at = Date.now()) {
  const id = headers['svix-id'], time = headers['svix-timestamp'], list = String(headers['svix-signature'] || '').split(' '); if (!id || !time || !secret || !(Math.abs(at / 1000 - Number(time)) < 300)) return false;
  const want = crypto.createHmac('sha256', Buffer.from(secret.replace(/^whsec_/, ''), 'base64')).update(`${id}.${time}.${body}`).digest('base64'); return list.some((x) => x.startsWith('v1,') && same(x.slice(3), want));
}
let hear = () => {};
/** f({ event, item, kind: 'delivered' | 'bounced' | 'complained' | 'other' }) */
export const onReport = (f) => { hear = f; };
export const mailHook = Router();
mailHook.post('/sales-mail', raw({ type: () => true, limit: '200kb' }), (req, res) => {
  const body = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : ''; if (!signed(req.headers, body, setting('sales_mail_hook'))) return res.sendStatus(403);
  let d; try { d = JSON.parse(body); } catch { return res.sendStatus(400); }
  const tag = Array.isArray(d.data?.tags) ? d.data.tags.find((x) => x.name === 'item')?.value : d.data?.tags?.item, item = (tag && getItem(String(tag))) || (d.data?.email_id && one('SELECT * FROM outreach_items WHERE supplier_ref=?', String(d.data.email_id)));
  // Something that this program did not send, or that was deleted.
  if (!item) return res.sendStatus(200);
  const kind = { 'email.delivered': 'delivered', 'email.bounced': d.data?.bounce?.type && !/permanent/i.test(d.data.bounce.type) ? 'other' : 'bounced', 'email.complained': 'complained' }[d.type]; if (kind) hear({ event: `mail:${req.headers['svix-id']}`, item, kind });
  return res.sendStatus(200);
});
