/**
 * Customer documents: sent by staff with one click or by the app at a step, signed online, and kept with a signing record.
 *
 * For other parts of the app:
 *   issueFor('investment' | 'loan' | 'signup', customerId, vars, key)  sends what that step needs. The same key sends nothing twice.
 *   signedFor('investment' | 'loan', key)   true once nothing sent for that key is waiting, declined or withdrawn.
 *   dropFor('investment' | 'loan', key, why) withdraws what is still unsigned, when the investment or loan is cancelled.
 *   outstanding(customerId)                 sign-up documents this customer still has to sign.
 *   onSigned('investment' | 'loan', fn)     fn({ customerId, key }) after the last signature for a key. signedFor stays the source of truth.
 */
import { createHash, randomUUID } from 'node:crypto';
import { db, all, one, run, now, setting, audit } from './db.js';
import { sign } from './security.js';
import { date } from './html.js';
import { countryName } from './defaults.js';
import { sendTemplate, link } from './mail.js';
import { documentDigest } from './document-schema.js';

export const STATEMENT = 'I have read this document. I agree to it and to sign it electronically. I understand that my typed name has the same effect as a signature on paper where the law allows it.';
export const EVENTS = {
  signup: { name: 'Sign-up, when a customer confirms their email', fields: {} },
  investment: { name: 'A new investment', fields: { plan: 'Plan', amount: 'Amount', term: 'Term', start: 'Start date', end: 'End date', fee: 'Fee', result: 'How the result is worked out' } },
  loan: { name: 'A new loan', fields: { loan: 'Loan', amount: 'Amount borrowed', collateral: 'Crypto pledged', term: 'Term', interest: 'Interest', fee: 'Fee', repayment: 'How it is repaid', start: 'Start date', end: 'Final repayment date' } },
  none: { name: 'Only when your team sends it', fields: {} },
};
export const AUDIENCES = { all: 'Everyone', person: 'Individuals only', company: 'Companies only' };
/** Filled in by the app for every document. */
export const BASE = { account_name: 'Customer or company name', customer_name: 'Person who signs', email: 'Their email', country: 'Their country', date: "Today's date", company_name: 'Your trading name', legal_name: 'Your registered name', min_months: 'Shortest term in months', management_fee: 'Management fee in %', loan_fee: 'Loan fee in %', loan_warn: 'Loan warning level in %', loan_sale: 'Loan sale level in %', loan_hours: 'Hours to act after a warning' };
const base = (c) => ({ account_name: c.company || c.name, customer_name: c.name, email: c.email, country: countryName(c.country), date: date(now()), company_name: setting('company_name'), legal_name: setting('legal_name') || setting('company_name'),
  ...Object.fromEntries(['min_months', 'management_fee', 'loan_fee', 'loan_warn', 'loan_sale', 'loan_hours'].map((k) => [k, setting(k)])) });

export const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
/** Works alone and inside a caller's transaction. */
function atomic(fn) {
  db.exec('SAVEPOINT documents');
  try { const r = fn(); db.exec('RELEASE documents'); return r; } catch (e) { db.exec('ROLLBACK TO documents; RELEASE documents'); throw e; }
}
const log = (id, who, action, ip = null) => run('INSERT INTO doc_events(document_id,who,action,ip,created) VALUES(?,?,?,?,?)', id, who, action, ip, now());

// ---- Templates
const LATEST = `SELECT k.*,v.id version_id,v.version,v.title,v.body,v.digest,v.who,v.created,c.lawyer,c.created checked FROM doc_kinds k
  JOIN doc_versions v ON v.slug=k.slug AND v.version=(SELECT max(version) FROM doc_versions WHERE slug=k.slug) LEFT JOIN doc_checks c ON c.version_id=v.id`;
