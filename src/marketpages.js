import { Router } from 'express';
import { h, raw, when } from './html.js';
import { page, hero } from './views.js';
import { crumbs } from './pages.js';
import { market, fx, news, COINS } from './market.js';
import { block } from './db.js';
import { CURRENCIES } from './defaults.js';

export const marketPages = Router();
const usd = (n) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: n < 10 ? 4 : 2 }).format(n);
const move = (c) => (c == null ? h`<span class="move" data-move></span>` : h`<span class="move ${c < 0 ? 'down' : 'up'}" data-move>${c < 0 ? '▼' : '▲'} ${Math.abs(c).toFixed(2)}%</span>`);
export function line(points, w = 160, tall = 44) {
  if (points.length < 2) return '';
  // A coin that hardly moves gets a flat line: the scale never covers less than 2% of its price.
  const low = Math.min(...points), high = Math.max(...points), span = Math.max(high - low, high * 0.02), lo = (low + high - span) / 2, d = points.map((p, i) => `${((i / (points.length - 1)) * w).toFixed(1)} ${(tall - 3 - ((p - lo) / span) * (tall - 6)).toFixed(1)}`).join('L');
  return raw(`<svg class="spark ${points.at(-1) < points[0] * 0.999 ? 'down' : 'up'}" viewBox="0 0 ${w} ${tall}" preserveAspectRatio="none" aria-hidden="true"><path class="fill" d="M0 ${tall}L${d}L${w} ${tall}Z"/><path d="M${d}"/></svg>`);
}
const stamp = (at) => at && h`<p class="fine">Prices from Kraken in US dollars, updated <time data-at datetime="${at}">${when(at)}</time>. For information only. They are not an offer, and not a Whitmore rate.</p>`;
export const strip = () => { const { coins } = market(); return coins.length > 0 && h`<div class="strip" data-live><ul class="wrap">${coins.slice(0, 6).map((c) => h`<li data-coin="${c.sym}"><a href="/markets"><b>${c.sym}</b> <span data-price>${usd(c.price)}</span> ${move(c.change)}</a></li>`)}</ul></div>`; };
export const coinCards = (n = 4) => { const m = market(); return m.coins.length > 0 && h`<div class="coins" data-live>${m.coins.slice(0, n).map((c) => h`<a href="/markets" data-coin="${c.sym}"><span class="pairing"><b>${c.name}</b><small>${c.sym}</small></span><span class="price" data-price>${usd(c.price)}</span>${move(c.change)}${line(c.line, 240, 70)}</a>`)}</div>${stamp(m.at)}`; };
const ago = (at) => { const m = Math.max(1, Math.round((Date.now() - Date.parse(at)) / 6e4)); return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
export const headlines = (list) => h`<ul class="news">${list.map((x) => h`<li><a href="${x.url}" target="_blank" rel="noopener nofollow">${x.title}</a><small>${x.source}, <time datetime="${x.at}">${ago(x.at)}</time></small></li>`)}</ul>`;
/** The newest story large, the rest beside it. */
export const newsBoard = ([first, ...rest]) => h`<div class="board"><a class="lead-story" href="${first.url}" target="_blank" rel="noopener nofollow"><small>${first.source}, <time datetime="${first.at}">${ago(first.at)}</time></small><b>${first.title}</b><span>Read it at ${first.source}</span></a>${rest.length > 0 && headlines(rest)}</div>`;
export const newsNote = h`<p class="fine">Headlines link to the publishers' own websites. Whitmore does not write, check or endorse them.</p>`;

marketPages.get('/market.json', (_q, res) => { const m = market(); res.set('Cache-Control', 'public, max-age=30').json({ at: m.at, coins: m.coins.map(({ sym, price, change }) => ({ sym, price, change })) }); });
marketPages.get('/markets', (req, res) => {
  const m = market(), f = fx(), money = f ? Object.keys(f.perUsd).sort() : ['USD'], mine = money.includes(req.customer?.currency) ? req.customer.currency : 'USD', names = new Intl.DisplayNames(['en'], { type: 'currency' });
  const main = CURRENCIES.filter((c) => f?.perUsd[c] && c !== 'USD');
  res.send(page(req, { title: 'Crypto prices and exchange rates', desc: 'Current crypto market prices with seven-day charts, a converter, and daily reference exchange rates.', schema: [crumbs(['Home', '/'], ['Markets', '/markets'])],
    body: h`${hero('Crypto prices', block('markets_intro'))}<section class="wrap band">${m.coins.length ? h`<div class="scroll"><table class="market" data-live><thead><tr><th>Coin</th><th>Price</th><th>24 hours</th><th>7 days</th></tr></thead><tbody>${m.coins.map((c) => h`<tr data-coin="${c.sym}"><td><b>${c.name}</b> <small>${c.sym}</small></td><td data-price>${usd(c.price)}</td><td>${move(c.change)}</td><td>${line(c.line)}</td></tr>`)}</tbody></table></div>${stamp(m.at)}` : h`<p class="note">Prices are being updated. Please try again in a few minutes.</p>`}</section>
${m.coins.length > 0 && h`<section class="tint"><div class="wrap band duo"><div><h2>Convert crypto to your currency</h2><p>Uses the latest price above and the daily reference exchange rate. A real trade would cost more because of fees and the spread.</p></div><form class="tool" id="convert" data-fx="${JSON.stringify(f?.perUsd || { USD: 1 })}" data-prices="${JSON.stringify(Object.fromEntries(m.coins.map((c) => [c.sym, c.price])))}"><div class="inputs"><label>Amount<input id="cv-amount" inputmode="decimal" value="1"></label><label>Coin<select id="cv-coin">${m.coins.map((c) => h`<option value="${c.sym}">${COINS[c.sym]}</option>`)}</select></label><label>Currency<select id="cv-money">${money.map((c) => h`<option value="${c}" ${raw(c === mine ? 'selected' : '')}>${c}, ${names.of(c)}</option>`)}</select></label></div><output class="answer" id="cv-out"><b></b><span></span></output></form></div></section>`}
${f && h`<section class="wrap band"><div class="split"><h2>Exchange rates</h2><p>How much one US dollar buys.</p></div><dl class="fx">${main.map((c) => h`<div><dt>${names.of(c)}</dt><dd>${f.perUsd[c].toLocaleString('en-US', { maximumFractionDigits: f.perUsd[c] < 20 ? 4 : 2 })} <small>${c}</small></dd></div>`)}</dl><p class="fine">Worked out from the European Central Bank's euro reference rates for ${new Date(f.day).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}, published for information only.</p></section>`}` }));
});
marketPages.get('/news', (req, res) => { const list = news(); res.send(page(req, { title: 'Crypto news', desc: 'The latest crypto headlines from independent publishers, updated through the day.', schema: [crumbs(['Home', '/'], ['News', '/news'])], body: h`${hero('Crypto news', block('news_intro'))}<section class="wrap band">${list.length ? h`${newsBoard(list.slice(0, 5))}${list.length > 5 && h`<h2>More headlines</h2>${headlines(list.slice(5))}`}${newsNote}` : h`<p class="note">The headlines are being updated. Please try again in a few minutes.</p>`}<p><a href="/learn">Read our own guides instead</a></p></section>` })); });
