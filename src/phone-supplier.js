/**
 * The phone company. Two suppliers share one interface: the simulated one, which reaches nobody, and Twilio.
 * text({ to, body, id }), call({ to, staff, id }) and record(ref, on) return the supplier's own number. An error with `refused` surely did nothing, and one with `later` may be tried again.
 * Money: every call and text is counted. At 80% of the monthly budget the team is told, and at 100% nothing more goes out.
 */
import crypto from 'node:crypto';
import { one, run, now, setting, setSetting } from './db.js';
import { SITE_URL, PROD } from './env.js';
import { report } from './health.js';
import { sendTemplate, link } from './mail.js';

const refuse = (message, o = { refused: true }) => Object.assign(new Error(message), o);
/** For tests and trying things out. sim.fail, when set, is thrown once by the next request. */
export const sim = { sent: [], fail: null, n: 0 };
const pretend = (kind, o) => { if (PROD) throw refuse('No phone supplier is connected.'); if (sim.fail) { const e = sim.fail; sim.fail = null; throw e; } sim.sent.push({ kind, ...o }); return `SIM${kind}${++sim.n}`; };

const API = 'https://api.twilio.com/2010-04-01/Accounts';
async function twilio(path, params, method = 'POST') {
  let r;
  try { r = await fetch(`${API}/${setting('phone_account')}/${path}`, { method, signal: AbortSignal.timeout(15e3), headers: { authorization: `Basic ${Buffer.from(`${setting('phone_account')}:${setting('phone_token')}`).toString('base64')}` }, body: params && new URLSearchParams(params) }); } catch (e) { throw new Error(`The phone supplier did not answer. ${e.name === 'TimeoutError' ? 'It took too long.' : ''}`.trim()); }
  if (r.status === 404 && method === 'DELETE') return {};
  const d = await r.json().catch(() => ({})); if (r.ok) return d;
  // 21610: this number wrote STOP to the supplier.
  throw refuse(d.code === 21610 ? 'This number asked the supplier for no more messages.' : `The phone supplier refused this: ${String(d.message || r.status).slice(0, 200)}`, r.status === 429 ? { later: 60e3 } : r.status < 500 ? { refused: true, stopped: d.code === 21610, account: [401, 403].includes(r.status) } : {});
}
const hook = (p) => `${SITE_URL}/hooks/phone/${p}`;
const SUPPLIERS = {
  simulated: { name: 'Simulation, reaches nobody', ready: () => 'Calls and texts still use the simulation. Connect a phone supplier under Phone settings.', text: async (o) => pretend('text', o), call: async (o) => pretend('call', o), record: async (ref, on) => pretend(on ? 'record' : 'stop', { ref }), forget: async (ref) => pretend('forget', { ref }) },
  twilio: {
    name: 'Twilio', ready: () => (setting('phone_account') && setting('phone_token') && setting('phone_number') ? '' : 'The account, the token or the number of the phone supplier is missing under Phone settings.'),
    text: async ({ to, body, id }) => (await twilio('Messages.json', { To: to, From: setting('phone_number'), Body: body, StatusCallback: hook(`status?item=${id || ''}`) })).sid,
    // Our own salesperson is phoned first and presses a key. Only then is the customer phoned.
    call: async ({ staff, id }) => (await twilio('Calls.json', { To: staff, From: setting('phone_number'), Url: hook(`bridge?item=${id}`), StatusCallback: hook(`status?item=${id}`), Timeout: '25' })).sid,
    record: async (ref, on, rec) => (on ? (await twilio(`Calls/${ref}/Recordings.json`, { RecordingChannels: 'dual' })).sid : (await twilio(`Calls/${ref}/Recordings/${rec}.json`, { Status: 'stopped' })).sid),
    forget: async (rec) => twilio(`Recordings/${rec}.json`, null, 'DELETE'),
  },
};
export const NAMES = Object.fromEntries(Object.entries(SUPPLIERS).map(([k, s]) => [k, s.name]));
const supplier = () => SUPPLIERS[setting('phone_supplier')] || SUPPLIERS.simulated;
/** '' or what is still missing before calls and texts can go live. */
export const ready = () => supplier().ready() || (Number(setting('phone_budget')) > 0 ? '' : 'Set a monthly budget for calls and texts under Phone settings.');
export const isReal = () => setting('phone_supplier') === 'twilio';

