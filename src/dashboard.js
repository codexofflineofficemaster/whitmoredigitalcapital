/**
 * The customer's money pages: overview, investments, loans, wallet and markets.
 * Sandbox balances use the isolated ledger. Public money services remain closed.
 */
import { wallet } from './platform-ledger.js';
import { moneyOpen, practice } from './money.js';
import { balanceCard } from './money-web.js';
import { investments } from './invest.js';
import { investList } from './invest-web.js';
import { loans } from './loans.js';
import { loanList } from './loans-web.js';
function sandboxSummary(id){
  const balances=wallet(id);
  return card('Sandbox balances',h`<p>Simulation only · No real funds</p>
  ${balances.length?balances.map(b=>h`<p><strong>${b.amount} ${b.asset}</strong> · ${b.bucket}</p>`):h`<p>No simulated balances yet.</p>`}
  <div class="row"><a class="btn" href="/account/sandbox?kind=deposit">Deposit</a>
  <a class="btn" href="/account/invest">Invest</a><a class="btn" href="/account/loans">Borrow</a>
  <a class="btn" href="/account/sandbox?kind=withdrawal">Withdraw</a></div>
  <a href="/account/sandbox/statement">Statement</a> · <a href="/account/sandbox/documents">Documents</a>`);
}
import { verificationEnabled, currentCase } from './verification.js';
import { h, when, money } from './html.js';
import { all, plans, setting } from './db.js';
import { card } from './panel.js';
import { icon } from './art.js';
import { market, fx, news } from './market.js';
import { headlines, line } from './marketpages.js';
import { documentsCard } from './documents-web.js';

const cash = (n, cur) => new Intl.NumberFormat('en-US', { style: 'currency', currency: cur, maximumFractionDigits: n > 0 && n < 10 ? 4 : 2, minimumFractionDigits: 2 }).format(n);
/** Prices in the customer's home currency when today's exchange rate is known, and in US dollars when it is not. */
function prices(c) { const m = market(), rate = fx()?.perUsd[c.currency]; return { ...m, cur: rate ? c.currency : 'USD', rate: rate || 1 }; }
const move = (x) => (x == null ? '' : h`<span class="move ${x < 0 ? 'down' : 'up'}">${x < 0 ? '▼' : '▲'} ${Math.abs(x).toFixed(2)}%</span>`);
const source = (m) => h`<p class="fine">Market prices from Kraken${m.cur === 'USD' ? '' : `, changed to ${m.cur} with the daily European Central Bank rate`}. Updated ${when(m.at)}. For information only.</p>`;
const chart = (m) => (!m.coins.length ? h`<p class="note">Prices are not available right now. Please try again in a few minutes.</p>` : h`<div class="coin-tabs" role="group" aria-label="Choose a coin">${m.coins.map((c, i) => h`<button type="button" data-sym="${c.sym}" aria-pressed="${i ? 'false' : 'true'}">${c.sym}</button>`)}</div>
<div class="quote"><div><small id="pc-name">${m.coins[0].name}</small><b id="pc-price">${cash(m.coins[0].price * m.rate, m.cur)}</b><span id="pc-move" class="move"></span></div><dl><div><dt>7-day low</dt><dd id="pc-low"></dd></div><div><dt>7-day high</dt><dd id="pc-high"></dd></div></dl></div>
<div id="price-chart" data-currency="${m.cur}" data-rate="${m.rate}" data-at="${m.at}" data-coins="${JSON.stringify(m.coins.map(({ sym, name, price, change, line: l }) => ({ sym, name, price, change, line: l })))}"><svg viewBox="0 0 800 260" preserveAspectRatio="none" role="img" aria-label="Price over the last seven days"><defs><linearGradient id="pc-fill" x2="0" y2="1"><stop stop-color="#0b8a8d" stop-opacity=".32"/><stop offset="1" stop-color="#0b8a8d" stop-opacity="0"/></linearGradient></defs>${[65, 130, 195].map((y) => h`<line class="gl" x1="0" x2="800" y1="${y}" y2="${y}"/>`)}<path class="area"/><path class="ln"/><line class="cross" y1="0" y2="260" visibility="hidden"/></svg><p id="pc-empty" hidden>The seven-day chart is loading. Please come back in a few minutes.</p></div><p class="axis"><span>7 days ago</span><span>Now</span></p>${source(m)}`);
const watch = (m) => h`<ul class="watch">${m.coins.map((c) => h`<li><div><b>${c.name}</b><small>${c.sym}</small></div>${line(c.line, 90, 34) || h`<span></span>`}<div><b>${cash(c.price * m.rate, m.cur)}</b>${move(c.change)}</div></li>`)}</ul>`;
const off = (i, t) => h`<button class="btn" disabled>${icon(i)}${t}</button>`;
const later = h`<p class="fine">These buttons start working when the service opens. <a href="/opening">See the opening stages</a></p>`;
const empty = (i, t, p) => h`<div class="empty-box">${icon(i)}<b>${t}</b><p>${p}</p></div>`;

