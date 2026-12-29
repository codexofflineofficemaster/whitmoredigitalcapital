import { migrateReviews, reviewGuards } from './review-schema.js';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR } from './env.js';
import { seal, unseal } from './security.js';
import { SETTINGS, PLANS, FIXED, LOANS, BLOCKS, TEMPLATES } from './defaults.js';
import { loadArticles, loadAnswers } from './articles.js';
import { say } from './opening.js';
import { platformSchema } from './platform-schema.js';
import { documentStore } from './document-schema.js';
import { salesSchema } from './sales-schema.js';
import { moneySchema } from './money-schema.js';
import { safetySchema } from './safety-schema.js';
import { complianceSchema } from './compliance-schema.js';
import { rulesSchema } from './rules-schema.js';
import { crmSchema } from './crm-schema.js';
import { meetingSchema } from './meeting-schema.js';
import { inboxSchema } from './inbox-schema.js';
import { contentSchema } from './content-schema.js';
import { leadsSchema } from './leads-schema.js';
import { automationSchema } from './automation-schema.js';
import { productsSchema } from './products-schema.js';

export const db = new DatabaseSync(process.env.DB_FILE || path.join(DATA_DIR, 'whitmore.db'));
db.exec(`
PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS customers(id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL, kind TEXT NOT NULL,
  name TEXT NOT NULL, company TEXT, country TEXT NOT NULL, currency TEXT NOT NULL, verified INTEGER DEFAULT 0, disabled INTEGER DEFAULT 0,
  totp TEXT, totp_step INTEGER DEFAULT 0, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS admins(id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, password TEXT, name TEXT NOT NULL, role TEXT NOT NULL,
  perms TEXT NOT NULL DEFAULT '[]', disabled INTEGER DEFAULT 0, totp TEXT, totp_step INTEGER DEFAULT 0, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, kind TEXT NOT NULL, user_id INTEGER NOT NULL, stage TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS tokens(id TEXT PRIMARY KEY, purpose TEXT NOT NULL, user_id INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS plans(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL, data TEXT NOT NULL, pos INTEGER, visible INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS blocks(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS templates(key TEXT PRIMARY KEY, subject TEXT NOT NULL, body TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS articles(id INTEGER PRIMARY KEY, slug TEXT UNIQUE NOT NULL, title TEXT NOT NULL, summary TEXT NOT NULL, topic TEXT NOT NULL,
  body TEXT NOT NULL, status TEXT NOT NULL, updated TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tickets(id INTEGER PRIMARY KEY, subject TEXT NOT NULL, category TEXT NOT NULL, channel TEXT NOT NULL, status TEXT NOT NULL,
  customer_id INTEGER, email TEXT NOT NULL, name TEXT NOT NULL, token TEXT, assigned INTEGER, created TEXT NOT NULL, updated TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY, ticket_id INTEGER NOT NULL REFERENCES tickets(id), author TEXT NOT NULL, body TEXT NOT NULL,
  admin_id INTEGER, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS outbox(id INTEGER PRIMARY KEY, recipient TEXT NOT NULL, subject TEXT NOT NULL, html TEXT NOT NULL, text TEXT NOT NULL, headers TEXT,
  status TEXT NOT NULL, tries INTEGER DEFAULT 0, error TEXT, created TEXT NOT NULL, sent TEXT);
CREATE TABLE IF NOT EXISTS contacts(id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT, company TEXT, source TEXT NOT NULL, unsubscribed INTEGER DEFAULT 0, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS competitors(id INTEGER PRIMARY KEY, name TEXT NOT NULL, url TEXT NOT NULL, rates TEXT, advice TEXT, error TEXT, checked TEXT, tried TEXT);
CREATE TABLE IF NOT EXISTS rates(id INTEGER PRIMARY KEY, plan_id INTEGER NOT NULL, rate TEXT NOT NULL, who TEXT NOT NULL, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS feeds(key TEXT PRIMARY KEY, data TEXT, fetched TEXT, error TEXT);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, admin_id INTEGER, who TEXT NOT NULL, action TEXT NOT NULL, detail TEXT, created TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS i_msg ON messages(ticket_id); CREATE INDEX IF NOT EXISTS i_tic ON tickets(status,updated);
`);

