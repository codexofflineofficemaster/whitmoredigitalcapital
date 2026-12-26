/**
 * The official sanctions lists, downloaded from the governments that publish them and searched on this server.
 * No customer name ever leaves the site. A close name is a possible match for a person to judge, never a decision.
 */
import { createHash } from 'node:crypto';
import { db, all, one, run, now } from './db.js';
import { fetchPage } from './rates.js';
import { report } from './health.js';

const next = () => new Promise((r) => setImmediate(r));
/** An address is compared in lower case only where the network ignores case. Elsewhere, case is part of the address. */
const walletKey = (a) => { const s = String(a).trim().replace(/^bitcoincash:/i, ''); return /^(0x|bc1|ltc1|addr1|[qp][a-z0-9]{41}$)/i.test(s) ? s.toLowerCase() : s; };

// ---- Reading the lists
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s) => s.replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1').replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => (e[0] !== '#' ? NAMED[e] ?? m : String.fromCodePoint(Math.min(0x10ffff, e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)))))).replace(/\s+/g, ' ').trim();
const tags = (xml, t) => [...xml.matchAll(new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${t}>`, 'g'))].map((m) => m[1]);
const text = (xml, t) => { const m = tags(xml, t)[0]; return m === undefined ? '' : decode(m); };
const attr = (tag, a) => decode(tag.match(new RegExp(`\\s${a}="([^"]*)"`))?.[1] || '');
const years = (s) => [...String(s).matchAll(/\b(1[89]\d\d|20\d\d)\b/g)].map((m) => Number(m[1]));
const uniq = (l) => [...new Set(l.filter(Boolean))];
const entry = (ref, kind, names, born, programme, wallets = []) => ({ ref: String(ref), kind, names: uniq(names), born: uniq(born), programme: String(programme).slice(0, 200), wallets: uniq(wallets) });
/** Goes through one repeated element at a time, so that a list of 30 MB is never copied whole. */
function* blocks(xml, t) {
  const open = new RegExp(`<${t}[\\s>]`, 'g'), end = `</${t}>`;
  for (let m; (m = open.exec(xml));) { const stop = xml.indexOf(end, m.index); if (stop < 0) return; yield xml.slice(m.index, stop + end.length); open.lastIndex = stop; }
}
function* ofac(xml) {
  for (const b of blocks(xml, 'sdnEntry')) {
    const aka = tags(b, 'aka'), head = b.replace(/<akaList>[\s\S]*?<\/akaList>/, ''), name = (x) => `${text(x, 'firstName')} ${text(x, 'lastName')}`.trim();
    yield entry(text(b, 'uid'), text(head, 'sdnType').toLowerCase() === 'individual' ? 'person' : 'other', [name(head), ...aka.map(name)], tags(b, 'dateOfBirth').flatMap(years), tags(b, 'program').map(decode).join(', '),
      tags(b, 'id').filter((x) => text(x, 'idType').startsWith('Digital Currency Address')).map((x) => text(x, 'idNumber')));
  }
}
function* un(xml) {
  const part = (b) => ['FIRST_NAME', 'SECOND_NAME', 'THIRD_NAME', 'FOURTH_NAME'].map((t) => text(b, t)).join(' ').trim();
  for (const [t, kind] of [['INDIVIDUAL', 'person'], ['ENTITY', 'other']]) for (const b of blocks(xml, t)) {
    yield entry(text(b, 'REFERENCE_NUMBER') || text(b, 'DATAID'), kind, [part(b), ...tags(b, `${t}_ALIAS`).map((x) => text(x, 'ALIAS_NAME'))], tags(b, 'INDIVIDUAL_DATE_OF_BIRTH').flatMap(years), text(b, 'UN_LIST_TYPE'));
  }
}
function* eu(xml) {
  for (const b of blocks(xml, 'sanctionEntity')) {
    const start = b.slice(0, b.indexOf('>') + 1), names = [...b.matchAll(/<nameAlias\s[^>]*>/g)].map(([x]) => attr(x, 'wholeName') || `${attr(x, 'firstName')} ${attr(x, 'middleName')} ${attr(x, 'lastName')}`.trim());
    yield entry(attr(start, 'euReferenceNumber') || attr(start, 'logicalId'), /<subjectType[^>]*code="person"/.test(b) ? 'person' : 'other', names,
      [...b.matchAll(/<birthdate\s[^>]*>/g)].flatMap(([x]) => years(`${attr(x, 'year')} ${attr(x, 'birthdate')}`)), attr(b.match(/<regulation\s[^>]*>/)?.[0] || '', 'programme'));
  }
}
function* rows(s) {
  let row = [], cell = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell.trim()); cell = ''; } else if (c === '\n') { row.push(cell.trim()); yield row; row = []; cell = ''; } else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell.trim()); yield row; }
}
/** One target takes several rows here: one for each name, birth date and address. */
function* uk(csv) {
  let at = null; const found = new Map();
  for (const r of rows(csv.replace(/^\uFEFF/, ''))) {
    if (!at) { if (r.includes('Unique ID') && r.includes('Name 6')) at = Object.fromEntries(r.map((x, i) => [x, i])); continue; }
    const get = (k) => r[at[k]] || '', id = get('Unique ID'); if (!id) continue;
    const e = found.get(id) || { kind: 'other', names: [], born: [], regime: '' };
    e.names.push(['Name 1', 'Name 2', 'Name 3', 'Name 4', 'Name 5', 'Name 6'].map(get).filter(Boolean).join(' ')); e.born.push(...years(get('D.O.B')));
    if (/individual/i.test(get('Designation Type'))) e.kind = 'person';
    e.regime ||= get('Regime Name'); found.set(id, e);
  }
  if (!at) throw new Error('The columns of the list have changed.');
  for (const [id, e] of found) yield entry(id, e.kind, e.names, e.born, e.regime);
}
/** least: fewer targets than this means the download was cut short or changed shape, so the last good copy stays. */
export const SOURCES = {
  ofac: { name: 'United States (OFAC)', url: 'https://sanctionslistservice.ofac.treas.gov/api/PublicationPreview/exports/SDN.XML', parse: ofac, least: 8000 },
  uk: { name: 'United Kingdom', url: 'https://sanctionslist.fcdo.gov.uk/docs/UK-Sanctions-List.csv', parse: uk, least: 2000 },
  eu: { name: 'European Union', url: 'https://webgate.ec.europa.eu/fsd/fsf/public/files/xmlFullSanctionsList_1_1/content?token=dG9rZW4tMjAxNw', parse: eu, least: 2000 },
  un: { name: 'United Nations', url: 'https://scsanctions.un.org/resources/xml/en/consolidated.xml', parse: un, least: 400 },
};
export const sources = () => Object.entries(SOURCES).map(([key, s]) => ({ key, name: s.name, ...(one('SELECT * FROM sanctions_sources WHERE key=?', key) || { fetched: null, entries: 0, error: null }) }));
const STALE = 7 * 864e5;
/** True when every list has been read in the last seven days. Nobody can be approved without this. */
export const listsReady = () => sources().every((s) => s.fetched && Date.now() - Date.parse(s.fetched) < STALE);