export const templates = () => all(`${LATEST} ORDER BY k.active DESC,CASE k.event WHEN 'signup' THEN 0 WHEN 'investment' THEN 1 WHEN 'loan' THEN 2 ELSE 3 END,k.rowid`);
export const template = (slug) => one(`${LATEST} WHERE k.slug=?`, slug);
export const versions = (slug) => all('SELECT v.*,c.lawyer FROM doc_versions v LEFT JOIN doc_checks c ON c.version_id=v.id WHERE v.slug=? ORDER BY v.version DESC', slug);
export const placeholders = (text) => [...new Set([...String(text).matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]))];
/** The details staff type in when they send this document themselves: name and label. */
export const askFor = (t) => placeholders(`${t.title} ${t.body}`).filter((k) => !Object.hasOwn(BASE, k)).map((k) => [k, EVENTS[t.event].fields[k] || k.replaceAll('_', ' ').replace(/^./, (x) => x.toUpperCase())]);
/** A document sent by the app can only hold details the app has at that step. */
function checkFields(event, text) {
  if (event === 'none') return;
  const bad = placeholders(text).filter((k) => !Object.hasOwn(BASE, k) && !Object.hasOwn(EVENTS[event].fields, k));
  if (bad.length) fail(`These details are not known at that step: ${bad.map((k) => `{{${k}}}`).join(', ')}. Remove them, or choose "${EVENTS.none.name}".`);
}
const wording = (title, body) => {
  const t = String(title || '').trim(), b = String(body || '').replace(/\r/g, '').trim();
  if (!t || t.length > 120) fail('Enter a title of up to 120 characters.');
  if (!b || b.length > 100000) fail('Enter the wording of the document.');
  return [t, b];
};
function rules(f) {
  if (!Object.hasOwn(EVENTS, f.event) || !Object.hasOwn(AUDIENCES, f.audience)) fail('Choose when it is sent and who gets it.');
  const days = Number(f.days || 0);
  if (!Number.isInteger(days) || days < 0 || days > 365) fail('Days to sign must be a whole number from 0 to 365.');
  return { event: f.event, audience: f.audience, days, auto: f.auto ? 1 : 0, sign: f.needs_sign ? 1 : 0, active: f.active ? 1 : 0 };
}
const addVersion = (slug, version, title, body, who) => run('INSERT INTO doc_versions VALUES(?,?,?,?,?,?,?,?)', randomUUID(), slug, version, title, body, documentDigest(slug, version, title, body), who, now());
export function createTemplate(admin, f) {
  const [title, body] = wording(f.title, f.body), r = rules({ ...f, active: 1 });
  checkFields(r.event, `${title} ${body}`);
  const root = title.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50).replace(/^new$/, '') || 'document';
  return atomic(() => {
    let slug = root; for (let i = 2; one('SELECT 1 FROM doc_kinds WHERE slug=?', slug); i++) slug = `${root}-${i}`;
    run('INSERT INTO doc_kinds(slug,event,auto,audience,needs_sign,days,active) VALUES(?,?,?,?,?,?,1)', slug, r.event, r.auto, r.audience, r.sign, r.days);
    addVersion(slug, 1, title, body, admin.name); audit(admin, 'Added a document template', title);
    return slug;
  });
}
export function publishVersion(admin, slug, f) {
  const [title, body] = wording(f.title, f.body);
  return atomic(() => {
    const t = template(slug) || fail('Document not found', 404);
    if (Number(f.version) !== t.version) fail('Someone published a newer version while you were editing. Open it again before you save.', 409);
    checkFields(t.event, `${title} ${body}`);
    if (title === t.title && body === t.body) fail('The wording is the same as the current version.');
    addVersion(slug, t.version + 1, title, body, admin.name); audit(admin, 'Published a document version', `${title}, version ${t.version + 1}`);
  });
}
export function saveRules(admin, slug, f) {
  const r = rules(f);
  atomic(() => {
    const t = template(slug) || fail('Document not found', 404);
    checkFields(r.event, `${t.title} ${t.body}`);
    run('UPDATE doc_kinds SET event=?,auto=?,audience=?,needs_sign=?,days=?,active=? WHERE slug=?', r.event, r.auto, r.audience, r.sign, r.days, r.active, slug);
    audit(admin, 'Changed document rules', `${t.title}: ${JSON.stringify(r)}`);
  });
}
export function markChecked(admin, slug, version, lawyer) {
  const name = String(lawyer || '').trim().slice(0, 120), v = one('SELECT * FROM doc_versions WHERE slug=? AND version=?', slug, Number(version) || 0);
  if (!v) fail('Document not found', 404);
  if (!name) fail('Enter who checked it.');
  if (run('INSERT OR IGNORE INTO doc_checks VALUES(?,?,?,?)', v.id, name, admin.name, now()).changes) audit(admin, 'Recorded a legal check', `${v.title}, version ${v.version}, checked by ${name}`);
}