const cache = new Map();
const prep = (sql) => cache.get(sql) || (cache.set(sql, db.prepare(sql)), cache.get(sql));
/** Text locked with lock() is stored encrypted and comes back readable from all() and one(). In SQL, use plain(column). */
const LOCK = 'enc1:';
export const lock = (s) => LOCK + seal(String(s));
const plain = (v) => { if (typeof v !== 'string' || !v.startsWith(LOCK)) return v; try { return unseal(v.slice(LOCK.length)); } catch { return v; } };
db.function('plain', { deterministic: true }, plain);
const open = (row) => { for (const k in row) row[k] = plain(row[k]); return row; };
export const all = (sql, ...a) => prep(sql).all(...a).map(open);
export const one = (sql, ...a) => open(prep(sql).get(...a));
export const run = (sql, ...a) => prep(sql).run(...a);
/** The next ticket number, for use inside an INSERT. */
export const NEXT_TICKET = '(SELECT max((SELECT coalesce(max(id),0) FROM tickets),(SELECT ticket FROM gone))+1)';
export const now = () => new Date().toISOString();

const SECRET = new Set(['smtp_pass', 'imap_pass', 'push_private', 'anthropic_key', 'openai_key', 'deepseek_key', 'telegram_token', 'whatsapp_token', 'whatsapp_secret', 'turnstile_secret', 'ms_secret', 'ms_refresh', 'nowpayments_key', 'nowpayments_ipn', 'offsite_secret', 'offsite_code', 'google_key', 'sales_mail_key', 'sales_mail_hook', 'calendar_google_secret', 'calendar_ms_secret', 'lead_key_apollo', 'lead_key_seamless', 'lead_key_hunter', 'lead_key_lusha', 'lead_key_rocketreach', 'lead_key_pdl']);
export function setting(key) {
  const row = one('SELECT value FROM settings WHERE key=?', key);
  if (!row) return SETTINGS[key] ?? '';
  return SECRET.has(key) ? unseal(row.value) : row.value;
}
export function setSetting(key, value) {
  if (!(key in SETTINGS)) throw new Error(`Unknown setting ${key}`);
  const v = SECRET.has(key) ? (value ? seal(value) : '') : String(value);
  run('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, v);
}
/** Settings that page text can quote, written as {{loan_warn}} and so on. opening.js adds {{status}} and words that change at opening. */
const QUOTED = ['min_months', 'management_fee', 'loan_fee', 'loan_warn', 'loan_sale', 'loan_hours', 'company_name', 'legal_name'];
export const block = (key) => say(blockRaw(key)).replace(/\{\{(\w+)\}\}/g, (m, k) => (QUOTED.includes(k) ? setting(k) || (k === 'legal_name' ? setting('company_name') : '') : m));
export const blockRaw = (key) => one('SELECT value FROM blocks WHERE key=?', key)?.value ?? BLOCKS[key]?.text ?? '';
export function audit(admin, action, detail = '') {
  run('INSERT INTO audit(admin_id,who,action,detail,created) VALUES(?,?,?,?,?)', admin?.id ?? null, admin?.name ?? 'System', action, String(detail).slice(0, 2000), now());
}
export const plans = (kind, hidden = false) =>
  all(`SELECT * FROM plans WHERE kind=? ${hidden ? '' : 'AND visible=1'} ORDER BY pos`, kind).map((p) => ({ ...p, ...JSON.parse(p.data) }));

const addPlans = (kind, list) => list.forEach(({ slug, name, ...data }, i) => run('INSERT OR IGNORE INTO plans(kind,slug,name,data,pos) VALUES(?,?,?,?,?)', kind, slug, name, JSON.stringify(data), i));
const addArticles = (list) => list.forEach((a) => run('INSERT OR IGNORE INTO articles(slug,title,summary,topic,body,status,updated) VALUES(?,?,?,?,?,?,?)', a.slug, a.title, a.summary, a.topic, a.body, 'published', now()));
/**
 * Starting content, added once per step and never again, so an update brings new plans and guides
 * to a running site without touching anything the team has edited or deleted. Add new steps at the end.
 */
export const STEPS = [
  () => {
    if (one('SELECT 1 FROM plans')) return; // Installed before steps were counted.
    addPlans('invest', PLANS); addPlans('loan', LOANS);
    for (const [k, t] of Object.entries(TEMPLATES)) run('INSERT INTO templates VALUES(?,?,?)', k, t.subject, t.body);
    addArticles(loadArticles().filter((a) => a.no <= 10));
  },
  () => { addPlans('fixed', FIXED); addArticles(loadArticles().filter((a) => a.no > 10 && a.no <= 20)); },
  () => {
    if (!all('PRAGMA table_info(customers)').some((c) => c.name === 'accepted')) db.exec('ALTER TABLE customers ADD COLUMN accepted TEXT');
    run('INSERT OR IGNORE INTO templates VALUES(?,?,?)', 'newsletter', TEMPLATES.newsletter.subject, TEMPLATES.newsletter.body);
    addArticles(loadArticles().filter((a) => a.no > 20 && a.no <= 40));
  },
  // 23 December 2026: nobody can invest for less than three months.
  () => {
    const save = (p, d) => run('UPDATE plans SET data=? WHERE id=?', JSON.stringify(d), p.id);
    for (const p of all("SELECT * FROM plans WHERE kind='invest'")) {
      const d = JSON.parse(p.data), first = PLANS.find((x) => x.slug === 'flex');
      if ((parseInt(d.term, 10) || 0) >= 3) continue;
      if (p.slug === 'flex') save(p, { ...d, term: first.term, notice: first.notice, about: d.about === 'For keeping access to your money while it is invested.' ? first.about : d.about });
      else run('UPDATE plans SET visible=0 WHERE id=?', p.id);
    }
    for (const p of all("SELECT * FROM plans WHERE kind='fixed'")) {
      const d = JSON.parse(p.data);
      if (d.months < 3) run('UPDATE plans SET visible=0 WHERE id=?', p.id);
      else if (p.slug === 'fixed-3' && d.about === 'For money you will want back this season.') save(p, { ...d, about: FIXED[0].about });
    }
    // Wording the team saved before the change. The sentences are ours, so only those are replaced.
    const swap = [['You can ask to leave early after the first 7 days.', BLOCKS.fixed_exit.text.split(' You give up')[0]], ['Yes, after the first 7 days, by giving up some of the return.', 'Not in the first 3 months. After that you can leave a longer term by giving up some of the return.'], ['for 1 to 24 months', 'for 3 to 24 months'], ["Any time, with 7 days' notice", 'At the end of 3 months'], [" In Flex you can take money out with 7 days' notice.", '']];
    for (const b of all('SELECT * FROM blocks')) { const v = swap.reduce((t, [a, c]) => t.replaceAll(a, c), b.value); if (v !== b.value) run('UPDATE blocks SET value=? WHERE key=?', v, b.key); }
    audit(null, 'Set the shortest investment time', '3 months, for every plan and fixed term. Shorter ones are hidden.');
  },
  // 23 December 2026: newsletters, saved replies, system health, alerts to the team.
  () => {
    db.exec(`CREATE TABLE IF NOT EXISTS newsletters(id INTEGER PRIMARY KEY, subject TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL, send_at TEXT, sent_at TEXT, recipients INTEGER, error TEXT, created TEXT NOT NULL, updated TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS replies(id INTEGER PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS health(key TEXT PRIMARY KEY, ok_at TEXT, error TEXT, error_at TEXT);`);
    const add = (t, c, type) => all(`PRAGMA table_info(${t})`).some((x) => x.name === c) || db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${type}`);
    add('contacts', 'confirmed', 'TEXT'); add('outbox', 'newsletter_id', 'INTEGER'); add('outbox', 'next_at', 'INTEGER');
    run("UPDATE contacts SET confirmed=substr(source,-10) WHERE confirmed IS NULL AND source LIKE 'Website newsletter, confirmed ____-__-__'");
    run('INSERT OR IGNORE INTO templates VALUES(?,?,?)', 'alert', TEMPLATES.alert.subject, TEMPLATES.alert.body);
  },
  // 23 December 2026: live chat with an assistant and a team app.
  () => {
    db.exec('CREATE TABLE IF NOT EXISTS devices(id INTEGER PRIMARY KEY, admin_id INTEGER NOT NULL, endpoint TEXT UNIQUE NOT NULL, keys TEXT NOT NULL, created TEXT NOT NULL)');
    const add = (t, c, type) => all(`PRAGMA table_info(${t})`).some((x) => x.name === c) || db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${type}`);
    // handler: 'ai' or 'person'. stage: the opening question being asked, or empty. wants: the visitor is waiting for a person.
    add('tickets', 'handler', "TEXT NOT NULL DEFAULT 'ai'"); add('tickets', 'stage', 'TEXT'); add('tickets', 'asked', 'INTEGER NOT NULL DEFAULT 0'); add('tickets', 'wants', 'INTEGER NOT NULL DEFAULT 0'); add('messages', 'intake', 'INTEGER NOT NULL DEFAULT 0');
    // Chats a person had already answered stay with that person.
    run("UPDATE tickets SET handler='person' WHERE id IN (SELECT ticket_id FROM messages WHERE author='agent')");
  },
  // 23 December 2026: messaging apps. peer finds a person again without storing who they are; peer_box is their address there, encrypted.
  () => {
    const add = (t, c, type) => all(`PRAGMA table_info(${t})`).some((x) => x.name === c) || db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${type}`);
    // heard: when they last wrote. ext: the app's own number for a message. seen: messages already taken in.
    // ai_ok: the person agreed that AI may read this chat (1), refused (0), or was not asked. sent: see channels.js.
    add('tickets', 'peer', 'TEXT'); add('tickets', 'peer_box', 'TEXT'); add('tickets', 'ai_ok', 'INTEGER'); add('tickets', 'heard', 'TEXT');
    add('messages', 'sent', 'INTEGER'); add('messages', 'ext', 'TEXT');
    db.exec('CREATE INDEX IF NOT EXISTS i_peer ON tickets(peer) WHERE peer IS NOT NULL; CREATE INDEX IF NOT EXISTS i_unsent ON messages(id) WHERE sent=0; CREATE INDEX IF NOT EXISTS i_ext ON messages(ext) WHERE ext IS NOT NULL; CREATE TABLE IF NOT EXISTS seen(id TEXT PRIMARY KEY, at TEXT NOT NULL)');
  },
  // 23 December 2026: notes about a person, and deleting tickets. gone keeps the highest number deleted, so no ticket number is given out twice.
  () => db.exec(`CREATE TABLE IF NOT EXISTS people_notes(id INTEGER PRIMARY KEY, customer_id INTEGER, mail TEXT, peer TEXT, ticket_id INTEGER, body TEXT NOT NULL, admin_id INTEGER, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS gone(only INTEGER PRIMARY KEY CHECK(only=1), ticket INTEGER NOT NULL); INSERT OR IGNORE INTO gone VALUES(1,0);
CREATE TRIGGER IF NOT EXISTS ticket_gone AFTER DELETE ON tickets BEGIN UPDATE gone SET ticket=max(ticket,OLD.id); END;`),
  // 23 December 2026: WhatsApp no longer asks before AI answers. Someone who was asked and chose a person keeps that. The rest only asked for a person.
  () => {
    run("UPDATE tickets SET ai_ok=2 WHERE channel='whatsapp' AND ai_ok=0 AND NOT EXISTS(SELECT 1 FROM messages m WHERE m.ticket_id=tickets.id AND instr(plain(m.body),'Who would you like to chat with?')>0)");
    const b = one("SELECT value FROM blocks WHERE key='privacy_body'"), old = 'AI reads those chats only if you choose the AI assistant';
    if (b?.value.includes(old)) run("UPDATE blocks SET value=? WHERE key='privacy_body'", b.value.replace(old, 'When AI answers there, the chat tells you so or asks you first, and you can ask for a person at any time'));
  },
  // 23 December 2026: emails already read from a Microsoft mailbox. A step of its own, because servers do not repeat the ones above.
  () => db.exec('CREATE TABLE IF NOT EXISTS mail_seen(id TEXT PRIMARY KEY, at TEXT NOT NULL)'),
  // 25 December 2026: which lane an email uses. 'note' (notifications and marketing) goes by SMTP; 'reply' (conversations) goes by the Microsoft mailbox. Older rows are notifications.
  () => { const add = (t, c, type) => all(`PRAGMA table_info(${t})`).some((x) => x.name === c) || db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${type}`); add('outbox', 'kind', "TEXT NOT NULL DEFAULT 'note'"); },
  () => platformSchema(db),
  // Nine steps made tables for a practice area that no longer exists. They stay as empty steps, because servers count them.
  ...Array.from({ length: 9 }, () => () => {}),
  // 26 December 2026: people who write and check guides, question pages, team notes on countries, directory listings, and the monthly search report.
  () => {
    db.exec(`CREATE TABLE IF NOT EXISTS writers(id INTEGER PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL, title TEXT NOT NULL, qualifications TEXT NOT NULL, about TEXT NOT NULL, links TEXT NOT NULL DEFAULT '', confirmed TEXT NOT NULL, visible INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS answers(id INTEGER PRIMARY KEY, slug TEXT UNIQUE NOT NULL, question TEXT NOT NULL, short TEXT NOT NULL, topic TEXT NOT NULL, body TEXT NOT NULL, related TEXT NOT NULL DEFAULT '', status TEXT NOT NULL, updated TEXT NOT NULL, published TEXT, author_id INTEGER REFERENCES writers(id), reviewer_id INTEGER REFERENCES writers(id), reviewed TEXT);
CREATE TABLE IF NOT EXISTS country_notes(code TEXT PRIMARY KEY, stance TEXT NOT NULL, regulator TEXT NOT NULL, rules TEXT NOT NULL, sources TEXT NOT NULL DEFAULT '', checked TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS listings(id INTEGER PRIMARY KEY, name TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'todo', url TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', updated TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS search_months(month TEXT NOT NULL, kind TEXT NOT NULL, data TEXT NOT NULL, fetched TEXT NOT NULL, PRIMARY KEY(month,kind));
CREATE TABLE IF NOT EXISTS ai_mentions(id INTEGER PRIMARY KEY, month TEXT NOT NULL, provider TEXT NOT NULL, question TEXT NOT NULL, named INTEGER, linked INTEGER, answer TEXT, sites TEXT NOT NULL DEFAULT '[]', error TEXT, tries INTEGER NOT NULL DEFAULT 1, asked TEXT NOT NULL, UNIQUE(month,provider,question));`);
    const add = (t, c, type) => all(`PRAGMA table_info(${t})`).some((x) => x.name === c) || db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${type}`);
    add('articles', 'published', 'TEXT'); add('articles', 'author_id', 'INTEGER REFERENCES writers(id)'); add('articles', 'reviewer_id', 'INTEGER REFERENCES writers(id)'); add('articles', 'reviewed', 'TEXT');
    for (const a of loadAnswers()) run("INSERT OR IGNORE INTO answers(slug,question,short,topic,body,related,status,updated,published) VALUES(?,?,?,?,?,?,'published',?,?)", a.slug, a.question, a.summary, a.topic, a.body, a.related || '', now(), now());
    if (!one('SELECT 1 FROM listings')) for (const [name, note] of [['Google Business Profile', 'Needs the registered address and a check by post, phone or video.'], ['Bing Places', 'Can copy from Google Business Profile.'], ['LinkedIn company page', 'Use the same name, logo and description as the press page.'], ['Crunchbase', 'Company profile.'], ['Trustpilot', 'Claim the profile. Only genuine customers may review, and reviews are never paid for.'], ['Local chamber of commerce', 'Once the company is registered.']]) run('INSERT INTO listings(name,note,updated) VALUES(?,?,?)', name, note, now());
  },
  // 26 December 2026: the practice area and the test payment gateway are gone. Their tables go too, but only when they are empty.
  () => {
    for (const like of ['sandbox_%', 'nowpayments_test_%']) {
      const names = all("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE ? ORDER BY rowid DESC", like).map((t) => t.name);
      if (names.every((t) => !one(`SELECT 1 FROM ${t} LIMIT 1`))) for (const t of names) db.exec(`DROP TABLE ${t}`);
    }
    run("DELETE FROM settings WHERE key IN ('nowpayments_test_mode','nowpayments_sandbox_key')");
  },
  // 26 December 2026: guides and questions no longer say whether the site is open, so they stay true. A text that the team changed is left alone.
  () => {
    const swap = (table, col, slug, from, to) => run(`UPDATE ${table} SET ${col}=replace(${col},?,?) WHERE slug=?`, from, to, slug);
    swap('answers', 'short', 'is-whitmore-genuine', `Whitmore is not open yet and accepts no investments, deposits or loans today. Anyone who asks you for money in its name now is not acting for it. Its permissions will be published on this website before it opens.`,
      `Whitmore takes money only inside your own account on this website. Anyone who asks you for money in its name by email, chat, phone or social media is not acting for it. Its permissions are listed on this website once they can be checked.`);
    swap('answers', 'body', 'is-whitmore-genuine', `- You can read the website, open an account and contact us.\n- You cannot invest, deposit or borrow. No address for sending crypto has been published.\n`,
      `- The [status page](/status) shows which services are open.\n- An address for sending crypto appears only inside your account, after you log in.\n`);
    swap('answers', 'body', 'is-whitmore-genuine', `## What to look for when we open`,
      `## What to look for`);
    swap('articles', 'body', 'check-a-company', `If a company is not open yet and its permissions are not published, treat it as unproven. That includes us, which is why [we take no money today](/opening).`,
      `If the permissions of a company are not published, treat it as unproven. That includes us, so read what is [published and what is missing](/transparency).`);
    swap('articles', 'body', 'ways-to-hold-crypto', `[Whitmore's plans](/invest) are in this group, and are not open yet.`,
      `[Whitmore's plans](/invest) are in this group.`);
  },
  // 28 December 2026: a question page that says what the company is.
  () => { for (const a of loadAnswers().filter((x) => x.slug === 'what-is-whitmore-digital-capital')) run("INSERT OR IGNORE INTO answers(slug,question,short,topic,body,related,status,updated,published) VALUES(?,?,?,?,?,?,'published',?,?)", a.slug, a.question, a.summary, a.topic, a.body, a.related || '', now(), now()); },
  // 28 December 2026: questions say what is true today, never what comes later. A text that the team changed is left alone.
  () => {
    for (const [col, slug, from, to] of [
      ['body', 'is-crypto-insured', "There is no deposit insurance on any Whitmore plan or loan, and no government scheme covers it. What is planned for safekeeping is on the [custody page](/custody).",
        "There is no deposit insurance on any Whitmore plan or loan, and no government scheme covers it. Who holds crypto, and what that means for you, is on the [custody page](/custody)."],
      ['short', 'is-whitmore-genuine', "Whitmore takes money only inside your own account on this website. Anyone who asks you for money in its name by email, chat, phone or social media is not acting for it. Its permissions are listed on this website once they can be checked.",
        "Whitmore takes money only inside your own account on this website. Anyone who asks you for money in its name by email, chat, phone or social media is not acting for it. Compare what it says about itself with the public registers."],
      ['body', 'is-whitmore-genuine', "- Whitmore does not claim a licence in any country at this time.",
        "- What the company has published about itself is on the [transparency page](/transparency)."],
      ['body', 'is-whitmore-genuine', "The [transparency page](/transparency) lists what we have said we will publish: company details, custodian, outside reviewer and results after costs. Check each one with its source, as you should with any company. [How to check a financial company](/learn/check-a-company) shows where to look.",
        "Look for the registered company, its licences, who holds the crypto, an outside reviewer and results after costs. If one of them is not on the transparency page, we have not published it, so ask us before you decide. Check each one with its source, as you should with any company. [How to check a financial company](/learn/check-a-company) shows where to look."],
      ['body', 'management-fee-cost', "What Whitmore plans to charge is listed on the [fees page](/fees).",
        "What Whitmore charges is listed on the [fees page](/fees)."],
      ['body', 'what-is-whitmore-digital-capital', "The [status page](/status) shows each service. Pages about a plan or a loan can be read before that service opens.",
        "The [status page](/status) shows each service that is running, and [what you can use today](/opening) shows how to begin."],
      ['body', 'what-is-whitmore-digital-capital', "Several companies use the name Whitmore, so a search can show the wrong one. Before you take a page, a profile or a register entry to be about Whitmore Digital Capital, check that this website links to it. The [about page](/about) lists the company details published so far.",
        "Several companies use the name Whitmore, so a search can show the wrong one. Before you take a page, a profile or a register entry to be about Whitmore Digital Capital, check that this website links to it. The [about page](/about) lists the company details."],
      ['body', 'what-is-whitmore-digital-capital', "Read [how to check that Whitmore Digital Capital is genuine](/answers/is-whitmore-genuine), and compare each detail with its source. Whitmore does not claim a licence in any country at this time.",
        "Read [how to check that Whitmore Digital Capital is genuine](/answers/is-whitmore-genuine), and compare each detail with its source. Licences appear on the [transparency page](/transparency) when the company publishes them."],
    ]) run(`UPDATE answers SET ${col}=replace(${col},?,?) WHERE slug=?`, from, to, slug);
  },
];
migrateReviews(db);
db.exec('BEGIN IMMEDIATE');
try {
  const done = one('PRAGMA user_version').user_version;
  STEPS.slice(done).forEach((step) => step());
  if (done < STEPS.length) db.exec(`PRAGMA user_version=${STEPS.length}`);
  documentStore(db); run('INSERT OR IGNORE INTO templates VALUES(?,?,?)', 'document', TEMPLATES.document.subject, TEMPLATES.document.body);
  rulesSchema(db); crmSchema(db); contentSchema(db); leadsSchema(db);
  reviewGuards(db);
  salesSchema(db); // Safe to repeat, so it has no number of its own.
  meetingSchema(db);
  inboxSchema(db);
  automationSchema(db);
  // Real deposits, withdrawals and their ledger. Safe to repeat, so it runs at every start and does not depend on the step count.
  moneySchema(db); productsSchema(db); safetySchema(db);
  run('INSERT OR IGNORE INTO templates VALUES(?,?,?)', 'money', TEMPLATES.money.subject, TEMPLATES.money.body);
  db.exec('COMMIT');
} catch (e) { db.exec('ROLLBACK'); throw e; }
// Not a numbered step: every part of it checks what is already there.
complianceSchema(db);
