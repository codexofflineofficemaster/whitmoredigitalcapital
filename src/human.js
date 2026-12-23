/** Cloudflare Turnstile on the public forms. Off until the team has added its keys and passed the check once in admin, so a wrong key can never close the forms. */
import { h } from './html.js';
import { setting } from './db.js';
import { report } from './health.js';

export const CLOUDFLARE = 'https://challenges.cloudflare.com';
export const humanOn = () => setting('turnstile_on') === '1' && !!setting('turnstile_site') && !!setting('turnstile_secret');
export const NOT_HUMAN = 'We could not confirm that you are a person. Wait for the check above the button to finish, then try again.';
/** Goes inside a form, above its button. `late` waits until someone uses the form. Logged-in customers are not asked. */
export const humanBox = ({ late = false, req = {}, force = false } = {}) => (force || (humanOn() && !req.customer)) && h`<div class="human" data-key="${setting('turnstile_site')}" ${late && h`data-late="1"`}></div><noscript><p class="note bad">This form needs JavaScript, to keep robots out.</p></noscript>`;

/** Cloudflare's answer: 'yes', 'no', or 'down' when the fault is not the visitor's. */
export async function askCloudflare(answer) {
  if (typeof answer !== 'string' || !answer || answer.length > 2048) return 'no';
  try {
    const r = await fetch(`${CLOUDFLARE}/turnstile/v0/siteverify`, { method: 'POST', signal: AbortSignal.timeout(8000), headers: { 'content-type': 'application/json' }, body: JSON.stringify({ secret: setting('turnstile_secret'), response: answer }) });
    const d = await r.json(), codes = d['error-codes'] || [];
    if (codes.some((c) => /secret/.test(c))) throw new Error('Cloudflare does not accept the secret key. Forms still work, but robots are not checked.');
    if (!d.success && (codes.includes('internal-error') || !r.ok && !codes.length)) throw new Error('Cloudflare could not check a visitor. Forms still work.');
    report('turnstile'); return d.success ? 'yes' : 'no';
  } catch (e) { report('turnstile', e); return 'down'; }
}
/** Lets people through while Cloudflare is down. The limits on each form still apply. */
export const isHuman = async (req) => !humanOn() || !!req.customer || (await askCloudflare(req.body['cf-turnstile-response'])) !== 'no';
