/** Messaging apps, at /admin/apps. */
import { h, when } from './html.js';
import { setting, setSetting, one, audit } from './db.js';
import { need, limit } from './auth.js';
import { field, select, note } from './views.js';
import { card } from './panel.js';
import * as telegram from './telegram.js';
import * as whatsapp from './whatsapp.js';
import { SITE_URL } from './env.js';

const APPS = { telegram: 'Telegram', whatsapp: 'WhatsApp' };
const health = (k) => one('SELECT * FROM health WHERE key=?', k);
const state = (k, title) => { const s = health(k); return h`<p><span class="state ${s?.error ? 'off' : 'on'}">${s?.error ? 'Needs attention' : 'Connected'}</span> ${title}</p>${s?.error && h`<p class="note bad">${s.error} (${when(s.error_at)})</p>`}<p>${s?.ok_at ? `Last worked ${when(s.ok_at)}.` : 'Not used yet.'}</p>`; };
const secret = (label, name, saved, hint = '') => field(label, name, { type: 'password', optional: saved, attrs: 'autocomplete="off" spellcheck="false"', hint: saved ? 'Saved. Leave empty to keep it.' : hint });
const part = (k) => h`<input type="hidden" name="app" value="${k}">`;
const shown = (k) => h`<form method="post" class="form">${part(k)}${select('Icon and link on the website', 'public', [[1, 'Shown'], [0, 'Hidden']], setting(`${k}_public`))}${select('Before AI answers', 'ask', [[0, 'Tell the customer, then answer'], [1, 'Ask the customer first']], setting(`${k}_ask`), k === 'telegram' ? "Telegram's rules for bots (4.3) ask for a person's clear, active agreement before you use what they send. Answering without it could get the bot removed." : '')}<div class="row"><button class="btn small" name="do" value="public">Save</button><button class="btn small plain" name="do" value="off">Disconnect</button></div></form>`;

