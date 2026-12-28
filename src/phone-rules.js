/** Rules for calls, texts and WhatsApp that come on top of the rules for all outreach. They are part of mayContact(), so nothing can go around them. */
import { all, one, run, now, setting, audit } from './db.js';
import { addCheck } from './outreach-gate.js';
import { codeOf, normal } from './suppression.js';
import { wall } from './worktime.js';

const wrong = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
export const ON = { call: 'phone_on', sms: 'texts_on', whatsapp: 'whatsapp_out_on' };
const PREFIX = { US: '+1', CA: '+1', GB: '+44' };
/** National do-not-call lists we must compare with, and how many days a comparison counts: { US: 31 }. */
export const lists = () => Object.fromEntries(setting('phone_lists').split(',').map((x) => x.trim().split(':')).filter(([c, d]) => /^[A-Z]{2}$/.test(c) && Number(d) > 0).map(([c, d]) => [c, Number(d)]));
/** The lists that count for one number: by where the person lives, and by the number itself, which may be from another country. */
export function listsFor(country, number) {
  const have = lists(), n = normal('phone', number), out = new Set(have[country] ? [country] : []);
  if (n.startsWith('+1') && !['US', 'CA'].includes(country) && have.US) out.add('US');
  if (n.startsWith(PREFIX.GB) && have.GB) out.add('GB');
  return [...out];
}
/** Why the national list does not allow this number, as [code, reason], or null. */
export function listed(country, number, at = now()) {
  const code = codeOf('phone', number);
  for (const c of listsFor(country, number)) {
    const x = one('SELECT * FROM phone_checks WHERE code=? AND list=?', code, c), days = lists()[c];
    if (x?.listed) return ['dnc_listed', `This number is on the national do-not-call list (${c}).`];
    if (!x || Date.parse(at) - Date.parse(x.checked) > days * 864e5) return ['dnc_unchecked', `This number was not compared with the national do-not-call list (${c}) in the last ${days} days.`];
  }
  return null;
}
/** Numbers that need a comparison now, or within three days. */
export function numbersDue(list) {
  const soon = new Date(Date.now() + 3 * 864e5).toISOString(), seen = new Set();
  return all("SELECT t.value,t.code,p.country FROM crm_points t JOIN crm_people p ON p.id=t.person_id WHERE t.kind='phone' AND p.opted_out IS NULL").filter((x) => {
    if (seen.has(x.code) || !listsFor(x.country, x.value).includes(list)) return false; seen.add(x.code);
    const c = one('SELECT * FROM phone_checks WHERE code=? AND list=?', x.code, list); return !c || Date.parse(soon) - Date.parse(c.checked) > lists()[list] * 864e5;
  }).map((x) => normal('phone', x.value));
}
/** rows: [{ number, listed }] from the official service. checked is the day of the list that was used. */
export function saveChecks({ list, checked, rows }, admin) {
  if (!lists()[list]) wrong('Choose one of the lists.'); const at = Date.parse(checked);
  if (Number.isNaN(at) || at > Date.now()) wrong('Give the day of the list that was used. It cannot be in the future.');
  const bad = rows.find((r) => !/^\+\d{7,15}$/.test(normal('phone', r.number)) || !/^(yes|no)$/i.test(String(r.listed || '').trim())); if (!rows.length || bad) wrong(bad ? `Line ${bad.line}: write the number with its country code, and yes or no.` : 'There are no rows.');
  for (const r of rows) run('INSERT INTO phone_checks VALUES(?,?,?,?,?) ON CONFLICT(code,list) DO UPDATE SET listed=excluded.listed,checked=excluded.checked,admin_id=excluded.admin_id WHERE excluded.checked>=phone_checks.checked', codeOf('phone', r.number), list, /^yes$/i.test(String(r.listed).trim()) ? 1 : 0, new Date(at).toISOString(), admin.id);
  audit(admin, 'Compared numbers with a do-not-call list', `${list}: ${rows.length} numbers`); return rows.length;
}

// ---- Written approval of the supplier, recorded by one person and confirmed by another
export const permits = () => all('SELECT p.*,a.name who,c.name second FROM channel_permits p LEFT JOIN admins a ON a.id=p.recorded_by LEFT JOIN admins c ON c.id=p.confirmed_by ORDER BY p.id DESC LIMIT 100');
export const permitFor = (channel, at = now()) => one("SELECT * FROM channel_permits WHERE channel=? AND state='confirmed' AND valid_to>=? ORDER BY id DESC LIMIT 1", channel, at.slice(0, 10));
export function savePermit(b, admin) {
  const t = (k) => String(b[k] || '').trim().slice(0, 500);
  if (!['sms', 'whatsapp'].includes(b.channel) || !t('supplier') || !t('document')) wrong('Give the channel, the supplier and the document with their approval.');
  if (!/^\d{4}-\d\d-\d\d$/.test(b.valid_to || '') || b.valid_to < now().slice(0, 10)) wrong('Give the last day on which the approval counts.');
  run('INSERT INTO channel_permits(channel,supplier,document,valid_to,recorded_by,recorded) VALUES(?,?,?,?,?,?)', b.channel, t('supplier'), t('document'), b.valid_to, admin.id, now()); audit(admin, "Recorded a supplier's approval", b.channel);
}
export function decidePermit(id, ok, admin) {
  const p = one("SELECT * FROM channel_permits WHERE id=? AND state<>'ended'", Number(id) || 0); if (!p || (ok && p.state !== 'recorded')) wrong('This approval cannot be changed.', 409);
  if (ok && p.recorded_by === admin.id) wrong('Someone else must confirm what you recorded.', 403);
  if (ok) run("UPDATE channel_permits SET state='confirmed',confirmed_by=?,confirmed=? WHERE id=?", admin.id, now(), p.id); else run("UPDATE channel_permits SET state='ended',ended_by=?,ended=? WHERE id=?", admin.id, now(), p.id);
  audit(admin, ok ? "Confirmed a supplier's approval" : "Ended a supplier's approval", p.channel);
}

