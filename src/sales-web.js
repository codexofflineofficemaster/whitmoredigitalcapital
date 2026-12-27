/** Public pages for booking a call, webinars and reviews, and the page where a customer writes one. */
import { Router } from 'express';
import { h, raw, md, date } from './html.js';
import { page, hero, field, area, select, note, consent, asset } from './views.js';
import { all, setting } from './db.js';
import { limit } from './auth.js';
import { list, crumbs } from './pages.js';
import { humanBox, isHuman, NOT_HUMAN } from './human.js';
import { SITE_URL } from './env.js';
import { sign } from './security.js';
import { card } from './panel.js';
import { isEmail } from './public.js';
import { cleanName } from './sales.js';
import { sourceOf, heardOf, HEARD_OPTIONS } from './sources.js';
import { office, clock, dayName, speak } from './worktime.js';
import { TEXT_ME } from './texts.js';
import { LANGUAGES, routed } from './meeting-hosts.js';
import { COUNTRIES, excluded } from './markets.js';
import { plainName } from './countries.js';
import { hosts, callMinutes, freeTimes, bookCall, moveCall, cancelCall, getCall, callFile, callLink, how as callHow } from './calls.js';
import * as W from './webinars.js';
import { HOLD, reviewsOn, myReview, saveReview, published, score } from './reviews.js';