export function dashboard(account, tabs) {
  for(const [path,target] of [['wallet',''],['invest','/products#invest'],['loans','/products#loan']]){
    account.get('/account/'+path,(req,res,next)=>practice(req.customer)?res.redirect('/account/sandbox'+target):next());
  }
  account.get('/account', (req, res) => {
    const c = req.customer, m = prices(c), btc = m.coins.find((x) => x.sym === 'BTC'), chats = all("SELECT * FROM tickets WHERE customer_id=? AND status<>'closed' ORDER BY updated DESC LIMIT 3", c.id), stories = news(4, 2), mine = investments(c.id).filter((x) => ['signing', 'active'].includes(x.status)).slice(0, 5), debts = loans(c.id).filter((x) => ['submitted', 'changes', 'approved', 'pledged', 'active'].includes(x.status));
    const steps = [[true, 'Create your account', `Opened ${when(c.created)}`], [!!c.verified, 'Confirm your email address', c.verified ? 'Confirmed' : 'Press the link we sent you'], [!!c.totp, 'Turn on two-step login', c.totp ? 'On' : 'Protects your account with a code from your phone', '/account/settings'], [verificationEnabled() && currentCase(c.id)?.status === 'approved', 'Confirm your identity', verificationEnabled() && currentCase(c.id)?.status === 'approved' ? 'Fictional identity reviewed in sandbox' : verificationEnabled() ? 'Submit fictional samples for manual test review' : 'Opens later. You do not need to send anything now', '/account/verification']], done = steps.filter(([d]) => d).length;
    res.send(tabs(req, `Hello, ${c.name.split(' ')[0]}`, h`<div class="grid2"><div>
${moneyOpen(c)&&balanceCard(c)}${practice(c)?sandboxSummary(c.id):moneyOpen(c)?'':card('', h`<small>Total balance</small><p class="sum">${cash(0, c.currency)}<i>${btc ? '0 BTC' : ''}</i></p><dl class="split3"><div><dt>Investment plans</dt><dd>${cash(0, c.currency)}</dd></div><div><dt>Fixed terms</dt><dd>${cash(0, c.currency)}</dd></div><div><dt>Loans to repay</dt><dd>${cash(0, c.currency)}</dd></div></dl><div class="row">${off('down', 'Deposit')}${off('plans', 'Invest')}${off('loan', 'Borrow')}${off('up', 'Withdraw')}</div>${later}`, { cls: 'dark balance' })}
${mine.length > 0 && card('Your investments', investList(mine), { more: h`<a href="/account/invest">All</a>` })}
${debts.length > 0 && card('Your loans', loanList(debts), { more: h`<a href="/account/loans">All</a>` })}
${card('Markets', chart(m), { more: h`<a href="/account/markets">All prices</a>` })}
${stories.length > 0 && card('Crypto news', h`${headlines(stories)}<p class="fine">Headlines link to the publishers' own websites.</p>`, { more: h`<a href="/news">More news</a>` })}</div>
<div>${documentsCard(c.id)}${card('Get your account ready', h`<progress class="progress" max="${steps.length}" value="${done}">${done} of ${steps.length}</progress><ul class="ready">${steps.map(([d, t, x, u]) => h`<li class="${d ? 'done' : ''}"><span class="tick">${icon('check')}</span><div><b>${!d && u ? h`<a href="${u}">${t}</a>` : t}</b><small>${x}</small></div>${!d && t.startsWith('Confirm your email') && h`<form method="post" action="/account/verify"><button class="linkish">Send again</button></form>`}</li>`)}</ul>`, { more: h`<small>${done} of ${steps.length} done</small>` })}
${m.coins.length > 0 && card('Watchlist', watch({ ...m, coins: m.coins.slice(0, 5) }), { more: h`<a href="/account/markets">See all</a>` })}
${card('Messages', chats.length ? h`<ul class="list">${chats.map((t) => h`<li><a href="/account/messages/${t.id}">${t.subject}</a><span>${t.status === 'waiting' ? 'We have answered' : 'Waiting for us'}</span></li>`)}</ul>` : h`<p>No open conversations. <a href="/account/messages">Ask a question</a></p>`, { more: chats.length > 0 && h`<a href="/account/messages">All</a>` })}</div></div>`));
  });
  account.get('/account/invest', (req, res) => {
    const c = req.customer, min = (n) => money(n);
    res.send(tabs(req, 'Investments', h`${card('Your investments', empty('plans', 'You have no investments', 'Investing is not open yet. When it is, each plan you hold will be listed here with its value, its end date and every monthly result, up or down.'))}
<h2 class="heading">Investment plans</h2><div class="offers">${plans('invest').map((p) => h`<article class="offer"><h3>${p.name}</h3><div class="term">${p.term}</div><p>${p.about}</p><dl><div><dt>Smallest amount</dt><dd>${min(p.minimum)}</dd></div><div><dt>Money out</dt><dd>${p.notice}</dd></div><div><dt>Return</dt><dd>Changes, can be negative</dd></div></dl><a class="btn plain" href="/invest/${p.slug}">Read about it</a></article>`)}</div>
<h2 class="heading">Fixed terms</h2><div class="offers">${plans('fixed').map((p) => h`<article class="offer"><h3>${p.name}</h3><div class="term">${p.months} months</div><p>${p.about}</p><dl><div><dt>Smallest amount</dt><dd>${min(p.minimum)}</dd></div><div><dt>Rate</dt><dd>Published before opening</dd></div></dl><a class="btn plain" href="/fixed-term">How fixed terms work</a></article>`)}</div>
<p class="fine">Amounts are in US dollars. You could lose some or all of your money. Not a bank deposit and not FDIC insured. <a href="/risk">Read the risks</a></p>`, '', h`<a class="btn plain" href="/plan-finder">Find a plan</a>`));
  });
  account.get('/account/loans', (req, res) => res.send(tabs(req, 'Loans', h`${card('Your loans', empty('loan', 'You have no loans', 'Applications are not open yet. When they are, you will see what you owe, the next payment, and the health of the crypto you pledged.'))}
<h2 class="heading">Loan options</h2><div class="offers">${plans('loan').map((p) => h`<article class="offer"><h3>${p.name}</h3><div class="term">${p.months} months</div><p>${p.about}</p><dl><div><dt>Amount</dt><dd>${money(p.min)} to ${money(p.max)}</dd></div><div><dt>Crypto to pledge</dt><dd>${p.security}% of the loan</dd></div><div><dt>Arrangement fee</dt><dd>${setting('loan_fee')}%</dd></div></dl><a class="btn plain" href="/loans/${p.slug}">Read about it</a></article>`)}</div>
<p class="fine">You never pay or pledge anything before a person has approved your loan and both sides have signed. If anyone asks you to, it is not us.</p>`, '', h`<a class="btn plain" href="/loan-health">Test a price fall</a>`)));
  account.get('/account/wallet', (req, res) => {
    const c = req.customer, m = prices(c);
    res.send(tabs(req, 'Wallet', h`${card('', h`<small>Available to use</small><p class="sum">${cash(0, c.currency)}</p><div class="row">${off('down', 'Deposit')}${off('up', 'Withdraw')}</div>${later}`, { cls: 'dark balance' })}
<div class="grid2"><div>${card('Assets', m.coins.length ? h`<div class="scroll"><table><thead><tr><th>Asset</th><th>Price</th><th>You hold</th><th>Value</th></tr></thead><tbody>${m.coins.map((x) => h`<tr><td><b>${x.name}</b> <small>${x.sym}</small></td><td>${cash(x.price * m.rate, m.cur)}</td><td>0 ${x.sym}</td><td>${cash(0, m.cur)}</td></tr>`)}</tbody></table></div>${source(m)}` : h`<p>Prices are not available right now.</p>`)}</div>
<div>${card('History', empty('list', 'No deposits or withdrawals', 'Every movement will be listed here with its date, amount and network.'))}${card('Stay safe', h`<p>Whitmore has no deposit address yet. If someone sends you one in our name, do not use it. <a href="/avoid-scams">How to tell if it is us</a></p>`)}</div></div>`));
  });
  account.get('/account/markets', (req, res) => { const m = prices(req.customer); res.send(tabs(req, 'Markets', h`${card('', chart(m))}${m.coins.length > 0 && card('All prices', watch(m))}`, '', h`<a class="btn plain" href="/markets">Converter</a>`)); });
}
