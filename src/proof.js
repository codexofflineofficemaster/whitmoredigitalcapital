/**
 * What the company publishes so that people can check it: permissions, custodian, auditor, audited accounts, reserves, results and leaders.
 * Everything is entered by the team. Nothing is shown until it is published, and nothing here is filled in by the software.
 * Published figures cannot be edited or deleted. A correction is added beside the first figure, with the reason.
 */
import { all, one, run, now, setting, setSetting, audit, plans } from './db.js';
import { checkClaims } from './claims.js';
import { links } from './links.js';
import { currentLicence, licenceRuns } from './markets.js';
import { plainName } from './countries.js';

export const fail = (message) => { throw Object.assign(new Error(message), { status: 400 }); };
const OPINIONS = ['Clean (unqualified)', 'Qualified', 'Adverse', 'No opinion given'];
// Each field: key, question, kind, options. A field is needed before publishing unless `optional` is set.
export const PROOF = {
  company: { page: '/compliance', name: 'Company details', one: 'the company details', single: true, title: (d) => d.registered_name, fields: [
    ['registered_name', 'Registered legal name', 'text'], ['number', 'Registration number', 'text'], ['country', 'Country of registration', 'text'], ['registered', 'Date of registration', 'date', { optional: true }],
    ['register_url', 'Link to the entry in the public company register', 'url'], ['address', 'Registered address', 'text', { hint: 'Shown on the website.' }],
    ['officer', 'Compliance officer', 'text', { optional: true, hint: 'Full name' }], ['about', 'How the company follows the rules', 'long', { optional: true }]] },
  licence: { page: '/compliance', name: 'Licences and registrations', one: 'a licence or registration', title: (d) => (d.regulator ? `${d.regulator}, ${d.number}` : ''), fields: [
    ['licence', 'Licence', 'licence', { hint: 'From the licence records, so the regulator, the number and the link to the register are always the same everywhere.' }], ['type', 'Kind of licence or registration', 'text'],
    ['scope', 'What it allows, and what it does not', 'long'], ['checked', 'Date you last checked that entry', 'date', { past: true }]] },
  partner: { page: '/compliance', name: 'Custodian, auditor and other firms', one: 'a firm', title: (d) => `${d.role}: ${d.firm}`, fields: [
    ['role', 'Role', 'choice', { of: ['Custodian', 'Auditor', 'Reserves reviewer', 'Insurer', 'Legal adviser', 'Other'] }], ['firm', 'Legal name of the firm', 'text'], ['url', 'Website', 'url'],
    ['since', 'Working with us since', 'date', { optional: true, past: true }], ['does', 'What it does for customers, and what it does not cover', 'long']] },
  accounts: { page: '/proof', name: 'Audited accounts', one: 'audited accounts', locked: true, file: 'report', title: (d) => `Year to ${d.period_end}`, fields: [
    ['period_end', 'Last day of the financial year', 'date', { past: true }], ['auditor', 'Auditor', 'text'], ['signed', 'Date the auditor signed', 'date', { past: true }], ['opinion', 'The auditor\'s opinion', 'choice', { of: OPINIONS }],
    ['summary', 'Summary, with anything the auditor drew attention to', 'long'], ['url', 'Link to the report', 'url', { optional: true, hint: 'Needed only if you do not upload the report.' }]] },
  reserves: { page: '/proof', name: 'Proof of reserves', one: 'a proof of reserves', locked: true, file: 'report', title: (d) => `Reserves on ${d.date}`, fields: [
    ['date', 'Date the assets were counted', 'date', { past: true }], ['firm', 'Outside firm that checked it', 'text'], ['lines', 'Assets, one on each line', 'lines', { hint: 'Coin, then what is held, then what is owed to customers. BTC | 12.5 | 12.1' }],
    ['method', 'How it was checked, and what was not checked', 'long'], ['url', 'Link to the firm\'s report', 'url', { optional: true, hint: 'Needed only if you do not upload the report.' }]] },
  result: { page: '/results', name: 'Monthly results', one: 'a monthly result', locked: true, title: (d) => `${planName(d.plan)}, ${d.month}`, fields: [
    ['plan', 'Plan', 'plan'], ['month', 'Month', 'month', { hint: 'For example 2027-01' }], ['start', 'Value of the plan at the start of the month, $', 'money'],
    ['change', 'Earned or lost in the month before costs, $', 'money', { signed: true, hint: 'Put a minus sign in front of a loss.' }], ['costs', 'Fees and costs, $', 'money'], ['note', 'What happened this month', 'long', { optional: true }]] },
  leader: { page: '/leadership', name: 'Leaders', one: 'a leader', file: 'photo', title: (d) => d.name, fields: [
    ['name', 'Full name', 'text'], ['role', 'Role', 'text'], ['bio', 'Short biography', 'long', { hint: 'Only facts that someone could check.' }], ['url', 'LinkedIn or other public profile', 'url', { optional: true }], ['pos', 'Position in the list', 'money', { optional: true }]] },
};
export const PAGE = {
  '/compliance': { title: 'Company and permissions', desc: 'The registered company, its licences with links to the public registers, and the custodian and auditor it works with.', menu: 'With links to check' },
  '/proof': { title: 'Accounts and reserves', desc: 'Audited accounts, and what is held compared with what is owed to customers, checked by a named outside firm.', menu: 'Checked by outside firms' },
  '/results': { title: 'Monthly results', desc: 'The result of every plan after fees, month by month, including losses and corrections.', menu: 'Good and bad months' },
  '/leadership': { title: 'Leadership', desc: 'The people who run Whitmore Digital Capital, with their names, photos and backgrounds.', menu: 'Who runs the company' },
};
export const planName = (slug) => one('SELECT name FROM plans WHERE slug=?', slug)?.name || slug;

