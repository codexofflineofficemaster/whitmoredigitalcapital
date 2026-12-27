/** Counts what each answer of an AI provider cost, and for which sales role it was asked. */
import { AsyncLocalStorage } from 'node:async_hooks';
import { run, now, setting } from './db.js';

const here = new AsyncLocalStorage();
/** Everything asked inside f counts for this role. what: { role, run } */
export const during = (what, f) => here.run(what, f);
/** US dollars for a million tokens, as the team entered them, or null. Prices change, so the program knows none of its own. */
export function price(provider) {
  const n = ['in', 'out'].map((k) => setting(`${provider}_price_${k}`)); return n.every((x) => x !== '' && Number(x) >= 0) ? { in: Number(n[0]), out: Number(n[1]) } : null;
}
export function used(provider, model, tokensIn, tokensOut) {
  const a = Math.max(0, Math.round(Number(tokensIn) || 0)), b = Math.max(0, Math.round(Number(tokensOut) || 0)), p = price(provider), at = here.getStore();
  // A dollar for a million tokens is a ten-thousandth of a cent for one.
  run('INSERT INTO ai_usage(role,run_id,provider,model,tokens_in,tokens_out,cost,created) VALUES(?,?,?,?,?,?,?,?)', at?.role ?? null, at?.run ?? null, provider, String(model || ''), a, b, p ? (a * p.in + b * p.out) / 1e4 : null, now());
}
