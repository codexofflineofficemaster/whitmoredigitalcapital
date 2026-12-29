import { needsOther } from './review-policy.js';
/** Legal approvals: which product may be offered to whom, where and through which channel. And the exact words that may be sent. Both are kept in versions. */
import { all, one, run, now, audit } from './db.js';
import { COUNTRIES, excluded, day } from './markets.js';
import { plainName } from './countries.js';
import { checkSelling } from './claims.js';
import { sha } from './security.js';

/** Product lines are kept apart: an approval for one never opens another. needs: the services that must also be open in the country. */
export const PRODUCTS = {
  investments: { name: 'Investments', needs: ['investments'] }, loans: { name: 'Loans', needs: ['loans'] }, company: { name: 'Company accounts', needs: ['investments'] },
  partners: { name: 'Licensed partners', needs: [] }, education: { name: 'General education', needs: [] },
};
export const AUDIENCES = { private: 'Private people', professional: 'Professional investors', company: 'Companies', adviser: 'Advisers and partners' };
export const CHANNELS = { email: 'Email', linkedin: 'LinkedIn', page: 'Landing page', advert: 'Advert', social: 'Social post' };
/** Records from before December 2026 can name a channel that is gone. */
export const channelLabel = (c) => CHANNELS[c] || 'A closed channel';
export const productName = (p) => PRODUCTS[p]?.name || p;
const wrong = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const read = (r) => r && { ...r, audiences: JSON.parse(r.audiences), countries: JSON.parse(r.countries), channels: JSON.parse(r.channels) };
export const getRule = (id) => read(one('SELECT * FROM legal_approvals WHERE id=?', Number(id) || 0));
export const rules = () => all('SELECT * FROM legal_approvals ORDER BY rule DESC,version DESC LIMIT 500').map(read);
export const ruleName = (r) => `rule ${r.rule}, version ${r.version}`;
const realDay = (s) => /^\d{4}-\d\d-\d\d$/.test(s || '') && !Number.isNaN(Date.parse(s));

/**
 * Records a new rule, or a new version of `rule`. An "allow" rule waits for a reviewer. A "block" rule works at once, because stopping something should never wait.
 */
