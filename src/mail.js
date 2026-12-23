import nodemailer from 'nodemailer';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { all, one, run, now, setting } from './db.js';
import { esc, md, plain } from './html.js';
import { SITE_URL } from './env.js';

const fill = (s, v) => s.replace(/\{\{(\w+)\}\}/g, (_, k) => String(v[k] ?? ''));
export function design(bodyMd) {
  return `<!doctype html><html><body style="margin:0;background:#e9f0ec;padding:24px 12px;font:16px/1.6 Arial,sans-serif;color:#10282b"><table role="presentation" align="center" width="100%" style="max-width:580px;background:#fff;border-collapse:collapse"><tr><td style="background:#050d08;border-bottom:3px solid #22e676;color:#fff;padding:22px 32px;font:22px Georgia,serif">Whitmore Digital Capital</td></tr><tr><td style="padding:28px 32px">${md(bodyMd).toString().replace(/<a /g, '<a style="color:#0a7a3c" ')}</td></tr><tr><td style="padding:18px 32px;border-top:1px solid #d5e0db;font-size:13px;color:#4b6265">${esc(setting('legal_name') || setting('company_name'))}${setting('postal_address') ? `<br>${esc(setting('postal_address'))}` : ''}<br>We never ask for your password, two-step code or recovery phrase.</td></tr></table></body></html>`;
}
/** Put a designed email in the queue. It waits there until an email server is set up. */
export function sendTemplate(key, to, vars) {
  const t = one('SELECT * FROM templates WHERE key=?', key);
  const body = fill(t.body, vars);
  run('INSERT INTO outbox(recipient,subject,html,text,status,created) VALUES(?,?,?,?,?,?)', to, fill(t.subject, vars).replace(/[\r\n]+/g, ' '), design(body), plain(body), 'queued', now());
}
const transport = () => nodemailer.createTransport({
  host: setting('smtp_host'), port: Number(setting('smtp_port')), secure: setting('smtp_port') === '465', requireTLS: setting('smtp_port') !== '465',
  auth: setting('smtp_user') ? { user: setting('smtp_user'), pass: setting('smtp_pass') } : undefined, connectionTimeout: 15000,
});
export const testSmtp = () => transport().verify();

let sending = false;
export async function flushOutbox() {
  if (sending || !setting('smtp_host') || !setting('smtp_from')) return;
  sending = true;
  try {
    const t = transport();
    for (const m of all("SELECT * FROM outbox WHERE status='queued' ORDER BY id LIMIT 20")) {
      try {
        await t.sendMail({ from: setting('smtp_from'), to: m.recipient, subject: m.subject, html: m.html, text: m.text });
        run("UPDATE outbox SET status='sent',sent=?,error=NULL WHERE id=?", now(), m.id);
      } catch (e) {
        run('UPDATE outbox SET tries=tries+1,error=?,status=? WHERE id=?', String(e.message).slice(0, 300), m.tries >= 4 ? 'failed' : 'queued', m.id);
      }
    }
  } finally { sending = false; }
}

/** Turn one incoming email into a new ticket, or a reply on an existing one. Returns what was stored, or null. */
export async function receive(source, { openTicket, addMessage }) {
  const m = await simpleParser(source);
  const from = m.from?.value?.[0];
  const auto = String(m.headers.get('auto-submitted') || 'no').toLowerCase();
  const own = (setting('smtp_from').match(/[^\s<>]+@[^\s<>]+/) || [''])[0].toLowerCase();
  // Auto-replies and our own address are skipped, otherwise two robots could answer each other forever.
  if (!from?.address || auto !== 'no' || /mailer-daemon|no-?reply/i.test(from.address) || from.address.toLowerCase() === own || m.headers.get('precedence')) return null;
  const text = (m.text || '').split(/\n(?:On .+wrote:|-{2,} ?Original Message|From: )/)[0].split('\n').filter((l) => !l.startsWith('>')).join('\n').trim().slice(0, 20000) || '(no text)';
  const ref = (m.subject || '').match(/\[WDC-(\d+)\]/);
  const t = ref && one('SELECT * FROM tickets WHERE id=? AND lower(email)=?', Number(ref[1]), from.address.toLowerCase());
  if (t) { addMessage(t.id, 'customer', text); return { ticket: t.id, fresh: false }; }
  const id = openTicket({ subject: (m.subject || 'Email').slice(0, 200), category: 'support', channel: 'email', email: from.address.toLowerCase(), name: (from.name || from.address).slice(0, 80), body: text });
  return { ticket: id, fresh: true };
}
let polling = false;
export async function pollInbox(handlers) {
  if (polling || !setting('imap_host')) return;
  polling = true;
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
    await c.logout();
  } catch (e) { console.error('Inbox check failed:', e.message); c.close(); } finally { polling = false; }
}
export const link = (p) => SITE_URL + p;
