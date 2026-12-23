// The Cloudflare check on forms. Its script is only fetched when a form with the check is on screen or in use.
let ready;
const load = () => ready ||= new Promise((ok, no) => {
  const s = document.createElement('script'); s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; s.async = true;
  s.onload = () => (window.turnstile ? ok(window.turnstile) : s.onerror()); s.onerror = () => { ready = null; s.remove(); no(new Error('The security check did not load. Allow challenges.cloudflare.com, or try another browser.')); }; document.head.append(s);
});
/** Shows the check in a box. token() waits for the answer, which works once. */
export function check(box) {
  let id = null, value = '', wait = [], begun = null;
  const done = (v) => { value = v; if (v) { wait.forEach(([ok]) => ok(v)); wait = []; } };
  const fail = (e) => { wait.forEach(([, no]) => no(e)); wait = []; };
  const start = () => begun ||= load().then((t) => { id = t.render(box, { sitekey: box.dataset.key, size: 'flexible', theme: 'light', callback: done, 'expired-callback': () => { value = ''; }, 'error-callback': () => { value = ''; fail(new Error('The security check did not work. Please reload the page and try again.')); return true; } }); }).catch((e) => { begun = null; fail(e); });
  return { start, get value() { return value; }, token: () => (value ? Promise.resolve(value) : new Promise((ok, no) => { wait.push([ok, no]); start(); })), reset() { value = ''; if (id !== null) window.turnstile.reset(id); } };
}
