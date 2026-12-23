import nodemailer from 'nodemailer';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { all, one, run, now, setting } from './db.js';
import { esc, md, plain } from './html.js';
import { SITE_URL } from './env.js';
import { sign } from './security.js';
import { report } from './health.js';
import { msOn, msAddress, msTransport, msPoll } from './microsoft.js';

const fill = (s, v) => s.replace(/\{\{(\w+)\}\}/g, (_, k) => String(v[k] ?? ''));
export function design(bodyMd, foot = '') {
  return `<!doctype html><html><body style="margin:0;background:#e9f0ec;padding:24px 12px;font:16px/1.6 Arial,sans-serif;color:#10282b"><table role="presentation" align="center" width="100%" style="max-width:580px;background:#fff;border-collapse:collapse"><tr><td style="background:#0b5458;color:#fff;padding:22px 32px;font:22px Georgia,serif">Whitmore Digital Capital</td></tr><tr><td style="padding:28px 32px">${md(bodyMd).toString().replace(/<a /g, '<a style="color:#08757a" ')}</td></tr><tr><td style="padding:18px 32px;border-top:1px solid #d5e0db;font-size:13px;color:#4b6265">${esc(setting('legal_name') || setting('company_name'))}<br>We never ask for your password, two-step code or recovery phrase.${foot}</td></tr></table></body></html>`;
}
/** One person's copy of a newsletter, with their own link to leave. Mail programs show the same link as a button. */
export function compose(x, email) {
  const out = `${SITE_URL}/unsubscribe?e=${encodeURIComponent(email)}&s=${sign(`unsub:${email}`)}`, from = setting('postal_address');
  return {
    subject: x.subject, html: design(x.body, `<br><br>${from ? `${esc(from)}<br>` : ''}You receive this because you subscribed on our website. <a style="color:#08757a" href="${esc(out)}">Unsubscribe</a>`),
    text: `${plain(x.body)}\n\n${setting('legal_name') || setting('company_name')}\n${from ? `${from}\n` : ''}Unsubscribe: ${out}`,
    headers: { 'List-Unsubscribe': `<${out}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  };
}
export const queue = (to, subject, body) => run('INSERT INTO outbox(recipient,subject,html,text,status,created) VALUES(?,?,?,?,?,?)', to, subject.replace(/[\r\n]+/g, ' '), design(body), plain(body), 'queued', now());
/** Put a designed email in the queue. It waits there until an email server is set up. */
export function sendTemplate(key, to, vars) {
  const t = one('SELECT * FROM templates WHERE key=?', key);
  const body = fill(t.body, vars);
  queue(to, fill(t.subject, vars), body);
}
const transport = () => nodemailer.createTransport({
  host: setting('smtp_host'), port: Number(setting('smtp_port')), secure: setting('smtp_port') === '465', requireTLS: setting('smtp_port') !== '465',
  auth: setting('smtp_user') ? { user: setting('smtp_user'), pass: setting('smtp_pass') } : undefined, connectionTimeout: 15000,
});
/** The address our email comes from. A connected Microsoft mailbox goes before the email server. */
export const sender = () => (msOn() ? { name: setting('company_name'), address: msAddress() } : setting('smtp_from'));
export const canSend = () => msOn() || !!(setting('smtp_host') && setting('smtp_from'));
export const canRead = () => msOn() || !!setting('imap_host');
export const testSmtp = () => transport().verify();

const WAIT = [1, 5, 30, 120, 360]; // Minutes before each new try.
let sending = false;
export async function flushOutbox(t = null) {
  if (sending || !canSend()) return;
  sending = true;
  try {
    t ??= msOn() ? msTransport : transport();
    // Newsletters wait behind password resets and replies.
    for (const m of all("SELECT * FROM outbox WHERE status='queued' AND coalesce(next_at,0)<=? ORDER BY newsletter_id IS NOT NULL, id LIMIT 20", Date.now())) {
      const news = m.newsletter_id && one('SELECT * FROM newsletters WHERE id=?', m.newsletter_id);
      // Someone may have left after the newsletter was queued.
      if (m.newsletter_id && (!news || one('SELECT unsubscribed FROM contacts WHERE email=?', m.recipient)?.unsubscribed !== 0)) { run("UPDATE outbox SET status='skipped' WHERE id=?", m.id); continue; }
      const mail = news ? compose(news, m.recipient) : { subject: m.subject, html: m.html, text: m.text, headers: m.headers ? JSON.parse(m.headers) : {} };
      try {
        await t.sendMail({ from: sender(), to: m.recipient, ...mail });
        run("UPDATE outbox SET status='sent',sent=?,error=NULL WHERE id=?", now(), m.id); report('mail');
      } catch (e) {
        // Wait longer after each try, so a short outage does not lose an email.
        run('UPDATE outbox SET tries=tries+1,error=?,status=?,next_at=? WHERE id=?', String(e.message).slice(0, 300), m.tries >= WAIT.length ? 'failed' : 'queued', Date.now() + (WAIT[m.tries] || 0) * 60e3, m.id); report('mail', e);
        if (!e.responseCode) break; // The server itself did not answer. The rest would fail the same way.
      }
    }
  } finally { sending = false; }
}

/** Turn one incoming email into a new ticket, or a reply on an existing one. Returns what was stored, or null. */
export async function receive(source, { openTicket, addMessage }) {
  const m = await simpleParser(source);
  const from = m.from?.value?.[0];
  const auto = String(m.headers.get('auto-submitted') || 'no').toLowerCase();
  const own = [msAddress(), (setting('smtp_from').match(/[^\s<>]+@[^\s<>]+/) || [''])[0].toLowerCase()];
  // Auto-replies and our own address are skipped, otherwise two robots could answer each other forever.
  if (!from?.address || auto !== 'no' || /mailer-daemon|no-?reply/i.test(from.address) || own.includes(from.address.toLowerCase()) || m.headers.get('precedence')) return null;
  const text = (m.text || '').split(/\n(?:On .+wrote:|-{2,} ?Original Message|From: )/)[0].split('\n').filter((l) => !l.startsWith('>')).join('\n').trim().slice(0, 20000) || '(no text)';
  const ref = (m.subject || '').match(/\[WDC-(\d+)\]/);
  const t = ref && one('SELECT * FROM tickets WHERE id=? AND lower(email)=?', Number(ref[1]), from.address.toLowerCase());
  if (t) { addMessage(t.id, 'customer', text); return { ticket: t.id, fresh: false }; }
  const id = openTicket({ subject: (m.subject || 'Email').slice(0, 200), category: 'support', channel: 'email', email: from.address.toLowerCase(), name: (from.name || from.address).slice(0, 80), body: text });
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
