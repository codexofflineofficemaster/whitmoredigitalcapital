/** How every connected part of the platform is doing. The one list behind System health and the reminders on the overview, so the two can never disagree. */
import fs from 'node:fs';
import path from 'node:path';
import { all, one, setting } from './db.js';
import { when } from './html.js';
import { canSend, canRead } from './mail.js';
import { DATA_DIR } from './env.js';
import { status as feedStatus } from './market.js';
import { connected } from './money.js';
import { humanOn } from './human.js';
import { offsiteOn, last as lastRun } from './offsite.js';
import { googleReady } from './tracking.js';

const size = (b) => `${(b / 1e9).toFixed(1)} GB`, HOUR = 36e5;
const FEEDS = [['prices', 'Prices', 10 / 60], ['charts', 'Price charts', 2], ['fx', 'Exchange rates', 24], ['news', 'News', 2]];
/** A feed is fine if it worked recently. The last number above is how many hours counts as recent. */
const feeds = () => FEEDS.filter(([k]) => setting(k === 'news' ? 'news_on' : 'market_on') === '1').map(([k, name, hours]) => { const s = feedStatus(k), ok = !!s.fetched && Date.now() - Date.parse(s.fetched) < hours * HOUR; return { name, ok, url: '/admin/market', text: `${s.fetched ? `Last worked ${when(s.fetched)}` : 'Not loaded yet'}${!ok && s.error ? `. ${s.error}` : ''}` }; });
function newestCopy() { const dir = process.env.BACKUP_DIR || '/var/backups/whitmore'; try { return fs.readdirSync(dir).filter((f) => /^whitmore-.*\.db$/.test(f)).map((f) => fs.statSync(path.join(dir, f)).mtime).sort((a, b) => b - a)[0]; } catch { return null; } }

/** Which permission opens each page. Everyone who sees the list may open Settings. */
const PERM = { '/admin/money': 'money', '/admin/investments': 'money', '/admin/loans': 'loans', '/admin/backups': 'super', '/admin/email': 'email', '/admin/chat': 'tickets', '/admin/search': 'content', '/admin/market': 'content', '/admin/ai': 'ai' };
/** Each part as { name, ok, text, url }. url is the page where this person can put it right. */
export function parts(admin) {
  const H = Object.fromEntries(all('SELECT * FROM health').map((x) => [x.key, x])), out = [];
  const add = (name, ok, text, url = '/admin/health') => out.push({ name, ok: !!ok, text, url });
  /** A part that keeps its last result. Without a reason to be off, it is simply not used yet, which is no fault. */
  const seen = (name, key, url, on = true, off = '', optional = false) => { const x = H[key]; if (!on) add(name, optional, off, url); else if (!x) add(name, true, 'Ready, but not used yet.', url); else add(name, !x.error, x.error ? `${x.error} (${when(x.error_at)})${x.ok_at ? `. Last worked ${when(x.ok_at)}` : ''}` : `Last worked ${when(x.ok_at)}`, url); };
  const wait = one("SELECT count(*) n,min(created) old FROM outbox WHERE status='queued' AND newsletter_id IS NULL"), failed = one("SELECT count(*) n FROM outbox WHERE status='failed'").n, copy = newestCopy(), disk = fs.statfsSync(DATA_DIR), free = disk.bavail * disk.bsize;
  seen('Sending email', 'mail', '/admin/settings', canSend(), 'The email server is not set up, so emails wait in the outbox.');
  add('Emails waiting', !wait.n || Date.now() - Date.parse(wait.old) < HOUR, wait.n ? `${wait.n} waiting since ${when(wait.old)}` : 'None', '/admin/email');
  add('Emails that failed', !failed, failed ? `${failed} could not be sent.` : 'None', '/admin/email');
  seen('Reading replies', 'inbox', '/admin/settings', canRead(), 'The receiving server is not set up, so email replies do not become tickets.');
  seen('AI', 'ai', '/admin/ai', ['anthropic', 'openai', 'deepseek'].some((p) => setting(`${p}_on`) === '1'), 'No AI provider is switched on, so the live chat cannot answer by itself.');
  seen('Telegram', 'telegram', '/admin/apps', !!setting('telegram_token'), 'Not connected. It is optional.', true);
  seen('WhatsApp', 'whatsapp', '/admin/apps', !!setting('whatsapp_token'), 'Not connected. It is optional.', true);
  seen('Alerts on phones', 'push', '/admin/chat');
  seen('Team calendars', 'calendar', '/admin/health', !!one('SELECT 1 FROM meeting_calendars'), 'Nobody connected one. It is optional.', true);
  seen('Robot check', 'turnstile', '/admin/settings', humanOn(), 'Off, so robots can fill in the public forms. Add your Cloudflare keys once, under Settings.', true);
  seen('Google search report', 'google_search', '/admin/search', setting('google_on') === '1' && googleReady(), 'Not connected. It is optional, under Search and AI.', true);
  seen('Sanctions lists', 'sanctions', '/admin/health');
  seen('Investments', 'investments', '/admin/investments'); seen('Loans', 'loans', '/admin/loans');
  { const at = H.worker?.ok_at; add('Worker for AI jobs', at && Date.now() - Date.parse(at) < 5 * 60e3, at ? `Last seen ${when(at)}` : 'Not started yet.'); }
  seen('Payment provider', 'payments', '/admin/money', connected(), 'Not connected.', true);
  out.push(...feeds());
  add('Backups', copy && Date.now() - copy < 36 * HOUR, copy ? `Newest copy ${when(copy.toISOString())}` : 'No backup found on this server.', '/admin/backups');
  if (!offsiteOn()) add('Off-site backup', false, 'Not set up, so backups are only on this server. A super admin can do it under Backups.', '/admin/backups');
  else for (const [name, key, kind, days] of [['Off-site backup', 'offsite_copy', 'copy', 2], ['Restore test', 'offsite_test', 'test', 8]]) { const ok = lastRun(kind), e = H[key]?.error; add(name, ok && !e && Date.now() - Date.parse(ok.started) < days * 864e5, `${e ? `${e} ` : ''}${ok ? `Last worked ${when(ok.started)}` : 'Not done yet.'}`, '/admin/backups'); }
  add('Disk space', free > 2e9, `${size(free)} free`);
  return out.map((x) => (!PERM[x.url] || admin.can(PERM[x.url]) ? x : { ...x, url: '/admin/health' }));
}
