import nodemailer from 'nodemailer';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { all, one, run, now, setting } from './db.js';
import { esc, md, plain } from './html.js';
import { decode } from './i18n/html.js';
import { SITE_URL } from './env.js';
import { sign } from './security.js';
import { report } from './health.js';
import { translate, languageOf, say } from './i18n/index.js';
import { msOn, msAddress, msTransport, msPoll } from './microsoft.js';
import { suppressed } from './suppression.js';

const fill = (s, v) => s.replace(/\{\{(\w+)\}\}/g, (_, k) => String(v[k] ?? ''));
export function design(bodyMd, foot = '') {
  return `<!doctype html><html><body style="margin:0;background:#e9f0ec;padding:24px 12px;font:16px/1.6 Arial,sans-serif;color:#10282b"><table role="presentation" align="center" width="100%" style="max-width:580px;background:#fff;border-collapse:collapse"><tr><td style="background:#0b5458;color:#fff;padding:22px 32px;font:22px Georgia,serif">Whitmore Digital Capital</td></tr><tr><td style="padding:28px 32px">${md(bodyMd).toString().replace(/<a /g, '<a style="color:#08757a" ')}</td></tr><tr><td style="padding:18px 32px;border-top:1px solid #d5e0db;font-size:13px;color:#4b6265">${esc(setting('legal_name') || setting('company_name'))}<br>We never ask for your password, two-step code or recovery phrase.${foot}</td></tr></table></body></html>`;
}
/** One person's copy of a newsletter, with their own link to leave. Mail programs show the same link as a button. */
export function compose(x, email) {
  const out = `${SITE_URL}/unsubscribe?e=${encodeURIComponent(email)}&s=${sign(`unsub:${email}`)}`, from = setting('postal_address');
  return {
    subject: x.subject, html: design(x.body, `<br><br>${from ? `${esc(from)}<br>` : ''}${esc(x.why || 'You receive this because you subscribed on our website.')} <a style="color:#08757a" href="${esc(out)}">Unsubscribe</a>`),
    text: `${plain(x.body)}\n\n${setting('legal_name') || setting('company_name')}\n${from ? `${from}\n` : ''}Unsubscribe: ${out}`,
    headers: { 'List-Unsubscribe': `<${out}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  };
}
export const queue = (to, subject, body, kind = 'note', lang = '') => {
  const html = design(body), one = subject.replace(/[\r\n]+/g, ' ');
  return Number(run('INSERT INTO outbox(recipient,subject,html,text,kind,status,created) VALUES(?,?,?,?,?,?,?)', to, say(lang, one), lang ? translate(lang, html) : html, lang ? asText(translate(lang, md(body).toString())) : plain(body), kind, 'queued', now()).lastInsertRowid);
};
/** The plain version of a translated email, made from its HTML. */
const asText = (html) => decode(html.replace(/<a [^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/g, '$2: $1').replace(/<li>/g, '- ').replace(/<br>|<\/(?:li|tr)>/g, '\n').replace(/<\/(?:p|h\d|ul|ol|table)>/g, '\n\n').replace(/<[^>]+>/g, '')).replace(/\n{3,}/g, '\n\n').trim();
/** Put a designed email in the queue. It waits there until an email server is set up. */
// Conversation emails (a ticket reply or its receipt) carry [WDC-n] and belong in the app. The rest are notifications.
const CONVO = new Set(['reply', 'received']);
/** lang: only for someone whose language is not stored yet, such as a person who is registering now. */
export function sendTemplate(key, to, vars, lang = languageOf(to)) {
  const t = one('SELECT * FROM templates WHERE key=?', key);
  const body = fill(t.body, vars);
  return queue(to, fill(t.subject, vars), body, CONVO.has(key) ? 'reply' : 'note', lang);
}
/** Marketing to one person, with the link to leave. `why` says in the email what they did to receive it. */
export function queueMarketing(email, subject, body, why) {
  const m = compose({ subject: subject.replace(/[\r\n]+/g, ' '), body, why }, email);
  run("INSERT INTO outbox(recipient,subject,html,text,headers,kind,status,created) VALUES(?,?,?,?,?,'series','queued',?)", email, m.subject, m.html, m.text, JSON.stringify(m.headers), now());
}
export { fill };
const transport = () => nodemailer.createTransport({
  host: setting('smtp_host'), port: Number(setting('smtp_port')), secure: setting('smtp_port') === '465', requireTLS: setting('smtp_port') !== '465',
  auth: setting('smtp_user') ? { user: setting('smtp_user'), pass: setting('smtp_pass') } : undefined, connectionTimeout: 15000,
});
const smtpReady = () => !!(setting('smtp_host') && setting('smtp_from'));
// Two routes at once: conversations go through the Microsoft mailbox so replies come back into the app; notifications and marketing go through the email server (SMTP). Each falls back to the other so nothing is lost while one is missing.
export const canSend = () => msOn() || smtpReady();
export const canRead = () => msOn() || !!setting('imap_host');
/** Sends a real test straight through SMTP, never the mailbox, so a broken SMTP cannot look like it works. */
export async function sendSmtpTest(to) {
  if (!setting('smtp_host') || !setting('smtp_from')) throw new Error('Fill in the sending server and the "Send from" address, then press Save, before testing.');
  const body = 'This is a test from your website, sent through your SMTP server. If it arrived, sending works.';
  await transport().sendMail({ from: setting('smtp_from'), to, subject: 'Test from your website', html: design(body), text: body });
  report('mail');
}

/** The address inside "Name <address>". */
export const bareAddress = (s) => (String(s || '').match(/[^\s<>"]+@[^\s<>"]+/)?.[0] || '').toLowerCase();
/** The ways that email can leave with what is set up under Settings, best first for marketing: the email server (SMTP), then the Microsoft 365 mailbox. */
export const ownRoutes = () => [...(smtpReady() ? [{ key: 'smtp', name: 'your email server (SMTP)', from: bareAddress(setting('smtp_from')) }] : []), ...(msOn() ? [{ key: 'ms', name: 'your Microsoft 365 mailbox', from: msAddress() }] : [])];
/** The server gave no connection or did not accept the sign-in, so nothing can have left. */
const neverLeft = (e) => !!e.unsent || e.command === 'CONN' || ['EAUTH', 'ENOAUTH', 'EDNS', 'ETLS', 'EOAUTH2'].includes(e.code);
/**
 * Sends one marketing email at once, by the same routes as a newsletter, and returns its number. For src/sales-mail.js, which keeps its own record of every email.
 * The error says what is known: `later` (it did not leave, try again), `refused` (it will not leave), or neither (nobody knows).
 */
export async function sendOwn(mail, use = { smtp: transport, ms: () => msTransport }) {
  let last = Object.assign(new Error('No email is set up. Connect Microsoft 365 or SMTP under Settings.'), { refused: true });
  for (const r of ownRoutes()) {
    const from = r.key === 'smtp' ? setting('smtp_from') : { name: setting('company_name'), address: r.from };
    try { const x = await use[r.key]().sendMail({ from, ...(r.key === 'smtp' && msOn() ? { replyTo: msAddress() } : {}), ...mail }); report('mail'); return x?.messageId || mail.messageId || ''; } catch (e) {
      report('mail', e); last = new Error(`${r.name[0].toUpperCase()}${r.name.slice(1)}: ${String(e.message).replace(/\S+@\S+/g, '(address)').slice(0, 200)}`);
      if (neverLeft(e)) { last.later = 36e5; continue; } // The other way may still work.
      const code = Number(e.responseCode || e.status) || 0;
      if ([401, 403, 429, 503].includes(e.status) || (!e.status && code >= 400 && code < 500)) last.later = 36e5; else if ((e.status >= 400 && e.status < 500) || (!e.status && code >= 500) || e.code === 'EENVELOPE') last.refused = true;
      throw last;
    }
  }
  throw last;
}

const WAIT = [1, 5, 30, 120, 360]; // Minutes before each new try.
let sending = false;
export async function flushOutbox(t = null) {
  if (sending || !canSend()) return;
  sending = true;
  // Build the transports we have. A transport passed in (tests) stands in for the email server.
  const smtp = t || (smtpReady() ? transport() : null), ms = msOn() ? msTransport : null, dead = new Set();
  const company = setting('company_name'), box = msAddress();
  try {
    // Notifications and replies go before marketing.
    for (const m of all("SELECT * FROM outbox WHERE status='queued' AND coalesce(next_at,0)<=? ORDER BY newsletter_id IS NOT NULL OR kind='series', id LIMIT 20", Date.now())) {
      if (m.ai_ticket && one('SELECT handler FROM tickets WHERE id=?', m.ai_ticket)?.handler !== 'ai') { run("UPDATE outbox SET status='skipped',error='A person took over before it left.' WHERE id=?", m.id); continue; }
      const news = m.newsletter_id && one('SELECT * FROM newsletters WHERE id=?', m.newsletter_id);
      // Someone may have left after the newsletter was queued.
      if (m.newsletter_id && (!news || one('SELECT unsubscribed FROM contacts WHERE email=?', m.recipient)?.unsubscribed !== 0)) { run("UPDATE outbox SET status='skipped' WHERE id=?", m.id); continue; }
      // The same holds for email series and review requests, which are already written out, and for someone who opted out in another way, such as in a conversation.
      if ((m.newsletter_id || m.kind === 'series') && suppressed('email', m.recipient, 'email')) { run("UPDATE outbox SET status='skipped' WHERE id=?", m.id); continue; }
      // A conversation prefers the mailbox; a notification or newsletter prefers the email server. Each falls back to the other.
      const convo = m.kind === 'reply' && !m.newsletter_id;
      const route = convo ? (ms ? 'ms' : (smtp ? 'smtp' : null)) : (smtp ? 'smtp' : (ms ? 'ms' : null));
      if (!route || dead.has(route)) continue; // Nothing to send it with right now; it waits for the next round.
      const tr = route === 'ms' ? ms : smtp;
      const mail = news ? compose(news, m.recipient) : { subject: m.subject, html: m.html, text: m.text, headers: m.headers ? JSON.parse(m.headers) : {} };
      // Through the mailbox it comes from the mailbox. Through SMTP it comes from the email server, and non-marketing replies go back to the mailbox so they land in the app.
      const env = route === 'ms' ? { from: { name: company, address: box } } : { from: setting('smtp_from'), ...(ms && !m.newsletter_id ? { replyTo: box } : {}) };
      try {
        await tr.sendMail({ ...env, to: m.recipient, ...mail });
        run("UPDATE outbox SET status='sent',sent=?,error=NULL WHERE id=?", now(), m.id); report('mail');
      } catch (e) {
        // Wait longer after each try, so a short outage does not lose an email.
        run('UPDATE outbox SET tries=tries+1,error=?,status=?,next_at=? WHERE id=?', String(e.message).slice(0, 300), m.tries >= WAIT.length ? 'failed' : 'queued', Date.now() + (WAIT[m.tries] || 0) * 60e3, m.id); report('mail', e);
        if (!e.responseCode) dead.add(route); // That transport did not answer; skip its other emails this round.
      }
    }
  } finally { sending = false; }
}

/** Turn one incoming email into a new ticket, or a reply on an existing one. Returns what was stored, or null. */
export async function receive(source, { openTicket, addMessage, replied, bounced }) {
  const m = await simpleParser(source);
  // Our sales emails carry their own number, so an answer or a bounce finds the right one, also from another address.
  const mine = (s) => String(s || '').match(/\bwdc-([0-9a-f-]{36})@/)?.[1], answers = mine([m.inReplyTo, m.references].flat().join(' '));
  const from = m.from?.value?.[0];
  const auto = String(m.headers.get('auto-submitted') || 'no').toLowerCase();
  const own = [msAddress(), (setting('smtp_from').match(/[^\s<>]+@[^\s<>]+/) || [''])[0].toLowerCase()];
  // Exchange sends its reports from an address like MicrosoftExchange329e71ec@. It may leave out our number, so the address that failed is given as well.
  if (/^(mailer-daemon|postmaster|microsoftexchange[0-9a-f]+)@/i.test(from?.address || '')) { const raw = [String(source), ...(m.attachments || []).map((x) => String(x.content || '').slice(0, 20000))].join('\n'), to = bareAddress(raw.match(/^(?:Final|Original)-Recipient:\s*rfc822;\s*(\S+)/im)?.[1]); bounced?.(mine(raw) || '', raw, to); return null; }
  // Auto-replies and our own address are skipped, otherwise two robots could answer each other forever.
  if (!from?.address || auto !== 'no' || /mailer-daemon|no-?reply/i.test(from.address) || own.includes(from.address.toLowerCase()) || m.headers.get('precedence')) return null;
  const text = (m.text || '').split(/\n(?:On .+wrote:|-{2,} ?Original Message|From: )/)[0].split('\n').filter((l) => !l.startsWith('>')).join('\n').trim().slice(0, 20000) || '(no text)';
  const ref = (m.subject || '').match(/\[WDC-(\d+)\]/);
  const t = ref && one('SELECT * FROM tickets WHERE id=? AND lower(email)=?', Number(ref[1]), from.address.toLowerCase());
  if (t) { addMessage(t.id, 'customer', text); return { ticket: t.id, fresh: false }; }
  const id = openTicket({ subject: (m.subject || 'Email').slice(0, 200), category: 'support', channel: 'email', email: from.address.toLowerCase(), name: (from.name || from.address).slice(0, 80), body: text, quiet: !!answers });
  if (answers) replied?.(id, answers);
  return { ticket: id, fresh: true };
}
let polling = false;
export async function pollInbox(handlers) {
  if (polling || !canRead()) return;
  polling = true;
  if (msOn()) {
    try { await msPoll(async (source) => { const got = await receive(source, handlers); if (got) handlers.answer(got.ticket); }); report('inbox'); } catch (e) { report('inbox', e); } finally { polling = false; }
    return;
  }
  const c = new ImapFlow({ host: setting('imap_host'), port: Number(setting('imap_port')), secure: true, auth: { user: setting('imap_user'), pass: setting('imap_pass') }, logger: false });
  c.on('error', () => {});
  try {
    await c.connect();
    const lock = await c.getMailboxLock('INBOX');
    try {
      const ids = (await c.search({ seen: false }, { uid: true })) || [];
      for (const uid of ids.slice(0, 50)) {
        const m = await c.fetchOne(uid, { source: true }, { uid: true });
        const got = await receive(m.source, handlers);
        await c.messageFlagsAdd(uid, ['\\Seen'], { uid: true });
        if (got) handlers.answer(got.ticket);
      }
    } finally { lock.release(); }
    await c.logout(); report('inbox');
  } catch (e) { report('inbox', e); c.close(); } finally { polling = false; }
}
export const link = (p) => SITE_URL + p;