// ---- Hours that are stricter than our own quiet hours: [Monday to Friday, weekend]. Canada: CRTC rules, part III, section 23.
const HOURS = { CA: [['09:00', '21:30'], ['10:00', '18:00']] };
export function hoursAllow(country, zone, at) {
  const h = HOURS[country]; if (!h) return true;
  const w = wall(at, zone), day = new Date(`${w.slice(0, 10)}T12:00:00Z`).getUTCDay(), [from, to] = h[day % 6 ? 0 : 1], t = w.slice(11); return t >= from && t < to;
}
/** What every sales text must hold, or ''. */
export const textForm = (s) => (!/whitmore/i.test(s) ? 'A text must say that it comes from Whitmore.' : !/\bSTOP\b/.test(s) ? 'A text must say that the word STOP ends the messages.' : s.length > 480 ? 'A text can have at most 480 letters.' : '');
/** What every call script must hold, or ''. */
export function scriptForm(s) {
  const start = s.slice(0, 400);
  if (!/whitmore/i.test(start) || !/\b(my name is|i am|this is)\b/i.test(start)) return 'The script must open with who is calling.';
  if (!/\b(calling|call you|phoning) (you )?(because|about|to|as)\b/i.test(start)) return 'The script must open with why we are calling.';
  if (!/\b(risks?|lose (some|money|all)|could lose|can lose)\b/i.test(s)) return 'The script must state the risks.';
  // Lines such as "we never ask for a password" are fine.
  const asks = s.split(/(?<=[.!?])\s+|\n+/).find((x) => /\b(password|passcode|pin|one-time code|security code|recovery phrase|seed phrase|private key|card number|pay(ment)? (now|today)|send (us )?(money|crypto|coins))\b/i.test(x) && !/\b(never|not|don't|do not|nobody|no one)\b/i.test(x));
  return asks ? 'The script must never ask for a password, a code, a recovery phrase or a payment.' : '';
}

addCheck(({ deal, channel, points, purpose, actor, at, text, add }) => {
  if (!ON[channel]) return;
  if (setting(ON[channel]) !== '1') add('channel_off', `${{ call: 'Calling', sms: 'Texting', whatsapp: 'Writing first on WhatsApp' }[channel]} is not live yet. A super admin turns it on under Go live.`);
  const number = points.find((p) => p.kind === 'phone')?.value;
  if (channel === 'call') {
    if (actor.kind !== 'person') add('ai_call', 'Only a person may phone someone. AI only answers calls that come in.');
    if (purpose === 'sales') {
      const no = number && listed(deal.country, number, at); if (no) add(...no);
      try { if (deal.zone && !hoursAllow(deal.country, deal.zone, at)) add('quiet', 'It is outside the hours when calls are allowed where this person lives.'); } catch { /* An unknown zone already has its own reason. */ }
    }
    if (text) { const f = scriptForm(text); if (f) add('script', f); }
    return;
  }
  if (channel === 'sms') {
    // Twilio: a company in investing or crypto may send only security codes and texts about something the person did, in the US and Canada.
    if (purpose === 'sales' && (['US', 'CA'].includes(deal.country) || (number && normal('phone', number).startsWith('+1')))) add('supplier_ban', 'Sales texts to the United States and Canada are not allowed by the supplier. Only reminders are.');
    else if (purpose === 'sales' && !permitFor('sms', at)) add('supplier_permit', 'The supplier has not approved sales texts in writing, or nobody confirmed it here.');
    if (text) { const f = textForm(text); if (f) add('text_form', f); }
  }
  if (channel === 'whatsapp') {
    if (!permitFor('whatsapp', at)) add('supplier_permit', 'Meta has not approved our messages in writing, or nobody confirmed it here.');
    if (text && !one('SELECT 1 FROM whatsapp_templates t JOIN copy_blocks c ON c.id=t.copy_id WHERE c.text=? AND c.state=\'approved\'', text)) add('template', 'This text has no approved WhatsApp template. People we write to first can only get templates.');
  }
});