let held = 0;
/** While the supplier has trouble, our queue waits. Other suppliers carry on. */
export const holding = () => Date.now() < held;
export const release = () => { held = 0; };
async function ask(what, ...a) {
  try { const r = await supplier()[what](...a); report('phone'); return r; } catch (e) { if (e.later || e.account || !e.refused) { held = Date.now() + (e.later || 5 * 60e3); report('phone', e); } throw e; }
}
export const sendText = (o) => ask('text', o);
export const startCall = (o) => ask('call', o);
export const record = (...a) => ask('record', ...a);
export const forgetRecording = (rec) => ask('forget', rec);

// ---- Budget
const month = () => now().slice(0, 7);
export function budget() {
  const limit = Number(setting('phone_budget')) || 0, spent = one("SELECT coalesce(sum(amount),0) n FROM phone_costs WHERE substr(created,1,7)=?", month()).n;
  return { limit, spent, state: spent >= limit ? 'stop' : spent >= limit * 0.8 ? 'warn' : 'ok' };
}
/** ref counts once. kind: 'text' with a number of parts, or 'call' with minutes. */
export function charge(ref, kind, units) {
  if (!run('INSERT OR IGNORE INTO phone_costs VALUES(?,?,?,?,?)', ref, kind, units, units * (Number(setting(kind === 'call' ? 'phone_cost_minute' : 'phone_cost_text')) || 0), now()).changes) return;
  const b = budget(), mark = `${month()} ${b.state}`;
  if (b.state !== 'ok' && setting('phone_warned') !== mark) { setSetting('phone_warned', mark); const to = setting('alert_email'); if (to) sendTemplate('sales_alert', to, { title: b.state === 'stop' ? 'Calls and texts have stopped' : 'Calls and texts are close to the budget', message: b.state === 'stop' ? 'The monthly budget is used up. Nothing more goes out until it is raised or a new month starts.' : 'More than 80% of the monthly budget is used.', link: link('/admin/phone/settings') }); }
}
export const parts = (s) => (/^[\x20-\x7e\n]*$/.test(s) ? (s.length <= 160 ? 1 : Math.ceil(s.length / 153)) : s.length <= 70 ? 1 : Math.ceil(s.length / 67));

/** Whether a request really comes from the supplier: a code over the exact address and every field. */
export function genuine(req) {
  if (!isReal() || !setting('phone_token')) return false;
  const body = req.body || {}, data = SITE_URL + req.originalUrl + Object.keys(body).sort().map((k) => [body[k]].flat().map((v) => k + v).join('')).join('');
  const want = Buffer.from(crypto.createHmac('sha1', setting('phone_token')).update(data).digest('base64')), got = Buffer.from(String(req.get('x-twilio-signature') || ''));
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}
const x = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
/** Steps of a call in the supplier's words: { say }, { listen: address }, { key: address }, { dial: numbers, then: address } and { end }. */
export const steps = (list) => `<?xml version="1.0" encoding="UTF-8"?><Response>${list.map((s) => (s.say ? `<Say>${x(s.say)}</Say>` : s.listen ? `<Gather input="speech" speechTimeout="auto" action="${x(hook(s.listen))}">${s.words ? `<Say>${x(s.words)}</Say>` : ''}</Gather><Redirect>${x(hook(s.listen))}</Redirect>` : s.key ? `<Gather numDigits="1" timeout="10" action="${x(hook(s.key))}"><Say>${x(s.words)}</Say></Gather>` : s.dial ? `<Dial timeout="25" answerOnBridge="true" callerId="${x(setting('phone_number'))}" action="${x(hook(s.then))}">${s.dial.map((n) => `<Number>${x(n)}</Number>`).join('')}</Dial>` : '<Hangup/>')).join('')}</Response>`;