// ---- Sending
/** Details become plain text: no line breaks, and none of the marks that make links, bold or table cells. */
const tidy = (v) => String(v ?? '').replace(/[\r\n]+/g, ' ').replace(/[*[\]{}|]/g, '').trim().slice(0, 500);
const fill = (s, v) => s.replace(/\{\{(\w+)\}\}/g, (_m, k) => (Object.hasOwn(v, k) && tidy(v[k])) || fail(`Missing detail: ${EVENTS.loan.fields[k] || EVENTS.investment.fields[k] || k.replaceAll('_', ' ')}`));
const suits = (t, c) => t.audience === 'all' || t.audience === c.kind;
const OPEN = "status IN ('sent','viewed')", LIVE = `(${OPEN} AND (due_at IS NULL OR due_at>?))`;
export const state = (d) => (['sent', 'viewed'].includes(d.status) && d.due_at && d.due_at <= now() ? 'expired' : d.status);
export const canSign = (d) => !!d.needs_sign && ['sent', 'viewed'].includes(state(d));
export const person = (id) => { const c = one('SELECT * FROM customers WHERE id=?', Number(id) || 0) || fail('Customer not found', 404); if (c.disabled) fail('This account is blocked.'); if (!c.verified) fail('This customer has not confirmed their email address yet.'); return c; };

