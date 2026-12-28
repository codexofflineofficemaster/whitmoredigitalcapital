import path from 'node:path';
import express from 'express';
import compression from 'compression';
import { PROD, TRUST_PROXY } from './env.js';
import { loadUsers, sameOrigin, limit } from './auth.js';
import { pub } from './public.js';
import { chat } from './chat.js';
import { arrive } from './sources.js';
import { salesPages } from './sales-web.js';
import { contentPages } from './content-web.js';
import { partnerPages } from './automation-web.js';
import { account } from './account.js';
import { hooks } from './whatsapp.js';
import { mailHook } from './sales-mail.js';
import { meetingPages } from './meetings-web.js';
import { proofPages } from './proof-web.js';
import { moneyHook } from './money-web.js';
import { admin } from './admin.js';
import { page, hero } from './views.js';
import { PUBLIC, stamp } from './assets.js';
import { sendWorker } from './app-shell.js';
import { humanOn, CLOUDFLARE } from './human.js';
import { i18n, speak, keepLanguage } from './i18n/index.js';

export const app = express();
app.disable('x-powered-by');
app.set('trust proxy', TRUST_PROXY);
app.use((req, res, next) => {
  // Settings shows the check once before it is on, to try the keys.
  const check = humanOn() || req.path === '/admin/settings' ? `; script-src 'self' ${CLOUDFLARE}; frame-src ${CLOUDFLARE}` : '';
  res.set({ 'Content-Security-Policy': `default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'${check}`, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()' });
  if (PROD) res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});
app.use(compression());
app.use(i18n, speak);
app.get('/sw.js', sendWorker);
// Without redirect: false, /es would be sent to /es/, an address that no page or site map uses.
app.use(express.static(PUBLIC.pathname, { redirect: false, maxAge: PROD ? '1h' : 0, setHeaders: (res, p) => {
  const v = res.req.query.v;
  // An address with the right stamp always means the same file, so a phone never has to ask for it again.
  if (p.includes('/fonts/') || (v && v === stamp(path.relative(PUBLIC.pathname, p)))) res.set('Cache-Control', 'public, max-age=31536000, immutable');
  else if (v || p.endsWith('.js') || p.includes('/offline.')) res.set('Cache-Control', 'no-cache');
} }));
app.get('/healthz', (_q, res) => res.send('ok'));
// Signed by Meta and by the payment provider over the exact bytes, so this comes before anything reads the body.
app.use('/hooks', limit('hooks', 3000, 1), hooks, moneyHook, mailHook);
app.use(express.urlencoded({ extended: false, limit: '3mb', parameterLimit: 2000 }), express.json({ limit: '50kb' }));
app.use((req, _res, next) => { req.body ??= {}; next(); });
app.use((req, res, next) => { if (/^\/(admin|account|chat|login|reset|verify)/.test(req.path)) res.set('Cache-Control', 'no-store'); next(); });
app.use(sameOrigin, loadUsers, keepLanguage, arrive, chat, contentPages, salesPages, meetingPages, partnerPages, pub, proofPages, account);
app.use('/admin', admin);
app.use((req, res) => res.status(404).send(page(req, { title: 'Page not found', index: false, body: hero('We cannot find that page', 'Check the address, or use the menu to find what you need.') })));
app.use((err, req, res, _next) => {
  const code = err.status >= 400 && err.status < 500 ? err.status : 500;
  if (code === 500) console.error(err);
  res.status(code).send(page(req, { title: 'Something went wrong', index: false, body: hero('Something went wrong', 'Nothing was lost on our side. Please go back and try again.') }));
});