export function saveRule(b, admin) {
  const pick = (v, from) => [...new Set([v || []].flat())].filter((x) => (Array.isArray(from) ? from.includes(x) : Object.hasOwn(from, x))), t = (k, n = 500) => String(b[k] ?? '').trim().slice(0, n);
  const effect = b.effect === 'block' ? 'block' : 'allow', audiences = pick(b.audiences, AUDIENCES), channels = pick(b.channels, CHANNELS), countries = pick(b.countries, COUNTRIES), from = t('from') || day(), to = t('to') || null, old = b.rule ? one('SELECT max(version) v FROM legal_approvals WHERE rule=?', Number(b.rule))?.v : 0;
  if (!Object.hasOwn(PRODUCTS, b.product)) wrong('Choose a product.');
  if (b.rule && !old) wrong('That rule does not exist.', 404);
  if (!audiences.length || !channels.length || !countries.length) wrong('Choose at least one audience, one channel and one country.');
  if (!realDay(from) || (to && (!realDay(to) || to < from))) wrong('Check the two dates.');
  if (!t('reason')) wrong('Write the reason for this rule.');
  if (effect === 'allow') {
    if (!to) wrong('Give the last day on which the approval counts.');
    if (!t('lawyer') || !t('document')) wrong('Name the lawyer and the document that this approval comes from.');
    const banned = countries.filter(excluded); if (banned.length) wrong(`Banned countries cannot be approved: ${banned.map(plainName).join(', ')}.`);
  }
  const rule = b.rule ? Number(b.rule) : one('SELECT coalesce(max(rule),0)+1 n FROM legal_approvals').n;
  const id = Number(run('INSERT INTO legal_approvals(rule,version,effect,product,audiences,countries,channels,consent,lawyer,document,valid_from,valid_to,reason,state,recorded_by,recorded) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    rule, (old || 0) + 1, effect, b.product, JSON.stringify(audiences), JSON.stringify(countries), JSON.stringify(channels), b.consent === '0' ? 0 : 1, t('lawyer', 200), t('document'), from, to, t('reason', 1000), effect === 'block' ? 'confirmed' : 'recorded', admin.id, now()).lastInsertRowid);
  if (effect === 'block') replaceOlder(getRule(id), admin);
  audit(admin, effect === 'block' ? 'Blocked outreach with a rule' : 'Recorded a legal approval', `Rule ${rule}, version ${(old || 0) + 1}`);
  return getRule(id);
}
const replaceOlder = (r, admin) => run("UPDATE legal_approvals SET state='replaced',ended_by=?,ended=?,why='A newer version counts' WHERE rule=? AND version<? AND state IN ('confirmed','recorded')", admin.id, now(), r.rule, r.version);
/** Confirmation is always explicit, even with one reviewer. */
export function confirmRule(id, admin) {
  const r = getRule(id);
  if (!r || r.state !== 'recorded') wrong('This approval is not waiting for confirmation.', 409);
  if (needsOther(r.recorded_by, admin)) wrong('Someone else must confirm this. The person who records a legal approval cannot confirm it.', 403);
  if (r.valid_to < day()) wrong('This approval has already run out.', 409);
  replaceOlder(r, admin); run("UPDATE legal_approvals SET state='confirmed',confirmed_by=?,confirmed=? WHERE id=?", admin.id, now(), r.id);
  audit(admin, 'Confirmed a legal approval', `Rule ${r.rule}, version ${r.version}`); return getRule(id);
}
export function withdrawRule(id, admin, why) {
  const r = getRule(id), said = String(why || '').trim().slice(0, 500);
  if (!r || !['recorded', 'confirmed'].includes(r.state)) wrong('This rule has already ended.', 409);
  if (!said) wrong('Write why the rule ends.');
  // Taking away a block opens something, so apply the same review policy.
  if (r.effect === 'block' && needsOther(r.recorded_by, admin)) wrong('Someone else must lift a block that you set.', 403);
  run("UPDATE legal_approvals SET state='withdrawn',ended_by=?,ended=?,why=? WHERE id=?", admin.id, now(), said, r.id); audit(admin, 'Ended a rule', `Rule ${r.rule}, version ${r.version}. ${said}`);
}
/** Finds the rule that decides. Returns { rule } or { code, reason, rule? }, where rule is the version that came closest. */
export function approvalFor({ product, audience, country, channel, at = now() }) {
  const d = day(at), list = all("SELECT * FROM legal_approvals WHERE state='confirmed' AND product=?", product).map(read).filter((r) => r.countries.includes(country)), what = productName(product).toLowerCase(), where = plainName(country);
  const block = list.find((r) => r.effect === 'block' && r.audiences.includes(audience) && r.channels.includes(channel) && r.valid_from <= d && (!r.valid_to || r.valid_to >= d));
  if (block) return { code: 'rule_block', rule: block, reason: `Blocked by ${ruleName(block)}: ${block.reason}` };
  const allow = list.filter((r) => r.effect === 'allow'), fit = allow.filter((r) => r.audiences.includes(audience) && r.channels.includes(channel)).sort((a, b) => (a.valid_to < b.valid_to ? 1 : -1)), good = fit.find((r) => r.valid_from <= d && r.valid_to >= d);
  if (good) return { rule: good };
  if (fit.length) return fit[0].valid_from > d ? { code: 'rule_later', rule: fit[0], reason: `The approval (${ruleName(fit[0])}) starts on ${fit[0].valid_from}.` } : { code: 'rule_expired', rule: fit[0], reason: `The approval (${ruleName(fit[0])}) ran out on ${fit[0].valid_to}.` };
  const other = allow.find((r) => r.channels.includes(channel) && r.valid_from <= d && r.valid_to >= d);
  if (other) return { code: 'audience', rule: other, reason: `${AUDIENCES[audience] || 'This audience'} may not be approached about ${what} in ${where} (${ruleName(other)}).` };
  const near = allow.find((r) => r.audiences.includes(audience) && r.valid_from <= d && r.valid_to >= d);
  if (near) return { code: 'channel', rule: near, reason: `${CHANNELS[channel]} is not approved for ${what} in ${where} (${ruleName(near)}).` };
  return { code: 'rule_missing', reason: `Nobody has recorded and confirmed a legal approval for ${what} in ${where}.` };
}

// ---- Wording
const tidy = (s) => String(s || '').replace(/\r/g, '').replace(/[ \t]+$/gm, '').trim();
export const print = (text) => sha(tidy(text));
export const copyBlocks = () => all('SELECT c.*,w.name writer,a.name approver FROM copy_blocks c LEFT JOIN admins w ON w.id=c.written_by LEFT JOIN admins a ON a.id=c.approved_by ORDER BY number DESC,version DESC LIMIT 300');
export const getCopy = (id) => one('SELECT * FROM copy_blocks WHERE id=?', Number(id) || 0);
/** Any change, even of one word, is a new version that waits for review. The approved version stays in use until then. Returns { copy } or { claims }. */
export function saveCopy(b, admin) {
  const text = tidy(b.text).slice(0, 20000), name = String(b.name || '').trim().slice(0, 120), old = b.number ? one('SELECT * FROM copy_blocks WHERE number=? ORDER BY version DESC LIMIT 1', Number(b.number)) : null;
  if (!text || !name || !Object.hasOwn(PRODUCTS, b.product) || !/^[a-z]{2}$/.test(b.language || '')) wrong('Fill in the name, product, language and text.');
  if (b.number && !old) wrong('That text does not exist.', 404);
  const claims = checkSelling(name, text); if (claims.length) return { claims };
  if (old && old.print === print(text) && old.product === b.product && old.language === b.language && old.name === name) return { copy: old };
  const number = old?.number ?? one('SELECT coalesce(max(number),0)+1 n FROM copy_blocks').n, version = (old?.version || 0) + 1;
  const id = run('INSERT INTO copy_blocks(number,version,name,product,language,text,print,written_by,written) VALUES(?,?,?,?,?,?,?,?,?)', number, version, name, b.product, b.language, text, print(text), admin.id, now()).lastInsertRowid;
  audit(admin, 'Saved sales wording', `Text ${number}, version ${version}`); return { copy: getCopy(id) };
}
export function reviewCopy(id, ok, admin) {
  const c = getCopy(id);
  if (!c || !['review', 'approved'].includes(c.state) || (ok && c.state !== 'review')) wrong('This text is not waiting for review.', 409);
  if (ok && needsOther(c.written_by, admin)) wrong('Someone else must approve words that you wrote.', 403);
  if (ok) { run("UPDATE copy_blocks SET state='replaced' WHERE number=? AND version<? AND state IN ('review','approved')", c.number, c.version); run("UPDATE copy_blocks SET state='approved',approved_by=?,approved=? WHERE id=?", admin.id, now(), c.id); } else run("UPDATE copy_blocks SET state='withdrawn' WHERE id=?", c.id);
  audit(admin, ok ? 'Approved sales wording' : 'Withdrew sales wording', `Text ${c.number}, version ${c.version}`);
}
/** The approved version with exactly these words for this product, or undefined. */
export const approvedCopy = (text, product) => one("SELECT * FROM copy_blocks WHERE print=? AND product=? AND state='approved'", print(text), product);
/** The same for words about no product, such as a reminder of a meeting. */
export const approvedAnywhere = (text) => one("SELECT * FROM copy_blocks WHERE print=? AND state='approved' ORDER BY id DESC LIMIT 1", print(text));