// ---- Reading
/** A published licence keeps only the number of its record. The regulator, the number, the country and the link come from the newest version of it. */
function filled(data) {
  const l = data.licence && currentLicence(data.licence); if (!l) return data;
  return { ...data, regulator: l.regulator, number: l.number, country: l.region ? `${plainName(l.country)}, ${l.region}` : plainName(l.country), register_url: l.evidence, inForce: licenceRuns(l) };
}
const open = (r) => r && { ...r, data: filled(JSON.parse(r.data)) };
/** What visitors see: published, and for a licence only while the record is in force. */
export const shown = (kind) => items(kind).filter((x) => x.data.inForce !== false);
const FILE = ',(SELECT mime FROM proof_files f WHERE f.item_id=p.id) mime,(SELECT bytes FROM proof_files f WHERE f.item_id=p.id) bytes';
export const item = (id) => open(one(`SELECT p.*${FILE} FROM proof_items p WHERE id=?`, Number(id) || 0));
export const items = (kind, drafts = false) => all(`SELECT p.*${FILE} FROM proof_items p WHERE kind=? ${drafts ? '' : "AND status='published'"} ORDER BY id`, kind).map(open);
export const proofOn = () => setting('proof_on') === '1';
/** A page exists for visitors when the button is on and at least one thing on it has been published. */
export const pageLive = (path) => proofOn() && Object.entries(PROOF).some(([kind, p]) => p.page === path && shown(kind).length > 0);
export const file = (id) => one('SELECT * FROM proof_files WHERE item_id=?', Number(id) || 0);
/** The newest version of each figure, with the ones it replaced, oldest first. */
export function chains(kind, drafts = false) {
  const list = items(kind, drafts), by = new Map(list.map((x) => [x.id, x])), replaced = new Set(list.map((x) => x.corrects));
  return list.filter((x) => !replaced.has(x.id)).map((x) => { const before = []; for (let p = by.get(x.corrects); p; p = by.get(p.corrects)) before.unshift(p); return { ...x, before }; });
}

