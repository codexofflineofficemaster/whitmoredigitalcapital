/** The company mailbox through Microsoft: sign in once, then new mail becomes tickets and all email is sent from it. No mailbox password is ever seen or stored. */
import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { one, run, setting, setSetting } from './db.js';
import { token } from './security.js';
import { SITE_URL } from './env.js';

const LOGIN = 'https://login.microsoftonline.com', GRAPH = 'https://graph.microsoft.com/v1.0', GUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
// Read and send only. It cannot delete, move or change anything in the mailbox.
const SCOPE = 'offline_access User.Read Mail.Read Mail.Send';
export const CALLBACK = `${SITE_URL}/admin/microsoft/callback`;
export const msOn = () => !!setting('ms_refresh') && !!setting('ms_address');
export const msAddress = () => (msOn() ? setting('ms_address') : '');
/** Free Microsoft addresses. Since November 2026 people report that mail sent from these by an app is accepted but never arrives. */
export const isFree = (a) => /@(outlook|hotmail|live|msn)\./i.test(a);

let access = null, asking = null; // The hour-long pass stays in memory only.
export function msDisconnect() { access = null; for (const k of ['ms_refresh', 'ms_address', 'ms_since', 'ms_cursor']) setSetting(k, ''); run('DELETE FROM mail_seen'); run("DELETE FROM health WHERE key IN ('mail','inbox')"); }
/** Returns what is wrong, or null once saved. New keys always need a new sign-in. */
export function msSave({ app, tenant, secret, open = false }) {
  if (!GUID.test(app)) return 'The application (client) ID does not look right. It has 36 characters, with dashes.';
  tenant = tenant.toLowerCase();
  if (tenant && !GUID.test(tenant) && !['common', 'organizations', 'consumers'].includes(tenant)) return 'The directory (tenant) ID does not look right. It has 36 characters with dashes, or is the word common.';
  if (GUID.test(secret)) return 'That is the Secret ID. Copy the text in the Value column instead.';
  if (secret && !/^\S{16,200}$/.test(secret)) return 'The client secret does not look right. Copy the Value again, or leave the box empty.';
  const kept = open ? '' : secret || setting('ms_secret'); // Without one, the sign-in is proved by PKCE alone.
  if (kept !== setting('ms_secret') || app !== setting('ms_app') || tenant !== setting('ms_tenant')) { msDisconnect(); setSetting('ms_app', app); setSetting('ms_tenant', tenant); setSetting('ms_secret', kept); }
  return null;
}
const SAY = [[/AADSTS7000218/, 'Microsoft asks for a client secret, because the redirect address is saved under Web. Add the secret, or move the address to Mobile and desktop applications.'], [/AADSTS700025/, 'This app is set up to work without a secret. Tick Remove the saved secret in Settings and save.'],
  [/AADSTS9002327/, 'The redirect address is saved under Single-page application. Move it to Web, or to Mobile and desktop applications.'], [/AADSTS50194/, 'This app is for one organization only. Put its Directory (tenant) ID in Settings instead of common.'],
  [/AADSTS7000222/, 'The client secret has expired. Make a new one in Microsoft and save it in Settings.'], [/AADSTS7000215|invalid_client/, 'Microsoft does not accept the client secret. Copy the Value, not the Secret ID, and save it again.'],
  [/AADSTS700016/, 'Microsoft does not know this application ID. Check both IDs.'], [/AADSTS(65001|90094|90095)|consent_required/, 'The permissions are not approved. In Microsoft, open API permissions and press Grant admin consent.'],
  [/access_denied/, 'The sign-in was cancelled, or the permissions were not accepted.'], [/invalid_grant|interaction_required/, 'Microsoft ended the sign-in. Open Settings and press Sign in with Microsoft again.']];
