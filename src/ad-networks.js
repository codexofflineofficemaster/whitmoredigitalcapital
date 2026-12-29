import { needsOther } from './review-policy.js';
/**
 * Connections to advert and social networks. Every network here is a practice one: it shows nothing to anyone and costs nothing.
 * A real one uses the same interface: connect(key, adapter). Everything is found by our own key, so asking twice never makes two.
 *   put(key, { name, country, language, cap, starts, ends, adverts: [{ text, link }] })  makes or changes a campaign, and runs it. cap is the most for one day, in US cents.
 *   pause(key)   report(key, days) -> [{ day, spent, shown, clicks }]
 *   publish(key, { text, link, countries }) -> its number there   remove(key)
 *   verify(raw, signature) -> { id, name, text, link } or null when the signature is wrong
 * An error with `refused` means that the network surely did nothing.
 */
import crypto from 'node:crypto';
import { all, one, run, now, audit } from './db.js';
import { COUNTRIES, day, isLink, excluded } from './markets.js';
import { PRODUCTS, productName } from './approvals.js';
import { plainName } from './countries.js';
import { sign } from './security.js';

const wrong = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const MONEY = ['investments', 'loans', 'company', 'partners'];
/** What the plan and the public rules said when this was written, read on 27 December 2026. It explains, and never opens anything. */
export const NETWORKS = {
  google: { name: 'Google', posts: false, never: ['loans'], ask: MONEY, page: 'https://support.google.com/adspolicy/answer/14009787', note: 'Google lists adverts for crypto loans as not allowed. Its certificates are for exchanges, wallets and coin trusts, so ask Google in writing about investment plans before spending. General education may be possible, but without investment advice, tips or calculators on the page.' },
  meta: { name: 'Facebook and Instagram', posts: true, never: [], ask: MONEY, page: 'https://transparency.meta.com/policies/ad-standards/restricted-goods-services/cryptocurrency-products-and-services', note: 'Meta asks for written permission and a licence that it recognises. Its page now names lending and borrowing of crypto as well. Education and news need no permission while they offer no crypto product.' },
  linkedin: { name: 'LinkedIn', posts: true, never: [], ask: MONEY, note: 'Nobody has checked these rules yet.' },
  x: { name: 'X', posts: true, never: [], ask: MONEY, note: 'Nobody has checked these rules yet.' },
};
export const networkName = (k) => NETWORKS[k]?.name || k;

// ---- The rules of each network, recorded by one person and confirmed by another
const read = (r) => r && { ...r, countries: JSON.parse(r.countries) };
export const networkRules = () => all('SELECT * FROM network_rules ORDER BY id DESC LIMIT 200').map(read);
const getRule = (id) => read(one('SELECT * FROM network_rules WHERE id=?', Number(id) || 0));
export function saveNetworkRule(b, admin) {
  const t = (k, n = 1000) => String(b[k] ?? '').trim().slice(0, n), countries = [...new Set([b.countries || []].flat())].filter((c) => COUNTRIES.includes(c)), purpose = b.purpose === 'post' ? 'post' : 'advert', n = Object.hasOwn(NETWORKS, b.network) && NETWORKS[b.network], to = t('valid_to', 10);
  if (!n || !Object.hasOwn(PRODUCTS, b.product)) wrong('Choose a network and a product.');
  if (purpose === 'post' && !n.posts) wrong(`${n.name} is used for adverts only.`);
  if (!countries.length) wrong('Choose at least one country.');
  const banned = countries.filter(excluded); if (banned.length) wrong(`These countries are banned: ${banned.map(plainName).join(', ')}.`);
  if (t('said').length < 10) wrong('Write what the network says.');
  if (!isLink(t('source', 500))) wrong('Add the https:// link to the rule.');
  if (!/^\d{4}-\d\d-\d\d$/.test(to) || Number.isNaN(Date.parse(to)) || to < day() || Date.parse(to) > Date.now() + 366 * 864e5) wrong('Give the day on which someone must read the rule again, at most a year from now.');
  if (purpose === 'advert' && n.ask.includes(b.product) && t('permission').length < 5) wrong(`${n.name} has to permit adverts for this product in writing. Say where that answer is kept.`);
  if (purpose === 'advert' && n.never.includes(b.product) && b.changed !== '1') wrong(`${n.name} listed this as not allowed. Tick the box only if its public rule has changed.`);
  const id = Number(run('INSERT INTO network_rules(network,purpose,product,countries,said,source,permission,targets,valid_to,recorded_by,recorded) VALUES(?,?,?,?,?,?,?,?,?,?,?)', b.network, purpose, b.product, JSON.stringify(countries), t('said'), t('source', 500), t('permission'), b.targets === '1' ? 1 : 0, to, admin.id, now()).lastInsertRowid);
  audit(admin, 'Recorded a network rule', `${n.name}, ${purpose}, ${productName(b.product)}`); return getRule(id);
}
export function confirmNetworkRule(id, admin) {
  const r = getRule(id);
  if (r?.state !== 'recorded') wrong('This rule is not waiting.', 409);
  if (needsOther(r.recorded_by, admin)) wrong('Someone else must confirm this.', 403);
  run("UPDATE network_rules SET state='confirmed',confirmed_by=?,confirmed=? WHERE id=?", admin.id, now(), r.id); audit(admin, 'Confirmed a network rule', `${networkName(r.network)}, rule ${r.id}`);
}
export function endNetworkRule(id, admin) { if (run("UPDATE network_rules SET state='ended',ended_by=?,ended=? WHERE id=? AND state<>'ended'", admin.id, now(), Number(id) || 0).changes) audit(admin, 'Ended a network rule', `Rule ${id}`); }
/** Why this network may not be used for this, or ''. targets: the message is shown only in the chosen countries. */
export function networkBlocks(network, purpose, product, countries, at = now()) {
  const rules = all("SELECT * FROM network_rules WHERE state='confirmed' AND network=? AND purpose=? AND product=? AND valid_to>=?", network, purpose, product, day(at)).map(read), name = networkName(network), what = productName(product).toLowerCase();
  const missing = countries.filter((c) => !rules.some((r) => r.countries.includes(c)));
  if (missing.length) return `${purpose === 'advert' && NETWORKS[network].never.includes(product) ? `${name} listed adverts for ${what} as not allowed, and nobody has confirmed that this changed` : `Nobody has recorded and confirmed what ${name} allows for ${what}`} in ${missing.map(plainName).join(', ')}.`;
  // A post that everyone can see would also reach countries where the product is closed.
  if (purpose === 'post' && product !== 'education' && !countries.every((c) => rules.some((r) => r.targets && r.countries.includes(c)))) return `${name} shows this post in every country. Only general education may be posted that way.`;
  return '';
}