// ---- Exact sums, in whole cents
const cents = (s) => { const [, minus, whole, part = ''] = String(s).match(/^(-?)(\d+)(?:\.(\d{1,2}))?$/); const n = BigInt(whole + part.padEnd(2, '0')); return minus ? -n : n; };
/** A share as a percentage with six places, rounded half away from zero. */
function percent(top, bottom) {
  const n = top * 100n * 1000000n, half = bottom / 2n, q = (n < 0n ? n - half : n + half) / bottom, abs = (q < 0n ? -q : q).toString().padStart(7, '0');
  return `${q < 0n ? '-' : ''}${abs.slice(0, -6)}.${abs.slice(-6)}`;
}
export const figures = (d) => { const s = cents(d.start), c = cents(d.change), k = cents(d.costs); return { gross: percent(c, s), fees: percent(k, s), net: percent(c - k, s) }; };
/** The current result of each month of a plan, oldest first. A month with no published result is left out, not counted as zero. */
export const planResults = (plan) => chains('result').filter((x) => x.data.plan === plan).map((x) => ({ id: x.id, plan, month: x.data.month, start: x.data.start, change: x.data.change, costs: x.data.costs, ...figures(x.data) })).sort((a, b) => a.month.localeCompare(b.month));
// Investments follow the published results. Hiding the pages does not change that, because customers' money depends on it.
links.results = planResults; links.resultsOn = true;
export const reserveLines = (text) => String(text).split('\n').filter((l) => l.trim()).map((l) => { const [coin, held, owed] = l.split('|').map((x) => x.trim()); return { coin, held, owed }; });
/** Held as a share of owed, cut (never rounded up) to two places, so that 99.999% never reads as 100%. */
export function cover({ held, owed }) {
  const [a, b] = [held, owed].map((s) => { const [w, p = ''] = s.split('.'); return BigInt(w + p.padEnd(18, '0')); });
  if (!b) return null;
  const q = (a * 10000n) / b; return { text: `${q / 100n}.${(q % 100n).toString().padStart(2, '0')}%`, short: a < b };
}