const explain = (d) => { const s = `${d.error || ''} ${d.error_description || ''}`; return SAY.find(([r]) => r.test(s))?.[1] || `Microsoft refused the sign-in. ${s.trim().split(/[\r\n]/)[0].slice(0, 200)}`; };
async function ask(body) {
  const r = await fetch(`${LOGIN}/${setting('ms_tenant') || 'common'}/oauth2/v2.0/token`, { method: 'POST', signal: AbortSignal.timeout(15e3), body: new URLSearchParams({ client_id: setting('ms_app'), ...(setting('ms_secret') && { client_secret: setting('ms_secret') }), scope: SCOPE, ...body }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) throw new Error(explain(d));
  return d;
}
const keep = (d) => { access = { value: d.access_token, until: Date.now() + (Number(d.expires_in) || 3600) * 1000 - 120e3 }; return access.value; };
async function pass() {
  if (access?.until > Date.now()) return access.value;
  // One request at a time, because Microsoft gives a new sign-in key with every answer.
  return asking ||= (async () => {
    const old = setting('ms_refresh'), d = await ask({ grant_type: 'refresh_token', refresh_token: old });
    if (setting('ms_refresh') !== old) throw new Error('The Microsoft mailbox was disconnected.');
    if (d.refresh_token) setSetting('ms_refresh', d.refresh_token);
    return keep(d);
  })().finally(() => { asking = null; });
}
async function graph(path, { key, ...o } = {}) {
  const r = await fetch(path.startsWith(`${GRAPH}/`) ? path : GRAPH + path, { ...o, signal: AbortSignal.timeout(30e3), headers: { authorization: `Bearer ${key || await pass()}`, prefer: 'IdType="ImmutableId"', ...o.headers } });
  if (r.ok) return r;
  if (r.status === 401 && !key) access = null;
  const e = new Error(`Microsoft: ${String((await r.json().catch(() => ({}))).error?.message || `error ${r.status}`).slice(0, 200)}`); e.status = r.status;
  if (r.status === 400 || r.status === 413) e.responseCode = r.status; // The fault is in this one email, so the next may go.
  throw e;
}

// ---- Signing in
const started = new Map(); // state: who asked, and the secret half of the PKCE pair.
export function msStart(admin) {
  for (const [k, v] of started) if (v.until < Date.now() || v.admin === admin.id) started.delete(k);
  const state = token(), verifier = token(48);
  started.set(state, { admin: admin.id, verifier, until: Date.now() + 10 * 60e3 });
  return `${LOGIN}/${setting('ms_tenant') || 'common'}/oauth2/v2.0/authorize?${new URLSearchParams({ client_id: setting('ms_app'), response_type: 'code', redirect_uri: CALLBACK, response_mode: 'query', scope: SCOPE, state, prompt: 'select_account', code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' })}`;
}
/** The way back from Microsoft. Only the admin who started may finish, once. Returns the address. */
export async function msFinish(admin, q) {
  const s = started.get(String(q.state)); started.delete(String(q.state));
  if (!s || s.admin !== admin.id || s.until < Date.now()) throw new Error('That sign-in took too long or was not started here. Please try again.');
  if (q.error || !q.code) throw new Error(explain({ error: String(q.error || ''), error_description: String(q.error_description || '') }));
  const d = await ask({ grant_type: 'authorization_code', code: String(q.code), redirect_uri: CALLBACK, code_verifier: s.verifier });
  if (!d.refresh_token || !['mail.read', 'mail.send'].every((p) => String(d.scope).toLowerCase().includes(p))) throw new Error('Microsoft did not give permission to read and send mail. Add the permissions, then try again.');
  const me = await (await graph('/me?$select=mail,userPrincipalName', { key: d.access_token })).json(), address = String(me.mail || me.userPrincipalName || '').toLowerCase();
  // Fails here when the account has no mailbox, before anything is saved.
  await graph('/me/mailFolders/inbox/messages?$select=id&$top=1', { key: d.access_token });
  const at = new Date().toISOString();
  msDisconnect(); setSetting('ms_refresh', d.refresh_token); setSetting('ms_address', address); setSetting('ms_since', at); setSetting('ms_cursor', at); keep(d);
  return address;
}

// ---- Mail
const build = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'windows' });
export const msTransport = { async sendMail(m) { const { message } = await build.sendMail(m); try { await pass(); } catch (e) { e.unsent = true; throw e; } await graph('/me/sendMail', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: message.toString('base64') }); } };
/** Hands over each new email once. Mail from before the connection is left alone. */
export async function msPoll(take) {
  // Looks ten minutes back, because mail can be filed a little out of order. `mail_seen` stops repeats.
  const from = new Date(Math.max(Date.parse(setting('ms_since')), Date.parse(setting('ms_cursor')) - 10 * 60e3)).toISOString().replace(/\.\d+Z/, 'Z');
  let url = `/me/mailFolders/inbox/messages?${new URLSearchParams({ $select: 'id,receivedDateTime', $filter: `receivedDateTime ge ${from}`, $orderby: 'receivedDateTime asc', $top: '50' })}`, done = 0;
  for (let i = 0; url && i < 20 && done < 50; i++) {
    const d = await (await graph(url)).json();
    for (const m of d.value) {
      if (done >= 50) break;
      if (one('SELECT 1 FROM mail_seen WHERE id=?', m.id)) continue;
      let source = null;
      try { source = Buffer.from(await (await graph(`/me/messages/${encodeURIComponent(m.id)}/$value`)).arrayBuffer()); } catch (e) { if (e.status !== 404) throw e; } // Someone deleted it meanwhile.
      if (!msOn()) return;
      run('INSERT INTO mail_seen VALUES(?,?)', m.id, m.receivedDateTime); done++;
      if (m.receivedDateTime > setting('ms_cursor')) setSetting('ms_cursor', m.receivedDateTime);
      if (source) await take(source);
    }
    url = d['@odata.nextLink'];
    if (url && !url.startsWith(`${GRAPH}/`)) url = null;
  }
  run('DELETE FROM mail_seen WHERE at<?', new Date(Date.parse(setting('ms_cursor')) - 864e5).toISOString());
}