const telegramCards = () => {
  const on = telegram.ready(), key = secret('Bot key from BotFather', 'token', false, 'Stored encrypted. Never send it to anyone in a chat or an email.');
  if (!on) return card('Connect Telegram', h`<ol class="steps"><li>In Telegram, find <b>@BotFather</b>. The real one has a blue tick.</li><li>Send <code>/newbot</code>.</li><li>Type the name customers will see, such as Whitmore Digital Capital.</li><li>Type a username that ends in <code>bot</code>.</li><li>Copy the long key that BotFather gives you, paste it here and press Connect.</li></ol><form method="post" class="form">${part('telegram')}${key}<button class="btn" name="do" value="connect">Connect</button></form>`);
  return h`${card('Telegram', h`${state('telegram', h`<a href="https://t.me/${setting('telegram_bot')}">@${setting('telegram_bot')}</a>`)}${shown('telegram')}<details><summary>Replace the bot key</summary><form method="post" class="form">${part('telegram')}${key}<button class="btn small" name="do" value="connect">Replace</button></form></details>`)}
${card('Finish in BotFather', h`<ol class="steps"><li>Send <code>/setuserpic</code> and choose your logo.</li><li>Send <code>/mybots</code>, choose your bot, then Edit Bot, then Edit Privacy Policy, and paste <code>${SITE_URL}/privacy</code>. Telegram requires a privacy policy.</li><li>Send <code>/setjoingroups</code> and choose Disable. The bot answers private chats only.</li></ol>`)}`;
};
const whatsappCards = () => {
  const on = whatsapp.ready(), hook = setting('whatsapp_hook'), s = (k) => setting(`whatsapp_${k}`);
  const form = h`<form method="post" class="form">${part('whatsapp')}${field('Phone number ID', 'phone', { value: s('phone'), attrs: 'inputmode="numeric" autocomplete="off"' })}${field('WhatsApp Business Account ID', 'account', { value: s('account'), attrs: 'inputmode="numeric" autocomplete="off"' })}${secret('Access token', 'token', !!s('token'), 'The permanent one, from a system user.')}${secret('App secret', 'secret', !!s('secret'), 'In the Meta app, under App settings, Basic.')}${field('Six-digit PIN', 'pin', { type: 'password', optional: true, attrs: 'inputmode="numeric" autocomplete="off"', hint: 'Only for a number that is not registered yet, or that already has a PIN. Choose one and write it down.' })}<button class="btn" name="do" value="connect">${on ? 'Save and check' : 'Connect'}</button></form>`;
  const address = h`<p>In the Meta app, open Use cases, Customize, Configuration. Paste these two, press Verify and save, then subscribe to <b>messages</b>. Then publish the app, so that messages from real customers arrive.</p><dl class="facts"><div><dt>Callback URL</dt><dd><code>${whatsapp.hookUrl}</code></dd></div><div><dt>Verify token</dt><dd><code>${whatsapp.verifyToken()}</code></dd></div><div><dt>State</dt><dd>${hook ? `Meta last reached this website ${when(hook)}` : 'Meta has not reached this website yet'}</dd></div></dl>`;
  return h`${on ? card('WhatsApp', h`${state('whatsapp', s('number'))}${!hook && h`<p class="note bad">Replies can be sent, but no messages can arrive until Meta reaches this website. Do the step below.</p>`}${shown('whatsapp')}<details><summary>Change the details</summary>${form}</details>`) : card('Connect WhatsApp', h`<ol class="steps"><li>At <a href="https://developers.facebook.com/apps">developers.facebook.com</a>, press Create App and choose "Connect with customers through WhatsApp".</li><li>Choose your business portfolio and describe the company as it is.</li><li>Under API Setup, add your phone number. It must not be in use in the normal WhatsApp app. Copy the Phone number ID and the WhatsApp Business Account ID.</li><li>In Meta Business Settings, open System users and add one. Assign it your app and your WhatsApp account with full control, then press Generate token with <code>whatsapp_business_messaging</code> and <code>whatsapp_business_management</code>.</li><li>Fill in this form and press Connect.</li></ol>${form}`)}
${card('So that messages can arrive', address)}
${card('WhatsApp rules to know', h`<ul><li>WhatsApp's <a href="https://business.whatsapp.com/policy">business rules</a> do not allow promoting or selling virtual currency, even with a licence. Meta may refuse or block the account. Telegram and the website chat are separate and keep working.</li><li>You can reply only within 24 hours of the customer's last message.</li><li>Never ask for card numbers, account numbers or identity numbers there.</li></ul>`)}`;
};
export function messaging(admin, show) {
  const page = (req, msg) => show(req, 'Messaging apps', h`<p>Messages from these apps become numbered tickets. They appear in <a href="/admin/chat">Live chat</a> next to the website chats, and follow the same AI setting.</p><div class="two-apps"><div>${telegramCards()}</div><div>${whatsappCards()}</div></div>`, msg);
  admin.get('/apps', need('settings'), (req, res) => res.send(page(req)));
  admin.post('/apps', need('settings'), limit('apps', 30, 60), async (req, res) => {
    const b = req.body, name = APPS[b.app], text = (k) => String(b[k] || '').trim();
    if (!name) return res.redirect('/admin/apps');
    if (b.do === 'public') { setSetting(`${b.app}_public`, b.public === '1' ? '1' : '0'); audit(req.admin, `Changed ${name} options`, `${b.public === '1' ? 'Shown' : 'Hidden'}, ${b.ask === '1' ? 'asks' : 'tells the customer'} before AI answers`); setSetting(`${b.app}_ask`, b.ask === '1' ? '1' : '0'); return res.redirect('/admin/apps?ok=1'); }
    if (b.do === 'off') { (b.app === 'telegram' ? telegram : whatsapp).disconnect(); audit(req.admin, `Disconnected ${name}`); return res.redirect('/admin/apps?ok=1'); }
    try {
      const got = b.app === 'telegram' ? `@${await telegram.connect(text('token'))}` : await whatsapp.connect({ phone: text('phone'), account: text('account'), token: text('token'), secret: text('secret'), pin: text('pin') });
      audit(req.admin, `Connected ${name}`, got);
      return res.send(page(req, note('good', `${name} accepted the details for ${got}. Send it a message from your own phone to try it.`)));
    } catch (e) { return res.status(400).send(page(req, note('bad', `Not connected. ${e.message}`))); }
  });
}