// ---- The connections. Each has its own stop, budget and time limit, so one that fails never holds up another.
const adapters = {};
export const connect = (network, adapter) => { adapters[network] = adapter; };
export const isReal = (network) => adapters[network]?.practice !== true;
export const anyReal = (posts) => Object.keys(NETWORKS).some((k) => isReal(k) && (!posts || NETWORKS[k].posts));
export const connection = (network) => { run('INSERT OR IGNORE INTO network_links(network) VALUES(?)', network); return one('SELECT * FROM network_links WHERE network=?', network); };
export const held = (network, at = now()) => (connection(network).held_until || '') > at;
export function setConnection(network, { live, budget }, admin) {
  if (!Object.hasOwn(NETWORKS, network)) wrong('Choose a network.');
  connection(network); run('UPDATE network_links SET live=?,budget=?,fails=0,held_until=NULL WHERE network=?', live ? 1 : 0, budget, network);
  audit(admin, 'Changed a network connection', `${networkName(network)}: ${live ? 'on' : 'stopped'}, at most $${(budget / 100).toFixed(2)} a month`);
}
/** Calls a network. After a failure its queue waits, longer each time, up to an hour. always: pausing and reading the spending are tried even then. */
export async function call(network, what, args, { always = false } = {}) {
  const c = connection(network); let timer;
  if (!always && !c.live) throw Object.assign(new Error(`${networkName(network)} is stopped.`), { refused: true, waits: true });
  if (!always && held(network)) throw Object.assign(new Error(`${networkName(network)} did not answer. It is tried again later.`), { refused: true, waits: true });
  try {
    const r = await Promise.race([adapters[network][what](...args), new Promise((_, no) => { timer = setTimeout(() => no(new Error('No answer in time.')), c.timeout); })]);
    if (c.fails) run('UPDATE network_links SET fails=0,held_until=NULL,error=NULL WHERE network=?', network);
    return r;
  } catch (e) {
    if (e.refused) run('UPDATE network_links SET error=? WHERE network=?', String(e.message).slice(0, 300), network);
    else run('UPDATE network_links SET fails=fails+1,error=?,held_until=? WHERE network=?', String(e.message).slice(0, 300), new Date(Date.now() + Math.min(60, 2 ** c.fails) * 60e3).toISOString(), network);
    throw e;
  } finally { clearTimeout(timer); }
}

// ---- The practice networks
const signed = (network, raw) => sign(`practice:${network}:${raw}`);
/** A practice network keeps what it was told in the database. charge() stands for people who see and click an advert. */
export function practice(network) {
  const save = (key, live, data) => run('INSERT INTO practice_things VALUES(?,?,?,?) ON CONFLICT(key) DO UPDATE SET live=excluded.live,data=excluded.data', key, network, live, JSON.stringify(data));
  return {
    practice: true,
    async put(key, spec) { save(key, 1, spec); },
    async pause(key) { run('UPDATE practice_things SET live=0 WHERE key=?', key); },
    async report(key, days) { return days.map((d) => one('SELECT day,spent,shown,clicks FROM practice_spend WHERE key=? AND day=?', key, d) || { day: d, spent: 0, shown: 0, clicks: 0 }); },
    async publish(key, post) { save(key, 1, post); return `practice-${key}`; },
    async remove(key) { run('UPDATE practice_things SET live=0 WHERE key=?', key); },
    verify(raw, signature) { const a = Buffer.from(signed(network, raw)), b = Buffer.from(String(signature)); return a.length === b.length && crypto.timingSafeEqual(a, b) ? JSON.parse(raw) : null; },
  };
}
export const practiceSign = signed;
export const practiceThing = (key) => { const x = one('SELECT * FROM practice_things WHERE key=?', key); return x && { live: !!x.live, ...JSON.parse(x.data) }; };
export const charge = (key, spent, at = now()) => run('INSERT INTO practice_spend VALUES(?,?,?,?,?) ON CONFLICT(key,day) DO UPDATE SET spent=spent+excluded.spent,shown=shown+excluded.shown,clicks=clicks+excluded.clicks', key, day(at), spent, spent * 2, Math.round(spent / 50));
for (const k of Object.keys(NETWORKS)) connect(k, practice(k));
