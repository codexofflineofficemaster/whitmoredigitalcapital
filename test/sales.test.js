import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'wdc-sales-'));
process.env.TRUST_PROXY = '1'; // Each client has its own address, so the limits per visitor do not add up.
const { app } = await import('../src/app.js');
const { db, one, all, run, setSetting, now } = await import('../src/db.js');
const { salesSchema } = await import('../src/sales-schema.js');
const { checkClaims } = await import('../src/claims.js');
const { SERIES } = await import('../src/series-copy.js');
const sec = await import('../src/security.js');
const { invite } = await import('../src/admin.js');
const { flushOutbox } = await import('../src/mail.js');
const { classify } = await import('../src/sources.js');
const { moment, wall, calendar } = await import('../src/worktime.js');
const S = await import('../src/sales.js');
const C = await import('../src/calls.js');
const { sendSeries } = await import('../src/series.js');
const { askForReviews } = await import('../src/reviews.js');
const { remindWebinars } = await import('../src/webinars.js');
const { closeAccount, personalData } = await import('../src/privacy.js');

let server, base, boss, n = 0;
const client = (ua = 'Browser') => {
  const jar = {}, ip = `10.0.0.${++n}`;
  return async (url, body, headers = {}) => {
    const r = await fetch(base + url, { method: body ? 'POST' : 'GET', redirect: 'manual', headers: { accept: 'text/html', 'user-agent': ua, 'x-forwarded-for': ip, cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '), ...(body ? { origin: base } : {}), ...headers }, body: body && new URLSearchParams(body) });
    for (const c of r.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split('='); if (v) jar[k] = v; else delete jar[k]; }
    return { status: r.status, to: r.headers.get('location'), text: await r.text() };
  };
};
async function newAdmin(email, role, perms = []) {
  const c = client(), id = Number(run('INSERT INTO admins(email,name,role,perms,created) VALUES(?,?,?,?,?)', email, 'Admin', role, JSON.stringify(perms), now()).lastInsertRowid), u = new URL(invite(id));
  const secret = (await c(u.pathname + u.search, { password: 'another long phrase' })).text.match(/name="secret" value="([^"]+)"/)[1];
  assert.equal((await c('/admin/enrol', { secret, code: sec.totpNow(sec.unseal(secret)) })).to, '/admin');
  return c;
}
const register = async (c, email, more = {}) => {
  assert.equal((await c('/register', { kind: 'person', name: 'Ana Ruiz', email, country: 'US', currency: 'USD', password: 'a long enough phrase', agree: 'on', ...more })).to, '/account');
  return one('SELECT * FROM customers WHERE email=?', email);
};
const verify = async (c, email) => { const u = new URL(one("SELECT text FROM outbox WHERE recipient=? AND text LIKE '%/verify?t=%' ORDER BY id DESC", email).text.match(/http\S+/)[0]); assert.equal((await c(u.pathname + u.search)).status, 200); };
const mails = (to, like = '%') => all('SELECT * FROM outbox WHERE recipient=? AND subject LIKE ? ORDER BY id', to, like);
const ago = (days) => new Date(Date.now() - days * 864e5).toISOString();
const mailOn = () => { setSetting('smtp_host', 'smtp.example.com'); setSetting('smtp_from', 'Whitmore <w@example.com>'); setSetting('postal_address', 'PO Box 1'); setSetting('alert_email', 'team@example.com'); };
const booking = (starts, more = {}) => ({ starts, name: 'Ana Ruiz', email: 'ana@example.com', phone: '+44 20 7946 0000', topic: 'Loans', zone: 'Asia/Tokyo', agree: 'on', ...more });

before(async () => { server = app.listen(0); await new Promise((r) => server.once('listening', r)); base = `http://localhost:${server.address().port}`; boss = await newAdmin('boss@example.com', 'super'); mailOn(); });
after(() => server.close());

test('starting emails pass the wording check, and setup can run again without bringing deleted ones back', () => {
  for (const s of Object.values(SERIES)) for (const x of s.steps) assert.deepEqual(checkClaims(x.subject, x.body), [], x.subject);
  for (const x of Object.values(SERIES).flatMap((s) => s.steps)) for (const [, slug] of x.body.matchAll(/\/learn\/([\w-]+)/g)) assert.ok(one('SELECT 1 FROM articles WHERE slug=?', slug), slug);
  const count = () => one('SELECT count(*) n FROM sales_steps').n, was = count(), gone = one('SELECT * FROM sales_steps LIMIT 1');
  run('DELETE FROM sales_steps WHERE id=?', gone.id); salesSchema(db); assert.equal(count(), was - 1);
  run('INSERT INTO sales_steps VALUES(?,?,?,?,?,?)', gone.id, gone.series, gone.wait, gone.subject, gone.body, gone.pos);
});
test('channels are recognised from links and websites', () => {
  const is = (q, ref) => classify(q, ref).channel;
  assert.equal(is({}, 'https://www.google.co.uk/'), 'search'); assert.equal(is({}, 'https://gemini.google.com/'), 'ai'); assert.equal(is({}, 'https://chatgpt.com/'), 'ai');
  assert.equal(is({ gclid: 'x' }), 'google_ads'); assert.equal(is({ utm_source: 'google', utm_medium: 'cpc' }), 'google_ads'); assert.equal(is({ utm_source: 'facebook', utm_medium: 'paid_social' }), 'meta_ads');
  assert.equal(is({ utm_source: 'partner', utm_medium: 'partner' }), 'partner'); assert.equal(is({}, 'https://t.co/abc'), 'social'); assert.equal(is({}, 'https://notgoogle.com.evil.example/'), 'referral'); assert.equal(is({}, 'https://not-x.com/'), 'referral');
  assert.equal(is({}), 'direct'); assert.equal(is({ utm_source: ['a', 'b'] }), 'direct'); assert.equal(classify({ utm_medium: 'email', utm_campaign: '<b>"x' }).campaign, 'bx');
});
test('office times survive clock changes', () => {
  assert.equal(moment('2027-01-05T09:00', 'America/New_York'), '2027-01-05T14:00:00.000Z'); assert.equal(moment('2027-07-05T09:00', 'America/New_York'), '2027-07-05T13:00:00.000Z');
  assert.equal(moment('2027-03-14T02:30', 'America/New_York'), null, 'a time that does not exist'); assert.equal(moment('2027-13-01T09:00', 'UTC'), null); assert.equal(wall('2027-01-05T14:00:00Z', 'Asia/Kolkata'), '2027-01-05T19:30');
  const ics = calendar({ id: 'x', starts: '2027-01-05T14:00:00.000Z', minutes: 30, title: 'A, b', text: 'é'.repeat(200), url: 'u' });
  assert.match(ics, /DTSTART:20270105T140000Z\r\nDTEND:20270105T143000Z/); assert.ok(ics.split('\r\n').every((l) => Buffer.byteLength(l) <= 75));
});
test('a visit is counted once, keeps nothing on the device, and follows the person to an enquiry and an account', async () => {
  const c = client(), day = now().slice(0, 10), visits = (ch) => one('SELECT sum(n) n FROM sales_visits WHERE day=? AND channel=?', day, ch).n || 0, was = visits('partner');
  const r = await fetch(`${base}/loans?utm_source=partner&utm_medium=partner&utm_campaign=acme`, { headers: { accept: 'text/html', 'user-agent': 'Browser', 'x-forwarded-for': `10.0.0.${n}` } });
  assert.deepEqual(r.headers.getSetCookie(), []); await c('/fees'); await c('/', null, { referer: 'https://www.google.com/' }); assert.equal(visits('partner'), was + 1);
  const total = one('SELECT sum(n) n FROM sales_visits').n; await client('Googlebot/2.1')('/'); await boss('/'); assert.equal(one('SELECT sum(n) n FROM sales_visits').n, total, 'robots and the team are not counted');
  assert.equal((await c('/contact', { name: 'Ana [win](http://evil.example) Ruiz', email: 'Lead@example.com', topic: 'sales', message: 'How do loans work?', agree: 'on' })).status, 200);
  const l = one("SELECT * FROM sales_leads WHERE email='lead@example.com'"); assert.deepEqual([l.channel, l.campaign, l.stage, l.name.includes('evil')], ['partner', 'acme', 'new', false]);
  assert.equal(one('SELECT count(*) n FROM sales_tasks WHERE lead_id=? AND done IS NULL', l.id).n, 1);
  await c('/contact', { name: 'Ana', email: 'lead@example.com', topic: 'sales', message: 'Again', agree: 'on' }); assert.equal(one("SELECT count(*) n FROM sales_touches WHERE kind='enquiry' AND lead_id=?", l.id).n, 1, 'one person is one enquiry');
  await client()('/contact', { name: 'B', email: 'help@example.com', topic: 'support', message: 'Hi', agree: 'on' }); assert.equal(one("SELECT 1 FROM sales_leads WHERE email='help@example.com'"), undefined);
  // The account opens on another device, with no source, and still counts for the partner.
  const d = client(), cust = await register(d, 'lead@example.com', { heard: 'friend' }); assert.deepEqual({ ...one("SELECT channel,campaign,heard FROM sales_touches WHERE kind='account' AND customer_id=?", cust.id) }, { channel: 'partner', campaign: 'acme', heard: 'friend' });
  assert.equal(S.getLead(l.id).stage, 'new', 'not linked before the address is confirmed'); await verify(d, 'lead@example.com'); assert.deepEqual([S.getLead(l.id).stage, S.getLead(l.id).customer_id], ['account', cust.id]);
  assert.equal(S.becameCustomer({ customerId: cust.id }), true); assert.equal(S.becameCustomer({ customerId: cust.id }), false); assert.equal(S.becameCustomer({ leadId: l.id }), false); assert.equal(S.getLead(l.id).stage, 'customer');
  assert.equal((await boss('/admin/channels', { month: now().slice(0, 7), channel: 'partner', amount: '$1,500' })).to, '/admin/channels?ok=1');
  assert.match((await boss('/admin/channels?for=now')).text, /<td>Partners<\/td><td>1<\/td>.*?\$1,500\.00/); assert.match((await boss('/admin/channels?kind=google_ads&page=/loans&name=january')).text, /loans\?utm_source=google&amp;utm_medium=cpc&amp;utm_campaign=january/);
});
test('booking, moving and cancelling a call', async () => {
  const free = C.freeTimes(), t = free[0]; assert.ok(free.length > 20); assert.ok(Date.parse(t) > Date.now() + 23.9 * 36e5);
  assert.ok(free.every((x) => { const w = wall(x, 'America/New_York'); return w.slice(11) >= '09:00' && w.slice(11) <= '16:30' && ![0, 6].includes(new Date(`${w}Z`).getUTCDay()); }));
  const c = client(); assert.equal((await c('/book-a-call')).status, 200);
  for (const bad of [{ starts: '' }, { starts: '2020-01-01T00:00:00.000Z' }, { phone: '12' }, { agree: '' }, { email: 'x' }]) assert.equal((await c('/book-a-call', booking(t, bad))).status, 400, JSON.stringify(bad));
  const both = await Promise.all([client()('/book-a-call', booking(t)), client()('/book-a-call', booking(t, { email: 'late@example.com' }))]); assert.deepEqual(both.map((r) => r.status).sort(), [200, 400], 'one time goes to one person');
  const call = one("SELECT c.*,l.email FROM sales_calls c JOIN sales_leads l ON l.id=c.lead_id WHERE c.status='booked'"), to = call.email, mail = mails(to, 'Your call on%')[0], u = new URL(mail.text.match(/http\S+\/call\/\S+/)[0]);
  assert.match(mail.text, /Asia\/Tokyo/); assert.match(mail.text, /We will call you on \+44/); assert.ok(!C.freeTimes().includes(t)); assert.equal(mails('team@example.com', 'A call was booked').length, 1);
  assert.equal((await c(u.pathname + '?s=wrong')).status, 404); assert.equal((await c(u.pathname + u.search)).status, 200); assert.match((await c(`${u.pathname}/calendar${u.search}`)).text, /BEGIN:VCALENDAR[\s\S]*STATUS:CONFIRMED/);
  assert.equal((await c(u.pathname + u.search, { do: 'move', starts: free[3], zone: 'nonsense' })).status, 200); const moved = one('SELECT * FROM sales_calls WHERE id=?', call.id); assert.deepEqual([moved.starts, moved.zone, moved.moves], [free[3], 'Asia/Tokyo', 1]); assert.ok(C.freeTimes().includes(t));
  const far = free.at(-1); assert.equal((await client()('/book-a-call', booking(far, { email: to }))).status, 200); assert.equal((await client()('/book-a-call', booking(free.at(-2), { email: to }))).status, 400, 'two at most');
  // Reminders: the day before, then the hour before, each once.
  const reminders = () => mails(to, 'Reminder:%').length, id = one('SELECT id FROM sales_calls WHERE starts=?', far).id, set = (h) => run('UPDATE sales_calls SET starts=? WHERE id=?', new Date(Date.now() + h * 36e5).toISOString(), id);
  C.remindCalls(); assert.equal(reminders(), 0); set(23); C.remindCalls(); C.remindCalls(); assert.equal(reminders(), 1); set(0.5); C.remindCalls(); C.remindCalls(); assert.equal(reminders(), 2);
  set(-1); assert.match((await boss('/admin/calls')).text, /How did these go/); await boss(`/admin/calls/${id}`, { do: 'done' }); assert.equal(one('SELECT status FROM sales_calls WHERE id=?', id).status, 'done');
  assert.equal((await c(u.pathname + u.search, { do: 'cancel' })).status, 200); assert.equal((await c(u.pathname + u.search, { do: 'move', starts: t })).status, 400); assert.equal(S.getLead(call.lead_id).stage, 'talking'); assert.equal(mails('team@example.com', 'A call was cancelled').length, 1);
});
test('call hours are checked, and closing the booking closes it', async () => {
  const good = { calls_on: '1', calls_zone: 'Europe/London', calls_minutes: '60', calls_notice: '0', calls_ahead: '7', calls_off: '', calls_link: '', sales_follow_days: '2', from3: '10:00', to3: '12:00' };
  for (const bad of [{ to3: '09:00' }, { calls_zone: 'Mars/Base' }, { calls_off: 'tomorrow' }, { calls_link: 'http://x.example' }, { calls_minutes: '5' }]) assert.equal((await boss('/admin/calls', { ...good, ...bad })).status, 400, JSON.stringify(bad));
  assert.equal((await boss('/admin/calls', good)).to, '/admin/calls?ok=1'); assert.ok(C.freeTimes().length <= 4 && C.freeTimes().every((t) => ['10:00', '11:00'].includes(wall(t, 'Europe/London').slice(11))));
  const free = C.freeTimes()[0]; await boss('/admin/calls', { ...good, calls_on: '0' }); assert.match((await client()('/book-a-call')).text, /No times are open/); assert.equal((await client()('/book-a-call', booking(free, { email: 'z@example.com' }))).status, 400);
  await boss('/admin/calls', { ...good, calls_zone: 'America/New_York' });
});
test('enquiries: notes, follow-ups, stages, and who may see them', async () => {
  const helper = await newAdmin('h@example.com', 'admin', ['tickets']); for (const p of ['sales', 'calls', 'webinars', 'reviews', 'channels', 'series']) { assert.equal((await helper(`/admin/${p}`)).status, 403, p); assert.equal((await boss(`/admin/${p}`)).status, 200, p); }
  const at = (await boss('/admin/sales', { name: 'Kim', email: 'kim@example.com', kind: 'company', channel: 'referral', interest: 'Treasury' })).to, id = Number(at.split('/').pop()), t = one('SELECT * FROM sales_tasks WHERE lead_id=?', id);
  assert.match((await boss(`/admin/write?lead=${id}`)).text, /value="kim@example\.com"/);
  await boss(at, { do: 'note', body: '<script>x</script> met in March' }); assert.match((await boss(at)).text, /&lt;script&gt;x/); assert.equal((await boss(at, { do: 'task', title: 'Call back', due: '' })).status, 400); await boss(at, { do: 'task', title: 'Call back', due: '2020-02-03' });
  const got = () => mails('team@example.com', '%follow-up%').length, was = got(); run('UPDATE sales_tasks SET due=? WHERE id=?', ago(1), t.id); S.remindTeam(); S.remindTeam(); assert.equal(got(), was + 1, 'one email for all, once'); assert.doesNotMatch(mails('team@example.com', '%follow-up%').at(-1).text, /Kim/);
  assert.match((await boss('/admin')).text, /Call back/); assert.equal((await boss(`/admin/sales/tasks/${t.id}`, { back: 'https://evil.example' })).to, '/admin/sales'); assert.ok(one('SELECT done FROM sales_tasks WHERE id=?', t.id).done);
  await boss(at, { do: 'save', stage: 'customer', kind: 'company', owner: '', company: 'Kim Ltd' }); await boss(at, { do: 'save', stage: 'talking', kind: 'company', owner: '' }); await boss(at, { do: 'save', stage: 'customer', kind: 'company', owner: '' }); assert.equal(one("SELECT count(*) n FROM sales_touches WHERE kind='customer' AND lead_id=?", id).n, 1);
  await boss(at, { do: 'save', stage: 'closed', kind: 'company', owner: '' }); assert.equal(one('SELECT count(*) n FROM sales_tasks WHERE lead_id=? AND done IS NULL', id).n, 0);
  assert.equal((await boss(at, { do: 'delete' })).status, 400); assert.equal((await boss(at, { do: 'delete', sure: 'on' })).to, '/admin/sales?gone=1'); assert.equal(one('SELECT count(*) n FROM sales_events WHERE lead_id=?', id).n, 0); assert.match((await boss('/admin/sales/export')).text, /lead@example\.com/);
});
test('email series: in order, in time, and never after someone leaves', async () => {
  const c = client(), e = 'series@example.com', due = (series) => run('UPDATE sales_runs SET next_at=? WHERE email=? AND series=?', ago(0.01), e, series), got = () => all("SELECT * FROM outbox WHERE recipient=? AND kind='series' ORDER BY id", e);
  await c('/newsletter', { email: e, agree: 'on' }); const u = new URL(mails(e)[0].text.match(/http\S+/)[0]); await c(u.pathname + u.search); assert.equal(one('SELECT 1 FROM sales_runs WHERE email=?', e), undefined); await c(u.pathname + u.search, {}); await c(u.pathname + u.search, {});
  assert.equal(one("SELECT count(*) n FROM sales_touches WHERE kind='newsletter'").n, 1); assert.equal((await c(`${u.pathname}${u.search.replace(/c=\w+/, 'c=partner')}`)).status, 400);
  setSetting('postal_address', ''); sendSeries(); assert.equal(got().length, 0, 'waits for the postal address'); setSetting('postal_address', 'PO Box 1');
  sendSeries(); sendSeries(); assert.equal(got().length, 1); assert.match(got()[0].text, /^Hello,\n[\s\S]*not open for investments[\s\S]*PO Box 1[\s\S]*Unsubscribe: http/); assert.match(got()[0].headers, /One-Click/);
  due('newsletter'); sendSeries(); assert.equal(got().length, 2);
  // Welcomed as a reader already, so opening an account does not start a second welcome.
  const d = await register(c, e); await verify(c, e); assert.equal(one("SELECT count(*) n FROM sales_runs WHERE email=?", e).n, 1); assert.ok(d);
  // Leaving stops what is queued and what is still to come.
  const leave = new URL(got()[1].text.match(/Unsubscribe: (http\S+)/)[1]); await c(leave.pathname + leave.search, {}); const sent = []; run("UPDATE outbox SET status='skipped' WHERE status='queued' AND recipient<>?", e);
  await flushOutbox({ sendMail: async (m) => { sent.push(m); } }); assert.ok(!sent.some((m) => /Three guides|Welcome/.test(m.subject))); assert.equal(got()[1].status, 'skipped'); due('newsletter'); sendSeries(); assert.equal(got().length, 2); assert.match(one('SELECT why FROM sales_runs WHERE email=?', e).why, /unsubscribed/);
  // An enquiry stops being followed up once a call is booked, and old ones are dropped.
  const runOf = (m) => one("SELECT * FROM sales_runs WHERE series='enquiry' AND email=?", m), ask = (m) => client()('/contact', { name: 'Bo', email: m, topic: 'sales', message: 'x', agree: 'on' });
  await ask('bo@example.com'); await ask('old@example.com'); await ask('go@example.com'); assert.equal((await client()('/book-a-call', booking(C.freeTimes()[0], { email: 'bo@example.com' }))).status, 200);
  for (const [m, d2] of [['bo', 0.01], ['old', 20], ['go', 0.01]]) run("UPDATE sales_runs SET next_at=? WHERE email=?", ago(d2), `${m}@example.com`); sendSeries();
  assert.deepEqual(['bo', 'old', 'go'].map((m) => runOf(`${m}@example.com`).status), ['stopped', 'stopped', 'active']); assert.equal(mails('go@example.com', 'Did we answer%').length, 1);
});
test('email series can be changed, and false claims are refused', async () => {
  const x = one("SELECT * FROM sales_steps WHERE series='account' ORDER BY pos LIMIT 1"), form = { series: 'account', id: x.id, wait: '1', subject: 'New subject', body: 'Hello {{name}}' };
  assert.equal((await boss('/admin/series', { ...form, do: 'save', body: 'Guaranteed returns.' })).status, 400); assert.equal((await boss('/admin/series', { ...form, do: 'save' })).to, '/admin/series?ok=1'); assert.match((await boss(`/admin/series/${x.id}/preview`)).text, /Hello Alex/);
  await boss('/admin/series', { series: 'account', do: 'off' }); const c = client(); await register(c, 'quiet@example.com'); await verify(c, 'quiet@example.com'); assert.equal(one("SELECT 1 FROM sales_runs WHERE email='quiet@example.com'"), undefined); await boss('/admin/series', { series: 'account', do: 'on' });
});
test('webinars: places, private link, reminders, changes and the recording', async () => {
  const local = (h) => wall(Date.now() + h * 36e5, 'America/New_York'), form = { title: 'Crypto loans explained', speaker: 'Jo Hill, head of lending', about: '## Plan\n\nHow loans work.', minutes: '45', starts: local(72), join_url: 'https://meet.example.com/secret', video_url: '', do: 'open' };
  assert.equal((await boss('/admin/webinars/new', { ...form, about: 'Risk-free gains.' })).status, 400); assert.equal((await boss('/admin/webinars/new', { ...form, starts: local(-5) })).status, 400); assert.equal((await boss('/admin/webinars/new', { ...form, join_url: 'javascript:x' })).status, 400);
  const at = (await boss('/admin/webinars/new', form)).to.split('?')[0], id = Number(at.split('/').pop()), page = '/webinars/crypto-loans-explained', c = client(), e = 'w@example.com';
  assert.match((await c('/webinars')).text, /Crypto loans explained/); assert.doesNotMatch((await c(page)).text, /secret/); assert.equal((await c('/webinars/none')).status, 404);
  assert.equal((await c(page, { name: 'Wu', email: e, zone: 'Asia/Tokyo' })).status, 200); await c(page, { name: 'Wu', email: e }); assert.equal(one('SELECT count(*) n FROM sales_seats').n, 1); assert.match(mails(e, 'Your place%')[0].text, /secret/);
  await boss(at, { ...form, do: 'save' }); assert.equal(mails(e, 'New time%').length, 0); await boss(at, { ...form, starts: local(96), do: 'save' }); assert.equal(mails(e, 'New time%').length, 1); assert.match(mails(e, 'New time%')[0].text, /Asia\/Tokyo/);
  const set = (h) => run('UPDATE sales_webinars SET starts=? WHERE id=?', new Date(Date.now() + h * 36e5).toISOString(), id), rem = () => mails(e, 'Reminder: Crypto%').length; remindWebinars(); assert.equal(rem(), 0); set(20); remindWebinars(); remindWebinars(); assert.equal(rem(), 1); set(0.5); remindWebinars(); remindWebinars(); assert.equal(rem(), 2);
  set(-2); run("UPDATE sales_webinars SET video_url='https://video.example.com/1' WHERE id=?", id); assert.match((await c(page)).text, /Watch the recording/); await boss(`${at}/do`, { do: 'video' }); await boss(`${at}/do`, { do: 'video' }); assert.equal(mails(e, 'The recording%').length, 1);
  set(50); const u = new URL(mails(e, 'Your place%')[0].text.match(/http\S+place\S+/)[0]); await c(u.pathname + u.search, {}); await boss(`${at}/do`, { do: 'cancel', sure: 'on' }); assert.equal(mails(e, 'Cancelled%').length, 0, 'they had given up their place'); assert.match((await c(page)).text, /session is cancelled/);
});
test('reviews: only real account holders, never rewritten, and a bad one cannot be hidden without a public reason', async () => {
  const c = client(), e = 'rev@example.com', cust = await register(c, e), good = { rating: '1', body: 'Support took a week to answer <b>me</b>.', name: 'Ana R.' }, mine = () => one('SELECT * FROM sales_reviews WHERE customer_id=?', cust.id);
  await c('/account/review', good); assert.equal(mine(), undefined, 'needs a confirmed address'); await verify(c, e); assert.equal((await client()('/account/review')).to, '/login');
  assert.equal((await c('/account/review', { ...good, rating: '6' })).status, 400); assert.equal((await c('/account/review', good)).status, 200); assert.doesNotMatch((await client()('/reviews')).text, /took a week/);
  const at = `/admin/reviews/${mine().id}`, seen = mine().updated; assert.equal((await boss(at, { do: 'hold', seen, reason: '' })).status, 400); assert.equal((await boss(at, { do: 'hold', seen, reason: 'abuse' })).to, '/admin/reviews?ok=1'); assert.match((await client()('/reviews')).text, /1 held back/); assert.match((await c('/account/review')).text, /abusive or threatening/);
  await boss(at, { do: 'publish', seen, reply: 'We are sorry.', body: 'Perfect!', rating: '5' }); const page = (await client()('/reviews')).text; assert.match(page, /took a week to answer &lt;b&gt;me/); assert.match(page, /<b>1\.0<\/b>/); assert.match(page, /We are sorry/);
  await new Promise((r) => setTimeout(r, 5)); await c('/account/review', { ...good, rating: '4' }); assert.equal(mine().status, 'waiting'); assert.equal((await boss(at, { do: 'publish', seen })).status, 400, 'the text changed after the page was opened');
  // Everyone is asked once, except people who left or already wrote one.
  const other = await register(client(), 'ask@example.com'); run('UPDATE customers SET verified=1'); run('UPDATE customers SET created=? WHERE id IN (?,?)', ago(40), other.id, cust.id); askForReviews(); askForReviews(); assert.equal(mails('ask@example.com', 'How has it%').length, 1); assert.equal(mails(e, 'How has it%').length, 0);
});
test('a first real deposit counts the customer once, and one that was not credited does not', async () => {
  const c = await register(client(), 'paid@example.com'), count = () => one("SELECT count(*) n FROM sales_touches WHERE kind='customer' AND customer_id=?", c.id).n;
  S.leadFrom({ email: c.email, name: c.name, customerId: c.id, event: 'Asked' });
  const deposit = (id, credit) => run("INSERT INTO money_deposits(id,customer_id,asset,price_usd,status,credit,created,updated) VALUES(?,?,'BTC:bitcoin','1','finished',?,?,?)", id, c.id, credit, now(), now());
  deposit('d1', 'review'); S.countCustomers(); assert.equal(count(), 0);
  deposit('d2', 'credited'); deposit('d3', 'credited'); S.countCustomers(); S.countCustomers(); assert.equal(count(), 1); assert.equal(one('SELECT stage FROM sales_leads WHERE email=?', c.email).stage, 'customer');
});
test('a copy of someone’s information includes sales, and closing the account removes it', () => {
  const c = one("SELECT * FROM customers WHERE email='lead@example.com'"), d = personalData(c.id); assert.equal(d.sales.enquiry.came_from, 'partner'); const before = one("SELECT count(*) n FROM sales_touches WHERE channel='partner'").n;
  closeAccount(c.id); assert.equal(one("SELECT 1 FROM sales_leads WHERE email='lead@example.com'"), undefined); assert.equal(one("SELECT 1 FROM sales_runs WHERE email='lead@example.com'"), undefined);
  assert.equal(one("SELECT count(*) n FROM sales_touches WHERE channel='partner'").n, before, 'totals stay'); assert.equal(one('SELECT 1 FROM sales_touches WHERE customer_id=?', c.id), undefined);
});