// ---- Writing
const day = (s) => /^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
/** Cleans a sent form. Drafts may have gaps, but what is filled in has to make sense. */
function clean(kind, body) {
  const data = {}, today = now().slice(0, 10);
  for (const [k, label, type, o = {}] of PROOF[kind].fields) {
    let v = String(body[k] ?? '').replace(/\r/g, '').trim().slice(0, type === 'long' || type === 'lines' ? 5000 : 300);
    if (type === 'money') v = v.replace(/[$,\s]/g, '').replace(/^−/, '-');
    data[k] = v; if (!v) continue;
    const bad = type === 'date' ? !day(v) : type === 'month' ? !/^20\d\d-(0[1-9]|1[0-2])$/.test(v) : type === 'money' ? !(o.signed ? /^-?\d{1,13}(\.\d{1,2})?$/ : /^\d{1,13}(\.\d{1,2})?$/).test(v) : type === 'choice' ? !o.of.includes(v)
      : type === 'licence' ? !currentLicence(v) : type === 'plan' ? !plans('invest', true).some((p) => p.slug === v) : type === 'url' ? !/^https:\/\/[^\s"<>]+\.[^\s"<>]+$/.test(v) : type === 'lines' ? reserveLines(v).some((l) => !/^[A-Za-z0-9 ()]{2,30}$/.test(l.coin || '') || ![l.held, l.owed].every((n) => /^\d{1,15}(\.\d{1,18})?$/.test(n || ''))) : false;
    if (bad) fail(`Please check "${label}".${type === 'url' ? ' It must start with https://' : ''}`);
    if (o.past && v > today) fail(`"${label}" is in the future.`);
  }
  if (data.month && data.month >= today.slice(0, 7)) fail('A result can be entered only after the month has ended.');
  if (kind === 'result' && data.start && !(cents(data.start) > 0n)) fail('The value at the start must be above zero.');
  return data;
}
export function save(admin, kind, id, body) {
  if (!Object.hasOwn(PROOF, kind)) fail('Unknown kind.');
  const p = PROOF[kind], old = id ? item(id) : p.single ? items(kind, true)[0] : null;
  if (id && old?.kind !== kind) fail('That was not found.');
  if (old && p.locked && old.status === 'published') fail('Published figures cannot be changed. Add a correction instead.');
  const data = clean(kind, body), title = () => p.title(filled(data)) || 'New';
  if (old?.corrects && kind === 'result') { const first = item(old.corrects).data; if (data.plan !== first.plan || data.month !== first.month) fail('A correction has to be for the same plan and month.'); }
  if (old?.status === 'published') check(kind, data, old);
  if (old) run('UPDATE proof_items SET data=?,reason=?,updated=? WHERE id=?', JSON.stringify(data), old.corrects ? String(body.reason || '').trim().slice(0, 500) : null, now(), old.id);
  const to = old ? old.id : Number(run('INSERT INTO proof_items(kind,data,created,updated) VALUES(?,?,?,?)', kind, JSON.stringify(data), now(), now()).lastInsertRowid);
  audit(admin, `Saved ${p.one}`, old?.status === 'published' ? `${title()}. Before: ${JSON.stringify(old.data)}` : title());
  return to;
}
/** What has to be true before something is shown to the public. */
function check(kind, data, it) {
  const p = PROOF[kind], gap = p.fields.find(([k, , , o = {}]) => !o.optional && !data[k]);
  if (gap) fail(`Fill in "${gap[1]}" first.`);
  if (kind === 'licence' && !filled(data).inForce) fail('This licence has ended or has not started. Change it under Licences first.');
  if (p.file === 'report' && !it.mime && !data.url) fail('Upload the report or add a link to it first.');
  if (p.file === 'photo' && !it.mime) fail('Upload a photo first.');
  const claims = checkClaims(...p.fields.filter(([, , t]) => t === 'long').map(([k]) => data[k]), it.reason || '');
  if (claims.length) fail(claims.join(' '));
}
export function publish(admin, id, checked) {
  const x = item(id);
  if (!x || x.status === 'published') fail('That was not found, or is already published.');
  check(x.kind, x.data, x);
  if (!checked) fail('Tick the box to confirm that you checked it.');
  if (x.corrects && (x.reason || '').length < 5) fail('Say why the figure is corrected. It is shown beside it.');
  if (x.kind === 'result' && !x.corrects && items('result').some((r) => r.data.plan === x.data.plan && r.data.month === x.data.month)) fail('That month is already published for this plan. Open it and add a correction.');
  if (x.corrects && one("SELECT 1 FROM proof_items WHERE corrects=? AND status='published'", x.corrects)) fail('That figure already has a correction. Correct the newest one.');
  run("UPDATE proof_items SET status='published',published=?,updated=? WHERE id=?", now(), now(), x.id);
  audit(admin, `Published ${PROOF[x.kind].one}`, PROOF[x.kind].title(x.data));
}
export function unpublish(admin, id) {
  const x = item(id);
  if (!x || x.status !== 'published' || PROOF[x.kind].locked) fail('Published figures stay published. Add a correction instead.');
  run("UPDATE proof_items SET status='draft',updated=? WHERE id=?", now(), x.id); audit(admin, `Took down ${PROOF[x.kind].one}`, PROOF[x.kind].title(x.data));
}
export function remove(admin, id) {
  const x = item(id);
  if (!x || x.status !== 'draft') fail('Only a draft can be deleted.');
  run('DELETE FROM proof_items WHERE id=?', x.id); audit(admin, `Deleted a draft of ${PROOF[x.kind].one}`, PROOF[x.kind].title(x.data));
}
/** Starts a correction as a draft copy. The first figure stays on the website. */
export function correct(admin, id) {
  const x = item(id);
  if (!x || x.status !== 'published' || !PROOF[x.kind].locked) fail('Only a published figure can be corrected.');
  const old = one('SELECT id,status FROM proof_items WHERE corrects=?', x.id);
  if (old) { if (old.status === 'draft') return old.id; fail('That figure already has a correction. Correct the newest one.'); }
  const to = Number(run('INSERT INTO proof_items(kind,data,corrects,created,updated) VALUES(?,?,?,?,?)', x.kind, JSON.stringify(x.data), x.id, now(), now()).lastInsertRowid);
  audit(admin, 'Started a correction', PROOF[x.kind].title(x.data));
  return to;
}
/** Phones write the place and time into a photo. That part is taken out before the photo goes on the website. */
export function stripPhoto(buf) {
  const out = [buf.subarray(0, 2)]; let i = 2;
  while (i + 4 <= buf.length && buf[i] === 0xff) {
    const mark = buf[i + 1], size = buf.readUInt16BE(i + 2);
    if (mark === 0xda || size < 2) break;
    // APP2 holds the colours. The other application parts and comments can hold personal details.
    if (!((mark >= 0xe1 && mark <= 0xef && mark !== 0xe2) || mark === 0xfe)) out.push(buf.subarray(i, i + 2 + size));
    i += 2 + size;
  }
  return Buffer.concat([...out, buf.subarray(i)]);
}
/** Which way up the photo is, as phones record it. 1 is upright. */
export function turned(buf) {
  for (let i = 2; i + 4 <= buf.length && buf[i] === 0xff && buf[i + 1] !== 0xda;) {
    const size = buf.readUInt16BE(i + 2);
    if (size < 2) return 1;
    if (buf[i + 1] === 0xe1 && buf.subarray(i + 4, i + 8).toString('latin1') === 'Exif' && i + 2 + size <= buf.length) {
      const t = buf.subarray(i + 10, i + 2 + size), le = t.subarray(0, 2).toString('latin1') === 'II', u16 = (o) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o));
      try { const at = le ? t.readUInt32LE(4) : t.readUInt32BE(4); for (let n = 0; n < u16(at); n++) if (u16(at + 2 + n * 12) === 0x112) return u16(at + 2 + n * 12 + 8); } catch { return 1; }
    }
    i += 2 + size;
  }
  return 1;
}
export function attach(admin, id, buf) {
  const x = item(id), want = x && PROOF[x.kind].file;
  if (!want) fail('That does not take a file.');
  if (x.status === 'published' && PROOF[x.kind].locked) fail('Published figures cannot be changed. Add a correction instead.');
  if (!Buffer.isBuffer(buf) || buf.length < 32 || buf.length > 15 * 1024 * 1024) fail('Choose a file up to 15 MB.');
  const jpg = buf[0] === 255 && buf[1] === 216 && buf[2] === 255, png = buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), pdf = buf.subarray(0, 5).toString('latin1') === '%PDF-';
  if (want === 'photo' ? !(jpg || png) : !pdf) fail(want === 'photo' ? 'Choose a JPEG or PNG photo.' : 'Choose a PDF file.');
  if (jpg && turned(buf) !== 1) fail('This photo is stored on its side. Open it on your phone or computer, save it upright, and upload that copy.');
  const body = jpg ? stripPhoto(buf) : buf;
  run('INSERT INTO proof_files(item_id,mime,bytes,body,created) VALUES(?,?,?,?,?) ON CONFLICT(item_id) DO UPDATE SET mime=excluded.mime,bytes=excluded.bytes,body=excluded.body,created=excluded.created', x.id, jpg ? 'image/jpeg' : png ? 'image/png' : 'application/pdf', body.length, body, now());
  audit(admin, `Uploaded a file for ${PROOF[x.kind].one}`, PROOF[x.kind].title(x.data));
}
export function setProof(admin, on) {
  setSetting('proof_on', on ? '1' : '0');
  audit(admin, on ? 'Showed the compliance and proof pages' : 'Hid the compliance and proof pages');
}