const download = (url) => fetchPage(url, 5, { max: 120e6, timeout: 180e3 });
/** Reads one list. Returns true when its content changed. */
async function refresh(key, read) {
  const s = SOURCES[key], old = one('SELECT * FROM sanctions_sources WHERE key=?', key);
  run('INSERT INTO sanctions_sources(key,tried) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET tried=excluded.tried', key, now());
  try {
    const body = await read(s.url), hash = createHash('sha256').update(body).digest('hex');
    if (old?.hash === hash) { run('UPDATE sanctions_sources SET fetched=?,error=NULL WHERE key=?', now(), key); return false; }
    const list = []; let n = 0;
    for (const e of s.parse(body)) { if (e.names.length) list.push(e); if (++n % 1000 === 0) await next(); }
    if (list.length < Math.max(s.least, (old?.entries || 0) * 0.6)) throw new Error(`Only ${list.length} names were found, so the earlier copy was kept.`);
    db.exec('BEGIN IMMEDIATE');
    try {
      run('DELETE FROM sanctions_entries WHERE source=?', key);
      for (const e of list) run('INSERT INTO sanctions_entries(source,ref,kind,names,born,programme,wallets) VALUES(?,?,?,?,?,?,?)', key, e.ref, e.kind, JSON.stringify(e.names), JSON.stringify(e.born), e.programme, JSON.stringify(e.wallets.map(walletKey)));
      run('UPDATE sanctions_sources SET fetched=?,entries=?,hash=?,error=NULL WHERE key=?', now(), list.length, hash, key);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    index = null;
    return true;
  } catch (e) { run('UPDATE sanctions_sources SET error=? WHERE key=?', String(e.message).slice(0, 300), key); return false; }
}
let busy = false;
/** Reads every list, one at a time. Returns true when any of them changed. */
export async function refreshLists(read = download) {
  if (busy) return false;
  busy = true; let changed = false;
  try { for (const key of Object.keys(SOURCES)) changed = await refresh(key, read) || changed; } finally { busy = false; }
  const bad = sources().filter((s) => s.error); report('sanctions', bad.length ? bad.map((s) => `${s.name}: ${s.error}`).join(' ') : null);
  return changed;
}

// ---- Comparing names
const LETTERS = { ß: 'ss', ø: 'o', ł: 'l', đ: 'd', ð: 'd', þ: 'th', æ: 'ae', œ: 'oe', ı: 'i' };
export const plainName = (s) => String(s).toLowerCase().replace(/[ßøłđðþæœı]/g, (c) => LETTERS[c]).normalize('NFKD').replace(/\p{M}/gu, '').replace(/['’`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const DROP = new Set('mr mrs ms miss dr prof sir ltd limited llc llp lp inc incorporated corp corporation co company plc gmbh ag sa sas srl spa bv nv oy ab as pte pty pvt private jsc ojsc pjsc ooo oao zao fze fzco the and of for'.split(' '));
const SMALL = new Set('al el bin bint ibn abu abd de da di la le van von der den'.split(' '));
const words = (s) => { const all = plainName(s).split(' ').filter(Boolean), kept = all.filter((w) => !DROP.has(w)); return [...new Set(kept.length ? kept : all)]; };
const weight = (w) => (SMALL.has(w) || w.length < 2 ? 0.25 : 1);
/** Jaro-Winkler likeness of two words, from 0 to 1. */
export function alike(a, b) {
  if (a === b) return 1;
  const reach = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1), usedA = [], usedB = []; let same = 0;
  for (let i = 0; i < a.length; i++) for (let j = Math.max(0, i - reach); j < Math.min(b.length, i + reach + 1); j++) if (!usedB[j] && a[i] === b[j]) { usedA[i] = usedB[j] = true; same++; break; }
  if (!same) return 0;
  let moved = 0, k = 0;
  for (let i = 0; i < a.length; i++) if (usedA[i]) { while (!usedB[k]) k++; if (a[i] !== b[k++]) moved++; }
  const j = (same / a.length + same / b.length + (same - moved / 2) / same) / 3; let head = 0;
  while (head < 4 && a[head] && a[head] === b[head]) head++;
  return j + head * 0.1 * (1 - j);
}
/** Every listed name by its words, kept in memory: list of [entry id, words], and each word's names. */
let index = null;
function load() {
  if (index) return index;
  const names = [], by = new Map(), joined = new Map(), wallets = new Map();
  for (const e of db.prepare('SELECT id,names,wallets FROM sanctions_entries').iterate()) {
    for (const n of JSON.parse(e.names)) { const w = words(n); if (!w.length) continue; const at = names.push([e.id, w, n]) - 1; for (const x of w) (by.get(x) || by.set(x, []).get(x)).push(at); for (const j of new Set([w.join(''), [...w].sort().join('')])) (joined.get(j) || joined.set(j, []).get(j)).push(at); }
    for (const a of JSON.parse(e.wallets)) (wallets.get(a) || wallets.set(a, []).get(a)).push(e.id);
  }
  return (index = { names, by, joined, wallets });
}
/** The words of a name run together in every order. Longer names only as given and in alphabetical order. */
const orders = (w) => (w.length > 4 ? [w.join(''), [...w].sort().join('')] : w.length < 2 ? w : w.flatMap((x, i) => orders(w.toSpliced(i, 1)).map((rest) => x + rest)));
const LIKE = 0.9, HIT = 0.88;
/**
 * Listed names close to this one. Word order does not matter and missing middle names do not hide a match.
 * A birth year that is clearly different removes a loose match, but never an exact one, because a birth date can be false.
 */
export function searchNames(name, { born = null, kind = null } = {}) {
  const { names, by, joined } = load(), query = words(name), found = new Map();
  if (!query.length) return [];
  const keep = (at, score) => { const [id, , listed] = names[at], old = found.get(id); if (!old || old.score < score) found.set(id, { score, listed }); };
  const close = new Map(); // name number -> best likeness for each word asked
  for (const [i, q] of query.entries()) for (const [w, list] of by) {
    if (Math.abs(w.length - q.length) > 3) continue;
    // Short words must be the same: "Ali" and "Adi" are different names.
    const s = w === q ? 1 : Math.min(w.length, q.length) < 4 ? 0 : alike(q, w);
    if (s >= LIKE) for (const at of list) { const c = close.get(at) || close.set(at, new Map()).get(at); if (!(c.get(i)?.[0] >= s)) c.set(i, [s, w]); }
  }
  for (const [at, got] of close) {
    const listed = names[at][1], used = new Set(); let sum = 0, full = 0;
    for (const [i, [s, w]] of [...got].sort((a, b) => b[1][0] - a[1][0])) { if (used.has(w)) continue; used.add(w); sum += s * weight(query[i]); if (weight(query[i]) === 1) full++; }
    const total = (l) => l.reduce((n, w) => n + weight(w), 0), small = Math.min(total(query), total(listed));
    if (full < 2 && !(full === 1 && query.length === 1 && listed.length === 1)) continue;
    keep(at, sum / small - Math.min(0.06, 0.02 * Math.abs(query.length - listed.length)));
  }
  // "Abdul Rahman" and "Abdulrahman" are the same letters in different words, in any order.
  for (const j of orders(query)) if (j.length > 6) for (const at of joined.get(j) || []) keep(at, 1);
  return [...found].filter(([, x]) => x.score >= HIT).map(([id, x]) => {
    const e = one('SELECT * FROM sanctions_entries WHERE id=?', id), listedYears = JSON.parse(e.born);
    const other = born && listedYears.length > 0 && !listedYears.some((y) => Math.abs(y - born) <= 1);
    return { source: e.source, ref: e.ref, kind: e.kind, listed: x.listed, programme: e.programme, score: Math.min(100, Math.round(x.score * 100)), other, years: listedYears };
  }).filter((x) => (!kind || kind === x.kind || x.score >= 97) && (!x.other || x.score >= 97)).sort((a, b) => b.score - a.score).slice(0, 25);
}
/** The listed owners of a crypto address. Only addresses named on a list are found, not the wider history of a wallet. */
export const searchWallet = (address) => (load().wallets.get(walletKey(address)) || []).map((id) => { const e = one('SELECT * FROM sanctions_entries WHERE id=?', id); return { source: e.source, ref: e.ref, listed: JSON.parse(e.names)[0] }; });
/** For tests: puts a list in place without a download. */
export function loadList(key, entries, at = now()) {
  run('DELETE FROM sanctions_entries WHERE source=?', key);
  for (const e of entries) run('INSERT INTO sanctions_entries(source,ref,kind,names,born,programme,wallets) VALUES(?,?,?,?,?,?,?)', key, e.ref, e.kind || 'person', JSON.stringify(e.names), JSON.stringify(e.born || []), e.programme || '', JSON.stringify((e.wallets || []).map(walletKey)));
  run('INSERT INTO sanctions_sources(key,fetched,entries) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET fetched=excluded.fetched,entries=excluded.entries,error=NULL', key, at, entries.length);
  index = null;
}
