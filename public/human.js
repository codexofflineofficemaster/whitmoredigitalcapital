// Puts the Cloudflare check on every form that has a place for it. The chat has its own.
import { check } from './turnstile.js';
for (const box of document.querySelectorAll('form .human:not(#chat-human)')) {
  const form = box.closest('form'), c = check(box);
  if (box.dataset.late) form.addEventListener('focusin', c.start, { once: true }); else c.start();
  // Pressed before the check is finished: wait for it, then send.
  let waiting = false;
  form.addEventListener('submit', (e) => {
    if (c.value) return; e.preventDefault(); if (waiting) return; waiting = true; const b = e.submitter; form.querySelector('.human-said')?.remove();
    c.token().then(() => form.requestSubmit(b), (x) => { const p = document.createElement('p'); p.className = 'human-said note bad'; p.setAttribute('role', 'alert'); p.textContent = x.message; box.after(p); }).finally(() => { waiting = false; });
  });
}
