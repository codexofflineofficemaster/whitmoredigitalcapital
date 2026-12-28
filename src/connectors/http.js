/** One request to a lead service. `refused` on an error means that nothing was charged. The words are shown to the team, so they never hold the key or the service's own answer. */
const no = (message) => Object.assign(new Error(message), { refused: true });
export async function call(name, url, { method = 'POST', headers = {}, query, body, form, signal, missing = false } = {}) {
  const to = new URL(url); for (const [k, v] of Object.entries(query || {})) for (const x of [v].flat()) if (x !== '' && x != null) to.searchParams.append(k, x);
  let r;
  // The key travels in a header, so a redirect is never followed.
  try { r = await fetch(to, { method, redirect: 'error', signal, headers: { accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : form ? { body: new URLSearchParams(form) } : {}) }); } catch { throw new Error(`${name} could not be reached.`); }
  const data = await r.json().catch(() => null);
  if (r.ok && data) return { data, headers: r.headers };
  if (missing && [404, 451].includes(r.status)) return { data: null, headers: r.headers };
  if (r.status === 401) throw no(`${name} does not accept the key. Copy it again from ${name}.`);
  if (r.status === 403) throw no(name === 'Hunter.io' ? 'Hunter.io says no: too many requests at once, or the plan does not include this.' : `${name} says no. The plan may not include API access, or the key may not be allowed to do this.`);
  if ([402, 429].includes(r.status) || (r.status === 422 && name === 'Seamless.AI')) throw no(`${name} says that the credits are used up, or that there were too many requests at once.`);
  if (r.status >= 400 && r.status < 500) throw no(`${name} did not understand the request (error ${r.status}).`);
  throw new Error(`${name} has a fault at the moment (error ${r.status}).`);
}
export { no as refuse };
/** What someone typed for a company: its website or its name. */
export function firm(s) { const t = String(s || '').trim(), site = t.replace(/^https?:\/\//i, '').replace(/^www\./i, '').split(/[/?#]/)[0].toLowerCase(); return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(site) ? { domain: site } : { name: t }; }
export const site = (s) => (typeof s === 'string' && s ? (/^https?:\/\//.test(s) ? s : `https://${s}`) : '');
/** Asks again every two seconds until there is an answer, for at most about twelve seconds. Returns null when the service still needs more time. */
export async function poll(again, signal) {
  const step = Number(process.env.LEAD_POLL_MS) || 2000;
  for (let i = 0; i < 6; i++) { if (signal?.aborted) break; const r = await again(); if (r) return r; await new Promise((ok) => setTimeout(ok, step)); }
  return null;
}