export const salesPages = Router();
const trap = h`<label class="hp" aria-hidden="true">Leave empty<input name="website" tabindex="-1" autocomplete="off"></label>`;
const zoneBox = raw('<input type="hidden" name="zone" class="zone">');
const script = () => h`<script src="${asset('times.js')}" type="module"></script>`;
/** A time that the browser rewrites in the visitor's own zone. Without JavaScript it shows the office's. */
const moment = (iso) => h`<time datetime="${iso}" data-local>${speak(iso, office())}</time>`;
const says = (req, res, title, text, body = '', code = 200) => res.status(code).set('Cache-Control', 'no-store').send(page(req, { title, index: false, body: h`${hero(title, text)}${body}` }));
const file = (res, name, text) => res.set({ 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}.ics"`, 'Cache-Control': 'no-store' }).send(text);

// ---- Booking a call
const TALK = ['Investment plans', 'Fixed terms', 'Loans', 'An account for a company', 'Working with us as an adviser', 'Something else'];
const LINE = { 'Investment plans': 'investments', 'Fixed terms': 'investments', Loans: 'loans', 'An account for a company': 'company', 'Working with us as an adviser': 'partners', 'Something else': 'education' };
/** What the visitor chose, so that the call goes to someone who handles it. */
const wants = (v) => ({ line: LINE[v.topic], language: Object.hasOwn(LANGUAGES, v.language || '') ? v.language : undefined, country: COUNTRIES.includes(v.country) ? v.country : undefined });
const texting = () => setting('texts_on') === '1' && !!setting('text_reminder');
const PHONE = /^\+?[\d ().-]{7,24}$/;
const digits = (s) => s.replace(/\D/g, '').length;
/** Days with their free times. The script turns this into a day picker in the visitor's own time zone. */
function picker(times, chosen) {
  const zone = office(), days = new Map();
  for (const t of times) { const d = dayName(t, zone); days.set(d, [...(days.get(d) || []), t]); }
  return h`<fieldset id="times" class="times"><legend>Day and time</legend><p class="zone-note">Times are shown in the ${zone.replace(/_/g, ' ')} time zone.</p>${[...days].map(([d, l], i) => h`<details ${raw(i ? '' : 'open')}><summary>${d}</summary><div class="slots">${l.map((t) => h`<label><input type="radio" name="starts" value="${t}" ${raw(t === chosen ? 'checked' : '')}><span>${clock(t, zone)}</span></label>`)}</div></details>`)}</fieldset>`;
}
const promises = () => h`<ul><li>It is free, and you do not need an account.</li><li>It takes about ${callMinutes()} minutes.</li><li>Nobody will ask for a password, a two-step code, a recovery phrase or a payment.</li><li>We explain how things work. We do not give personal financial advice.</li></ul>`;
function bookPage(req, v = {}, msg) {
  const ask = routed(hosts()), sel = { topic: v.topic ?? req.query.topic, language: v.language ?? req.query.language, country: v.country ?? req.query.country ?? req.customer?.country }, chosen = !ask || LINE[sel.topic], times = chosen ? freeTimes(0, ask ? wants(sel) : {}) : [], c = req.customer, needPhone = !setting('calls_link');
  const first = ask && h`<form method="get" action="/book-a-call" class="form"><div class="form cols">${select('What is it about?', 'topic', TALK.map((t) => [t, t]), sel.topic)}${select('Language', 'language', Object.entries(LANGUAGES), sel.language || 'en')}${select('Where you live', 'country', [['', 'Choose'], ...COUNTRIES.map((x) => [x, plainName(x)]).sort((a, b) => a[1].localeCompare(b[1]))], sel.country || '')}</div><button class="btn ${chosen ? 'plain' : ''}">Show the free times</button></form>`;
  return page(req, { title: 'Book a call', desc: 'Choose a time to talk to a person at Whitmore Digital Capital.', schema: [crumbs(['Home', '/'], ['Book a call', '/book-a-call'])], body: h`${hero('Book a call', 'Talk to a person about plans, loans or an account. Choose a time that suits you.')}<section class="wrap band sides"><div>${msg}${first}${!chosen ? '' : !times.length ? h`<h2>No times are open right now</h2><p><a class="btn" href="/contact?topic=sales">Send us a message instead</a></p>` : h`<form method="post" class="form">${picker(times, v.starts)}
<div class="form cols">${field('Your name', 'name', { value: v.name ?? c?.name, attrs: 'autocomplete="name" maxlength="80"' })}${field('Email', 'email', { type: 'email', value: v.email ?? c?.email, attrs: 'autocomplete="email" maxlength="200"' })}${field(needPhone ? 'Phone number we should call' : 'Phone number, in case the link fails', 'phone', { type: 'tel', value: v.phone, optional: !needPhone, hint: 'With the country code, for example +44', attrs: 'autocomplete="tel" maxlength="24"' })}${field('Company', 'company', { value: v.company ?? c?.company, optional: true, hint: 'If the call is about one', attrs: 'autocomplete="organization" maxlength="120"' })}</div>
${ask ? ['topic', 'language', 'country'].map((k) => h`<input type="hidden" name="${k}" value="${sel[k] || ''}">`) : select('What is it about?', 'topic', TALK.map((t) => [t, t]), v.topic)}${texting() && h`<label class="check"><input type="checkbox" name="text" value="1" ${raw(v.text ? 'checked' : '')}> <span>${TEXT_ME}</span></label>`}${select('How did you hear about us?', 'heard', HEARD_OPTIONS, v.heard || '')}${consent(h`I accept the <a href="/terms" target="_blank">terms of use</a> and the <a href="/privacy" target="_blank">privacy notice</a>.`)}${zoneBox}${trap}${humanBox({ req })}<button class="btn">Book the call</button></form>${script()}`}</div>
<aside><h3>Good to know</h3>${promises()}<p><a href="/avoid-scams">How to tell that it is really us</a></p></aside></section>` });
}
list('/book-a-call', 'Book a call', 'Choose a time to talk to a person at Whitmore Digital Capital.', () => h`<p>Choose a day and time on this page. ${setting('calls_link') ? 'The call is by video, and the link comes by email.' : 'We phone you at that time.'} You can move or cancel it with the link in the email.</p>${promises()}`);
salesPages.get('/book-a-call', (req, res) => res.send(bookPage(req)));
salesPages.post('/book-a-call', limit('book', 10, 60), async (req, res) => {
  const b = req.body, bad = (t) => res.status(400).send(bookPage(req, b, note('bad', t)));
  if (b.website) return res.redirect('/book-a-call');
  const name = cleanName(b.name), phone = String(b.phone || '').trim();
  if (!b.starts) return bad('Please choose a time.');
  if (!name || !isEmail(b.email)) return bad('Please give your name and a valid email address.');
  if ((phone || !setting('calls_link')) && (!PHONE.test(phone) || digits(phone) < 7)) return bad('Please give a phone number we can call, with the country code.');
  if (b.country && excluded(b.country)) return bad(`We do not offer our services in ${plainName(b.country)}.`);
  if (!b.agree) return bad('Please tick the box to accept the terms and the privacy notice.');
  if (!(await isHuman(req))) return bad(NOT_HUMAN);
  const mail = b.email.toLowerCase(), r = bookCall({ email: mail, name, company: String(b.company || '').trim().slice(0, 120) || null, phone, topic: TALK.includes(b.topic) ? b.topic : null, starts: String(b.starts), zone: b.zone, src: sourceOf(req), heard: heardOf(b.heard), want: wants(b), textOk: b.text === '1' && texting(), customerId: req.customer?.email === mail ? req.customer.id : null });
  if (r.error) return bad(r.error);
  return says(req, res, 'Your call is booked', '', h`<section class="wrap band"><p class="big-time">${speak(r.call.starts, r.call.zone)}</p><p>${callHow(r.call)}</p><p>The details are on their way to ${r.call.email}. That email also has a link to move or cancel the call.</p><p class="row"><a class="btn" href="${callLink(r.call.id).replace('?', '/calendar?')}">Add it to my calendar</a><a href="/learn">Read a guide while you wait</a></p></section>`);
});
// The signed link in the email is the only way to a booking.
const mine = (req, res, next) => { const c = sign(`call:${req.params.id}`) === req.query.s && getCall(req.params.id); if (!c) return says(req, res, 'This link does not work', 'It may be incomplete, or the booking has been deleted. Contact us and we will help.', '', 404); req.call = c; return next(); };
const callPage = (req, res, msg, code = 200) => {
  const c = req.call, open = c.status === 'booked' && Date.parse(c.starts) > Date.now(), here = callLink(c.id), times = open ? freeTimes(c.id, { line: c.line, language: c.language, country: c.country }).filter((t) => t !== c.starts) : [];
  return says(req, res, open ? 'Your call' : c.status === 'cancelled' ? 'This call is cancelled' : 'This call is over', '', h`<section class="wrap band narrow">${msg}<p class="big-time">${speak(c.starts, c.zone)}</p>${open ? h`<p>${callHow(c)}</p><p class="row"><a class="btn" href="${here.replace('?', '/calendar?')}">Add it to my calendar</a></p><form method="post" action="${here}" class="form"><button class="btn plain" name="do" value="cancel">Cancel the call</button></form>${times.length > 0 && h`<h2>Move it</h2><form method="post" action="${here}" class="form">${picker(times)}${zoneBox}<button class="btn" name="do" value="move">Move the call</button></form>${script()}`}` : h`<p><a class="btn" href="/book-a-call">Book another call</a></p>`}</section>`, code);
};
salesPages.get('/call/:id', limit('call', 60, 10), mine, (req, res) => callPage(req, res));
salesPages.get('/call/:id/calendar', limit('call', 60, 10), mine, (req, res) => file(res, 'whitmore-call', callFile(req.call)));
salesPages.post('/call/:id', limit('call-do', 20, 60), mine, (req, res) => {
  const c = req.call, again = (msg, code) => { req.call = getCall(c.id); return callPage(req, res, msg, code); };
  if (c.status !== 'booked' || Date.parse(c.starts) <= Date.now()) return again(note('bad', 'This call can no longer be changed.'), 400);
  if (req.body.do === 'cancel') { cancelCall(c); return again(note('good', 'The call is cancelled. We have told our team.')); }
  if (!req.body.starts) return again(note('bad', 'Please choose a new time.'), 400);
  return moveCall(c, String(req.body.starts), req.body.zone) ? again(note('good', 'The call has been moved. A new email is on its way.')) : again(note('bad', 'That time has just been taken. Please choose another.'), 400);
});

// ---- Webinars
const row = (w) => h`<article class="session"><div><p class="big-time">${moment(w.starts)}</p><h2><a href="/webinars/${w.slug}">${w.title}</a></h2><p>With ${w.speaker}. About ${w.minutes} minutes.</p></div></article>`;
const listing = () => { const next = W.upcoming(), old = W.past(); return h`<section class="wrap band"><h2>Coming up</h2>${next.length ? next.map(row) : h`<p>Nothing is planned right now. New sessions are announced in the newsletter, which you can join at the foot of this page.</p>`}${old.length > 0 && h`<h2>Earlier sessions</h2><ul class="list">${old.map((w) => h`<li><a href="/webinars/${w.slug}">${w.title}</a><span>${date(w.starts)}${w.video_url && ', recording available'}</span></li>`)}</ul>`}</section>`; };
list('/webinars', 'Webinars', 'Live online sessions about crypto, investing and borrowing. Free, and for education only.', listing);
salesPages.get('/webinars', (req, res) => res.send(page(req, { title: 'Webinars', desc: 'Live online sessions about crypto, investing and borrowing. Free, and for education only.', schema: [crumbs(['Home', '/'], ['Webinars', '/webinars'])], body: h`${hero('Webinars', 'Live sessions where you can ask questions. Free, and for education only.')}${listing()}${script()}` })));
const session = (req, w, v = {}, msg) => {
  const over = W.over(w), off = w.status === 'cancelled', c = req.customer;
  return page(req, { title: w.title, desc: `${w.title}, with ${w.speaker}. A free online session.`, index: !off, schema: off ? [] : [{ '@context': 'https://schema.org', '@type': 'Event', name: w.title, startDate: w.starts, endDate: new Date(Date.parse(w.starts) + w.minutes * 60e3).toISOString(), eventAttendanceMode: 'https://schema.org/OnlineEventAttendanceMode', eventStatus: 'https://schema.org/EventScheduled', location: { '@type': 'VirtualLocation', url: SITE_URL + req.path }, isAccessibleForFree: true, organizer: { '@type': 'Organization', name: setting('company_name'), url: SITE_URL } }],
    body: h`${hero(w.title, `With ${w.speaker}`)}<section class="wrap band sides"><div>${msg}<p class="big-time">${moment(w.starts)}</p>${off && note('bad', 'This session is cancelled.')}<div class="prose">${md(w.about)}</div>${w.video_url && over && h`<p><a class="btn" href="${w.video_url}" rel="noopener" target="_blank">Watch the recording</a></p>`}<p class="fine">Education only, not financial, legal or tax advice.</p>${script()}</div>
<aside>${off || over ? h`<h3>${off ? 'Other sessions' : 'This session is over'}</h3><p><a href="/webinars">See all webinars</a></p>` : h`<h3>Save a place</h3><form method="post" class="form">${field('Your name', 'name', { value: v.name ?? c?.name, attrs: 'autocomplete="name" maxlength="80"' })}${field('Email', 'email', { type: 'email', value: v.email ?? c?.email, attrs: 'autocomplete="email" maxlength="200"' })}<p class="fine">We use these only for this session: the link to join, two reminders and the recording. <a href="/privacy">Privacy notice</a></p>${zoneBox}${trap}${humanBox({ req })}<button class="btn">Save my place</button></form>`}</aside></section>` });
};
// The signed link in the email leads here.
const seat = (req, res, next) => { const s = sign(`seat:${req.params.id}`) === req.query.s && W.getSeat(req.params.id), w = s && W.getWebinar(s.webinar_id); if (!w) return says(req, res, 'This link does not work', 'It may be incomplete. Contact us and we will help.', '', 404); Object.assign(req, { seat: s, webinar: w }); return next(); };
salesPages.get('/webinars/place/:id', limit('seat', 60, 10), seat, (req, res) => {
  const { seat: s, webinar: w } = req, open = !s.gone && w.status === 'open' && !W.over(w);
  says(req, res, w.title, '', h`<section class="wrap band narrow"><p class="big-time">${speak(w.starts, s.zone)}</p>${open ? h`<p>${W.how(w)}</p><p class="row"><a class="btn" href="${W.seatLink(s.id).replace('?', '/calendar?')}">Add it to my calendar</a></p><form method="post" action="${W.seatLink(s.id)}"><button class="btn plain">Give up my place</button></form>` : h`<p>${s.gone ? 'You gave up your place.' : w.status === 'open' ? 'This session is over.' : 'This session is cancelled.'}</p><p><a href="/webinars/${w.slug}">Open the webinar page</a></p>`}</section>`);
});
salesPages.get('/webinars/place/:id/calendar', limit('seat', 60, 10), seat, (req, res) => file(res, 'whitmore-webinar', W.seatFile(req.webinar, req.seat)));
salesPages.post('/webinars/place/:id', limit('seat', 60, 10), seat, (req, res) => { W.leaveSeat(req.seat.id); says(req, res, 'You gave up your place', 'You will get no more emails about this session.'); });
const found = (req, res, next) => { req.webinar = W.bySlug(req.params.slug); return req.webinar ? next() : next('router'); };
salesPages.get('/webinars/:slug', found, (req, res) => res.send(session(req, req.webinar)));
salesPages.post('/webinars/:slug', limit('webinar', 10, 60), limit('webinar-mail', 6, 1440, (r) => `${String(r.body.email).toLowerCase()}`), found, async (req, res) => {
  const b = req.body, w = req.webinar, name = cleanName(b.name), bad = (t) => res.status(400).send(session(req, w, b, note('bad', t)));
  if (b.website) return res.redirect(`/webinars/${w.slug}`);
  if (w.status !== 'open' || W.over(w)) return res.redirect(`/webinars/${w.slug}`);
  if (!name || !isEmail(b.email)) return bad('Please give your name and a valid email address.');
  if (!(await isHuman(req))) return bad(NOT_HUMAN);
  const mail = b.email.toLowerCase();
  W.joinWebinar(w, { email: mail, name, zone: b.zone, src: sourceOf(req), customerId: req.customer?.email === mail ? req.customer.id : null });
  return says(req, res, 'Your place is saved', `We are sending the details to ${mail}.`);
});

// ---- Reviews
const stars = (n) => h`<span class="stars" role="img" aria-label="${n} out of 5">${'★'.repeat(n)}<i>${'★'.repeat(5 - n)}</i></span>`;
const rules = () => h`<h2>How reviews work here</h2><ul><li>Only people with an account and a confirmed email address can write one.</li><li>We never pay for a review, write one ourselves or change the words of one.</li><li>We ask every account holder once, in the same way, whatever they think of us.</li><li>We read each review before it shows. We may hold one back only for a reason on the list below, never because it is bad.</li></ul><h3>Reasons for holding one back</h3><ul>${Object.values(HOLD).map((t) => h`<li>${t}</li>`)}</ul>`;
const reviewList = () => { const s = score(), l = published(); return h`<section class="wrap band"><div class="reviews">${s.n ? h`<div class="score"><b>${s.mean.toFixed(1)}</b><span>out of 5, from ${s.n} ${s.n === 1 ? 'review' : 'reviews'}</span><dl>${s.by.map(([r, n]) => h`<div><dt>${r} ${r === 1 ? 'star' : 'stars'}</dt><dd><progress max="${s.n}" value="${n}">${n}</progress> ${n}</dd></div>`)}</dl></div>` : h`<div><h2>No reviews yet</h2><p>We would rather show an empty page than invent one.</p></div>`}<p class="fine">${s.held} held back${s.waiting ? `, ${s.waiting} waiting to be read` : ''}.</p></div>
${l.map((r) => h`<article class="review">${stars(r.rating)}<p>${r.body.split('\n').map((x, i) => h`${i > 0 && raw('<br>')}${x}`)}</p><small>${r.name}, account holder since ${new Date(r.joined).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}. Written ${date(r.updated)}.</small>${r.reply && h`<div class="answer-back"><b>Reply from Whitmore</b><p>${r.reply}</p></div>`}</article>`)}${reviewsOn() && h`<p><a class="btn" href="/account/review">Write a review</a></p>`}</section><section class="tint"><div class="wrap band prose">${rules()}</div></section>`; };
list('/reviews', 'Reviews', 'What account holders say about Whitmore Digital Capital, good and bad, and how we handle reviews.', () => h`<section>${rules()}</section>`);
salesPages.get('/reviews', (req, res) => res.send(page(req, { title: 'Reviews', desc: 'What account holders say about Whitmore Digital Capital, good and bad, and how we handle reviews.', schema: [crumbs(['Home', '/'], ['Reviews', '/reviews'])], body: h`${hero('Reviews', 'From account holders only. Good and bad.')}${reviewList()}` })));

export function reviewPages(account, tabs) {
  const shortName = (c) => { const p = c.name.trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p.at(-1)[0]}.` : p[0]; };
  const form = (req, res, v, msg, code = 200) => {
    const r = myReview(req.customer.id), at = v || r || {};
    if (!req.customer.verified) return res.send(tabs(req, 'Your review', card('Confirm your email first', h`<p>Only people with a confirmed email address can write a review. Press the link in the email we sent you.</p>`)));
    return res.status(code).send(tabs(req, 'Your review', h`<div class="grid2">${card(r ? 'Change your review' : 'Write a review', h`${r && h`<p>${{ waiting: 'We have your review and will read it soon.', published: 'Your review is on the website.', held: `Your review is not shown. ${HOLD[r.reason]}. You can change it below, or make a complaint if you disagree.` }[r.status]}</p>`}
<form method="post" class="form"><fieldset><legend>Your rating</legend><div class="pick rate">${[[5, 'Very good'], [4, 'Good'], [3, 'Fair'], [2, 'Poor'], [1, 'Very poor']].map(([n, t]) => h`<label><input type="radio" name="rating" value="${n}" required ${raw(Number(at.rating) === n ? 'checked' : '')}>${n}, ${t}</label>`)}</div></fieldset>${area('Your review', 'body', at.body || '', { rows: 7, hint: 'Up to 2,000 characters. Leave out balances, addresses and other private details.' })}${field('Name to show', 'name', { value: at.name || shortName(req.customer), hint: 'A first name is enough', attrs: 'maxlength="40"' })}<div class="row"><button class="btn">${r ? 'Save the change' : 'Send my review'}</button>${r && h`<button class="btn plain" name="do" value="delete" formnovalidate>Delete my review</button>`}</div></form>`)}${card('How reviews work', h`<p>Good and bad reviews are treated the same. We read each one before it shows, and we cannot change your words. <a href="/reviews">See the rules and all reviews</a></p>`)}</div>`, msg));
  };
  account.use('/account/review', (_req, res, next) => (reviewsOn() ? next() : res.redirect('/account')));
  account.get('/account/review', (req, res) => form(req, res));
  account.post('/account/review', limit('review', 10, 60, (r) => r.customer.id), (req, res) => {
    const b = req.body, c = req.customer, rating = Number(b.rating), body = String(b.body || '').replace(/\r/g, '').trim(), name = cleanName(b.name).slice(0, 40);
    if (!c.verified) return form(req, res);
    if (b.do === 'delete') { all('DELETE FROM sales_reviews WHERE customer_id=? RETURNING id', c.id); return form(req, res, null, note('good', 'Your review is deleted.')); }
    if (![1, 2, 3, 4, 5].includes(rating) || body.length < 10 || body.length > 2000 || !name) return form(req, res, b, note('bad', 'Choose a rating, and write between 10 and 2,000 characters.'), 400);
    saveReview(c, { rating, body, name });
    return form(req, res, null, note('good', 'Thank you. We will read it and put it on the website.'));
  });
}