function place(c, t, vars, { key = null, who }) {
  const v = { ...vars, ...base(c) }, title = fill(t.title, v), body = fill(t.body, v), id = randomUUID(), at = now();
  // A new copy of a general document takes the place of one that is still waiting.
  if (key === null) for (const d of all(`SELECT id FROM documents WHERE customer_id=? AND slug=? AND key IS NULL AND ${OPEN}`, c.id, t.slug)) { run("UPDATE documents SET status='withdrawn',reason='Replaced by a newer copy',updated=? WHERE id=?", at, d.id); log(d.id, who, 'Replaced by a newer copy'); }
  run('INSERT INTO documents(id,customer_id,version_id,slug,version,title,body,digest,signer,email,company,needs_sign,event,key,sent_by,status,due_at,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    id, c.id, t.version_id, t.slug, t.version, title, body, documentDigest(t.slug, t.version, title, body), c.name, c.email, c.kind === 'company' ? c.company : null, t.needs_sign, t.event, key, who, 'sent', t.days ? new Date(Date.now() + t.days * 864e5).toISOString() : null, at, at);
  log(id, who, 'Sent');
  return one('SELECT * FROM documents WHERE id=?', id);
}
const list = (docs) => docs.map((d) => `- ${d.title}`).join('\n');
const mail = (c, subject, message, docs) => sendTemplate('document', c.email, { name: c.name, subject, message, link: link(docs.length === 1 ? `/account/documents/${docs[0].id}` : '/account/documents') });
function announce(c, docs) {
  if (!docs.length) return;
  const many = docs.length > 1, toSign = docs.some((d) => d.needs_sign);
  mail(c, toSign ? (many ? 'You have documents to sign' : `Please sign: ${docs[0].title}`) : `New document: ${docs[0].title}`, `${toSign ? `Please read and sign ${many ? 'these documents' : 'this document'} in your account:` : 'This is now in your account:'}\n\n${list(docs)}`, docs);
}
/** Staff send one document to one customer. */
export function sendDocument(admin, customerId, slug, vars = {}) {
  return atomic(() => {
    const c = person(customerId), t = template(slug);
    if (!t?.active) fail('That document is not in use.', 404);
    if (!suits(t, c)) fail(`"${t.title}" is for ${AUDIENCES[t.audience].toLowerCase()}.`);
    // Two investments or loans can have the same document open at once, so those do not replace each other.
    const d = place(c, t, vars, { key: ['investment', 'loan'].includes(t.event) ? `staff:${randomUUID()}` : null, who: admin.name });
    announce(c, [d]); audit(admin, 'Sent a document', `${d.title}, version ${d.version}, to customer ${c.id}`);
    return d;
  });
}
/** Sends everything set to go out by itself at a step. Returns the documents for this key, old or new. */
export function issueFor(event, customerId, vars = {}, key = null, { quiet = false } = {}) {
  if (!Object.hasOwn(EVENTS, event) || event === 'none') fail('Unknown step');
  if (event !== 'signup' && !key) fail('A key is needed, such as the investment or loan number');
  const k = event === 'signup' ? null : String(key);
  return atomic(() => {
    const c = person(customerId), fresh = [], docs = [];
    for (const t of all(`${LATEST} WHERE k.event=? AND k.auto=1 AND k.active=1 ORDER BY k.rowid`, event).filter((x) => suits(x, c))) {
      const old = k === null ? one(`SELECT * FROM documents WHERE customer_id=? AND slug=? AND key IS NULL AND status<>'withdrawn' ORDER BY rowid DESC`, c.id, t.slug)
        : one(`SELECT * FROM documents WHERE customer_id=? AND event=? AND key=? AND slug=? AND (status='signed' OR ${LIVE}) ORDER BY rowid DESC`, c.id, event, k, t.slug, now());
      if (old && state(old) !== 'expired') { docs.push(old); continue; }
      const d = place(c, t, vars, { key: k, who: 'Automatic' }); docs.push(d); fresh.push(d);
    }
    if (!quiet) announce(c, fresh);
    return docs;
  });
}
/** Each kind of document counts by its newest copy, so a declined or withdrawn one needs a new signature. */
export const signedFor = (event, key) => { const last = new Map(); for (const d of all('SELECT slug,status,needs_sign FROM documents WHERE event=? AND key=? ORDER BY rowid', event, String(key))) last.set(d.slug, d); return [...last.values()].every((d) => !d.needs_sign || d.status === 'signed'); };
export function outstanding(customerId) {
  const c = person(customerId);
  issueFor('signup', c.id);
  return all(`${LATEST} WHERE k.event='signup' AND k.auto=1 AND k.active=1 AND k.needs_sign=1 ORDER BY k.rowid`)
    .filter((t) => suits(t, c) && !one("SELECT 1 FROM documents WHERE customer_id=? AND slug=? AND status='signed'", c.id, t.slug))
    .map((t) => { const d = one('SELECT id,status FROM documents WHERE customer_id=? AND slug=? ORDER BY rowid DESC', c.id, t.slug); return { slug: t.slug, title: t.title, id: d.id, status: d.status }; });
}
/** Active customers who have neither signed nor been sent the current version. */
const missing = (t) => all(`SELECT * FROM customers c WHERE disabled=0 AND verified=1 AND NOT EXISTS(SELECT 1 FROM documents d WHERE d.customer_id=c.id AND d.version_id=? AND (d.status IN ('signed','declined') OR ${LIVE}))`, t.version_id, now()).filter((c) => suits(t, c));
export const missingCount = (t) => (t.active && !askFor(t).length && ['signup', 'none'].includes(t.event) ? missing(t).length : 0);
export function sendToMissing(admin, slug, version) {
  return atomic(() => {
    const t = template(slug);
    if (!t || t.version !== Number(version)) fail('There is a newer version. Open the page again.', 409);
    if (!missingCount(t)) fail('Every customer already has this version.');
    const people = missing(t);
    for (const c of people) announce(c, [place(c, t, {}, { who: admin.name })]);
    audit(admin, 'Sent a document to all customers who did not have it', `${t.title}, version ${t.version}, ${people.length} customers`);
    return people.length;
  });
}

// ---- The customer's side
export const libraryOf = (customerId) => all('SELECT d.*,s.signed_at FROM documents d LEFT JOIN doc_signatures s ON s.document_id=d.id WHERE d.customer_id=? ORDER BY d.rowid DESC', customerId);
export const waitingFor = (customerId) => libraryOf(customerId).filter(canSign).reverse();
export const documentOf = (customerId, id) => one("SELECT * FROM documents WHERE id=? AND customer_id=? AND status<>'withdrawn'", String(id), customerId);
export const document = (id) => one('SELECT * FROM documents WHERE id=?', String(id));
export const signatureOf = (id) => one('SELECT * FROM doc_signatures WHERE document_id=?', id);
export const historyOf = (id) => all('SELECT * FROM doc_events WHERE document_id=? ORDER BY id', id);
export function opened(d, ip) {
  if (d.status !== 'sent' || state(d) === 'expired') return;
  atomic(() => { if (run("UPDATE documents SET status='viewed',updated=? WHERE id=? AND status='sent'", now(), d.id).changes) log(d.id, d.signer, 'Opened', ip); });
}
const same = (s) => String(s || '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
export const nameMatches = (d, name) => same(name) === same(d.signer);
const record = (s) => JSON.stringify([s.id, s.document_id, s.customer_id, s.digest, s.typed_name, s.capacity, s.statement, s.method, s.ip, s.agent, s.signed_at]);
/** The text and the signing record are still exactly what was signed. */
export function intact(d) {
  const s = signatureOf(d.id);
  if (!s) return false;
  const digest = documentDigest(d.slug, d.version, d.title, d.body), hash = createHash('sha256').update(record(s)).digest('hex');
  return digest === d.digest && digest === s.digest && hash === s.record && sign(`doc:${hash}`) === s.seal;
}
const handlers = { signup: [], investment: [], loan: [] };
export const onSigned = (event, fn) => handlers[event].push(fn);
/** The caller has already checked the password or two-step code. method says which. */
export function signDocument(customer, id, { digest, name, capacity, agree, method, ip, agent }) {
  const d = atomic(() => {
    const x = documentOf(customer.id, id) || fail('Document not found', 404);
    if (x.status === 'signed') fail('You have already signed this document.', 409);
    if (!canSign(x)) fail('This document can no longer be signed. Contact us if you need a new copy.', 409);
    if (digest !== x.digest || documentDigest(x.slug, x.version, x.title, x.body) !== x.digest) fail('The document on your screen is not the current one. Open it again.', 409);
    if (!agree) fail('Tick the box to agree.');
    if (!nameMatches(x, name)) fail(`Type your name as it is in the document: ${x.signer}`);
    const role = x.company ? String(capacity || '').trim().slice(0, 80) : null;
    if (x.company && !role) fail(`Enter your role at ${x.company}.`);
    const s = { id: randomUUID(), document_id: x.id, customer_id: customer.id, digest: x.digest, typed_name: String(name).trim().slice(0, 120), capacity: role, statement: STATEMENT, method, ip: String(ip || ''), agent: String(agent || '').slice(0, 300), signed_at: now() };
    const hash = createHash('sha256').update(record(s)).digest('hex');
    run('INSERT INTO doc_signatures VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)', ...Object.values(s), hash, sign(`doc:${hash}`));
    log(x.id, x.signer, 'Signed', s.ip);
    run("UPDATE documents SET status='signed',updated=? WHERE id=?", s.signed_at, x.id);
    mail(customer, `Signed: ${x.title}`, `Thank you. You signed **${x.title}** on ${date(s.signed_at)}. Your signed copy is in your account, where you can read and download it at any time.\n\nIf this was not you, contact us at once.`, [x]);
    return document(x.id);
  });
  // The signature is saved by now, so a fault in what follows cannot undo it.
  if (d.key && signedFor(d.event, d.key)) for (const fn of handlers[d.event] || []) { try { fn({ customerId: customer.id, key: d.key }); } catch (e) { console.error('After signing:', e.message); } }
  return d;
}
export function declineDocument(customer, id, reason, ip) {
  const why = String(reason || '').trim().slice(0, 1000);
  if (!why) fail('Tell us why, so that we can help.');
  return atomic(() => {
    const d = documentOf(customer.id, id) || fail('Document not found', 404);
    if (!canSign(d)) fail('This document is no longer waiting for you.', 409);
    run("UPDATE documents SET status='declined',reason=?,updated=? WHERE id=?", why, now(), d.id); log(d.id, d.signer, 'Declined', ip);
    return d;
  });
}
export function withdrawDocument(admin, id, reason) {
  atomic(() => {
    const d = document(id) || fail('Document not found', 404);
    if (!['sent', 'viewed'].includes(d.status)) fail('Only a document that is still waiting can be withdrawn.', 409);
    run("UPDATE documents SET status='withdrawn',reason=?,updated=? WHERE id=?", String(reason || '').trim().slice(0, 500) || null, now(), d.id); log(d.id, admin.name, 'Withdrawn');
    audit(admin, 'Withdrew a document', `${d.title}, customer ${d.customer_id}`);
  });
}
export function dropFor(event, key, why) {
  for (const d of all(`SELECT id FROM documents WHERE event=? AND key=? AND ${OPEN}`, event, String(key))) { run("UPDATE documents SET status='withdrawn',reason=?,updated=? WHERE id=?", why, now(), d.id); log(d.id, 'Automatic', 'Withdrawn'); }
}
/** The same text again, for someone who changed their mind or ran out of time. */
export const canResend = (d) => !!d.customer_id && ['declined', 'withdrawn', 'expired'].includes(state(d)) && !one('SELECT 1 FROM documents WHERE customer_id=? AND slug=? AND key IS ? AND rowid>(SELECT rowid FROM documents WHERE id=?)', d.customer_id, d.slug, d.key, d.id);
export function resendDocument(admin, id) {
  return atomic(() => {
    const d = document(id) || fail('Document not found', 404);
    if (!canResend(d)) fail('This document cannot be sent again. Look for a newer copy.', 409);
    const c = person(d.customer_id), fresh = randomUUID(), at = now(), days = template(d.slug).days;
    if (c.name !== d.signer || c.email !== d.email) fail('The name or email of this customer has changed since. Send a new document instead.', 409);
    run(`INSERT INTO documents(id,customer_id,version_id,slug,version,title,body,digest,signer,email,company,needs_sign,event,key,sent_by,status,due_at,created,updated)
      SELECT ?,customer_id,version_id,slug,version,title,body,digest,signer,email,company,needs_sign,event,key,?,'sent',?,?,? FROM documents WHERE id=?`, fresh, admin.name, days ? new Date(Date.now() + days * 864e5).toISOString() : null, at, at, id);
    log(fresh, admin.name, 'Sent again'); const x = document(fresh); announce(c, [x]); audit(admin, 'Sent a document again', `${d.title}, customer ${c.id}`);
    return x;
  });
}

// ---- Reminders
function remind(c, docs, who) {
  mail(c, docs.length > 1 ? 'Reminder: documents to sign' : `Reminder: please sign ${docs[0].title}`, `${docs.length > 1 ? 'These documents are' : 'This document is'} still waiting for your signature:\n\n${list(docs)}`, docs);
  for (const d of docs) { run('UPDATE documents SET reminders=reminders+1,reminded_at=? WHERE id=?', now(), d.id); log(d.id, who, 'Reminder sent'); }
}
export function remindOne(admin, id) {
  atomic(() => { const d = document(id); if (!d || !canSign(d)) fail('This document is not waiting for a signature.', 409); remind(person(d.customer_id), [d], admin.name); });
}
/** At most three reminders for each document, one email for all of a customer's documents. */
export function remindDue() {
  const days = Number(setting('doc_remind_days'));
  if (!(days > 0)) return;
  const before = new Date(Date.now() - days * 864e5).toISOString(), people = new Map();
  for (const d of all(`SELECT d.* FROM documents d JOIN customers c ON c.id=d.customer_id WHERE d.needs_sign=1 AND d.reminders<3 AND ${LIVE.replaceAll('status', 'd.status')} AND coalesce(d.reminded_at,d.created)<=? AND c.disabled=0 AND c.verified=1 ORDER BY d.rowid`, now(), before)) people.set(d.customer_id, [...(people.get(d.customer_id) || []), d]);
  for (const [id, docs] of people) atomic(() => remind(person(id), docs, 'Automatic'));
}

// ---- Copies of a person's information, and closing accounts
export const documentsExport = (customerId) => libraryOf(customerId).map((d) => { const s = signatureOf(d.id); return { title: d.title, version: d.version, status: state(d), sent: d.created, text: d.body, fingerprint: d.digest, signature: s ? { name: s.typed_name, role: s.capacity, agreed_to: s.statement, checked_by: s.method, ip: s.ip, browser: s.agent, signed: s.signed_at } : null }; });
/** Unsigned documents go. Signed ones stay as a record, no longer tied to an account. Call inside the closing transaction. */
export function releaseDocuments(customerId) {
  run("DELETE FROM doc_events WHERE document_id IN (SELECT id FROM documents WHERE customer_id=? AND status<>'signed')", customerId);
  run("DELETE FROM documents WHERE customer_id=? AND status<>'signed'", customerId);
  run('UPDATE documents SET customer_id=NULL WHERE customer_id=?', customerId);
}
