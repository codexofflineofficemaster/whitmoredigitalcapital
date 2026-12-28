/**
 * Replays four weeks of an invented sales team in a throwaway database, with the clock set back, and compares every report with a separate count.
 * Run: node scripts/replay-sales.js   It prints the reports. It never touches the real database, and nothing leaves the machine.
 * The four weeks run from 5 October to 1 November 2026 in Berlin, so the clocks change once. Things also happen in the days before and after, and in the minutes around midnight: none of these may count.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export const FROM = '2026-10-05', TO = '2026-11-01', ZONE = 'Europe/Berlin';
export async function replay() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wdc-replay-')); Object.assign(process.env, { DATA_DIR: dir, NODE_ENV: 'test', SITE_URL: 'https://replay.example.test', APP_SECRET: 'test-only-secret-not-for-use-outside-unit-tests-123456' });
  const load = (f) => import(`../src/${f}.js`), { all, one, run, now, setSetting, db } = await load('db'); if (!db.location().startsWith(fs.realpathSync(dir))) throw new Error('This is not the throwaway database.');
  const [C, A, O, Q, I, T, G, S, Z, U, R, B, Y, W, M] = await Promise.all(['crm', 'approvals', 'outreach', 'sequences', 'inbox', 'tickets', 'outreach-gate', 'sales-ai', 'sales-reports', 'ai-usage', 'ai-roles', 'ledger', 'sales', 'worktime', 'markets'].map(load)), { tell } = await load('signals');
  // The clock. Everything in the program reads the time from here.
  const Real = Date, began = Real.now(); let clock = 0; const at = (ms) => { clock = Math.max(clock + 1, ms); }; const Fake = class extends Real { constructor(...a) { super(...(a.length ? a : [clock])); } static now() { return clock; } };
  let seed = 7; const chance = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648, pick = (l) => l[Math.floor(chance() * l.length)];
  const book = {}, count = (k, n = 1, ms = clock) => { const d = W.wall(new Real(ms).toISOString(), ZONE).slice(0, 10); (book[d] ||= {})[k] = (book[d][k] || 0) + n; }, waits = [];

  globalThis.Date = Fake;
  try {
    at(Real.parse('2026-10-01T06:00:00Z')); for (const [k, v] of Object.entries({ calls_zone: ZONE, crm_on: '1', outreach_on: '1', mail_on: '1', sales_week_max: '50', sales_quiet: '00:00-00:00', postal_address: '1 Sample Street', anthropic_on: '1', anthropic_key: 'sample', anthropic_model: 'sample-model', anthropic_price_in: '3', anthropic_price_out: '15', job_sales_provider: 'anthropic' })) setSetting(k, v);
    const staff = (name, perms, role = 'admin') => { const id = Number(run('INSERT INTO admins(email,name,role,perms,totp,created) VALUES(?,?,?,?,?,?)', `${name.toLowerCase()}@example.test`, name, role, JSON.stringify(perms), 'x', now()).lastInsertRowid); return { id, name, role, can: (p) => role === 'super' || perms.includes(p) }; };
    const boss = staff('Bea', [], 'super'), ruth = staff('Ruth', ['rules']), rolf = staff('Rolf', ['rules']), team = [staff('Sam', ['sales']), staff('Eve', ['sales'])], mia = staff('Mia', ['sales_manage']); mia.can = (p) => ['sales', 'sales_manage'].includes(p);
    for (const c of ['DE', 'FR']) { run('INSERT INTO licences(country,region,regulator,number,version,services,valid_from,expires,evidence,recorded_by,recorded) VALUES(?,?,?,?,?,?,?,?,?,?,?)', c, '', 'Sample Regulator', `SAMPLE-${c}`, 1, JSON.stringify(Object.keys(M.SERVICES)), '2000-01-01', null, 'https://register.example.test/sample', 1, now()); for (const s of Object.keys(M.SERVICES)) run('INSERT INTO market_services VALUES(?,?,?,?)', c, s, now(), 1); }
    const rule = A.saveRule({ effect: 'allow', product: 'investments', audiences: ['private'], countries: ['DE'], channels: ['email'], consent: '0', lawyer: 'Sample Lawyer', document: 'Memo', from: '2026-01-01', to: '2099-12-31', reason: 'Sample' }, ruth); A.confirmRule(rule.id, rolf); const copy = A.saveCopy({ name: 'Mail', product: 'investments', language: 'en', text: 'Subject: Our plans\n\nHello {{name}}, may we show you how our plans work? Your capital is at risk.' }, ruth).copy; A.reviewCopy(copy.id, true, rolf);
    const camp = Q.saveCampaign({ name: 'Autumn', line: 'investments', audience: 'private', copy0: copy.number, only0: 'always', task_days: '3', rest_days: '90', day_max: '500', max_bounce: '10', max_complaint: '0.3', max_optout: '20' }, mia); Q.setState(Q.getCampaign(camp), 'running', mia);
    // A provider that costs 0.45 cents for each question: 1000 tokens read and 100 written.
    const says = (f) => async (provider, _s, m) => { U.used(provider, 'sample-model', 1000, 100); return typeof f === 'function' ? f(JSON.parse(m[0].content)) : f; };
    R.saveRole('manager', { live: '1', dollars: '100' }, boss); await S.testPrompt(R.livePrompt('manager').id, boss, says((d) => { const s = JSON.stringify(d.messages); return /scared|pressur|pushed/.test(s) ? { action: 'person', why: 'Look after them' } : /not contact me/.test(s) ? { action: 'none', why: 'Stop' } : { action: 'task', title: 'Answer their question', days: 1, why: 'They asked' }; }));

    const then = (ms, f) => waits.push([ms, f]), H = 36e5, DAY = 24 * H, DRAFT = 'Hello, there are four plans, and the page about plans explains each of them in plain words.'; let n = 0;
    const modeAt = () => { const d = W.wall(now(), ZONE).slice(0, 10); return d < '2026-10-12' ? 'manual' : d < '2026-10-26' ? 'assisted' : 'ai'; };
    /** One invented person, from the first email to the end. */
    const lead = (i) => {
      const email = `lead${i}@replay.example`, seller = team[i % 2], id = T.openTicket({ subject: 'Plans', category: 'sales', channel: 'email', email, name: `Lena Lead${i}`, body: 'Which investment plans are there?' }), row = I.rowOf(id), deal = row.deal_id, who = row.person_id; count('leads'); count('asked'); run("UPDATE crm_people SET country='DE' WHERE id=?", who); const born = clock;
      C.transfer(deal, { kind: 'person', id: seller.id }, C.getDeal(deal).owner_rev); const way = i % 10;
      if (way !== 9) then(clock + (20 + Math.floor(chance() * 300)) * 6e4, () => { // Nine of ten get an answer. The tenth waits.
        const mode = modeAt(), kind = pick(['unchanged', 'edited', 'refused']); tell('draft', { ticket: id, body: DRAFT, source: 'ai' }); T.sendReply(one('SELECT * FROM tickets WHERE id=?', id), 'agent', { unchanged: DRAFT, edited: `${DRAFT} Do you have a question?`, refused: 'Good morning! Please call me.' }[kind], seller.id); count(`${mode} ${kind}`); count('answered', 1, born);
      });
      if (way < 6) then(clock + 30 * H, () => { C.move(deal, 'qualified', { admin: seller }); count('qualified'); });
      if (way < 5) then(clock + 50 * H, () => { let s = Math.ceil((clock + 20 * H) / H) * H; while (!C.hostFree(seller.id, new Real(s).toISOString(), 30)) s += H / 2; const m = C.bookMeeting({ person: who, deal, host: seller.id, starts: new Real(s).toISOString(), minutes: 30, topic: 'Plans' }, seller); then(s + H, () => { const ok = way < 4; C.meetingOutcome(m, ok ? 'done' : 'missed', 'x', seller); count(ok ? 'meetings' : 'missed', 1, s); }); });
      if (way < 3) then(clock + 120 * H, () => { const c = Number(run('INSERT INTO customers(email,password,kind,name,country,currency,verified,created) VALUES(?,?,?,?,?,?,1,?)', email, 'x', 'person', `Lena Lead${i}`, 'DE', 'EUR', now()).lastInsertRowid); C.linkAccount(one('SELECT * FROM customers WHERE id=?', c)); for (const sum of ['100', '50']) { const k = randomUUID(), units = B.toAtomic('USDT:tron', sum); B.atomic(() => { const j = B.move('deposit', k, `replay:${k}`, 'USDT:tron', units, [null, 'outside'], [c, 'available']); run('INSERT INTO money_prices(journal_id,usd) VALUES(?,?)', j, '1'); run("INSERT INTO money_deposits(id,customer_id,asset,price_usd,status,credit,credited_atomic,journal_id,created,updated) VALUES(?,?,'USDT:tron',?,'finished','credited',?,?,?,?)", k, c, sum, String(units), j, now(), now()); }); count('dollars', Number(sum)); } Y.countCustomers(); C.syncLeads(); count('customers'); });
      if (way === 5) then(clock + 70 * H, () => { C.move(deal, 'closed', { admin: seller, why: 'No need now' }); count('closed'); });
      if (way === 6) then(clock + 40 * H, () => { T.openTicket({ subject: 'Stop', category: 'sales', channel: 'email', email, name: 'x', body: 'Please stop writing to me.' }); count('optouts'); });
      if (way === 7) then(clock + 33 * H, async () => { const no = Q.enrol(Q.getCampaign(camp), deal, seller); if (no) throw new Error(no); Q.sweep(); const v = Q.waitingFor(seller).find((x) => x.person_id === who); Q.approve(Q.getReview(v.id), seller); await Q.runMail(async (x) => `sim-${x.id}`); count('sent'); });
      if (way === 8) then(clock + 26 * H, () => { run("UPDATE crm_people SET country='FR' WHERE id=?", who); O.prepare({ deal, channel: 'email', copyId: copy.id, actor: { kind: 'person', id: seller.id } }); count('blocked'); });
      if (way === 9) then(clock + 45 * H, async () => { const mode = modeAt(); if (mode === 'manual') return; const kind = mode === 'ai' ? 'alone' : pick(['unchanged', 'edited', 'refused']); await S.proposeFor('manager', deal, `replay ${i}`, says({ action: 'task', title: 'Write to them again', days: 1, why: 'Nobody has answered yet' })); count('questions'); if (mode !== 'ai') { const x = one("SELECT id FROM ai_proposals WHERE key=?", `replay ${i}`); S.decide(x.id, kind !== 'refused', seller, { title: kind === 'edited' ? 'Call them' : '' }); } count(`${mode} ${kind}`); });
    };
    for (let day = Real.parse('2026-10-01T00:00:00Z'); day < Real.parse('2026-11-05T00:00:00Z'); day += DAY) { const working = ![0, 6].includes(new Real(day).getUTCDay()); for (let k = working ? 6 : 2; k > 0; k--) { const i = n++; then(day + Math.floor((5 + chance() * 14) * H), () => lead(i)); } }
    // The minutes around the first and the last midnight.
    for (const [first, off] of [[FROM, -1], [FROM, 1], [W.addDays(TO, 1), -1], [W.addDays(TO, 1), 1]]) { const i = n++; then(Real.parse(W.moment(`${first}T00:00`, ZONE)) + off * 6e4, () => lead(i)); }
    let mode = ''; const end = Real.parse('2026-11-05T12:00:00Z');
    while (waits.length) { waits.sort((a, b) => a[0] - b[0]); const [ms, f] = waits.shift(); if (ms > end) break; at(ms); if (modeAt() !== mode) { mode = modeAt(); G.setMode('company', 'all', mode); } await f(); }
    at(end); await new Promise((r) => { setImmediate(r); }); for (let d = '2026-10-01'; d < '2026-11-05'; d = W.addDays(d, 1)) Z.saveDay(d);
    const p = Z.period(FROM, TO), inside = Object.entries(book).filter(([d]) => d >= FROM && d <= TO).map(([, x]) => x), sum = (k) => inside.reduce((a, x) => a + (x[k] || 0), 0), kept = Z.daysIn(p), days = (k) => Math.round(kept.reduce((a, x) => a + x[k], 0) * 100) / 100;
    const pipe = Z.pipeline(p), fast = Z.speed(p), safe = Z.safety(p), ai = Z.aiAndPeople(p), cash = Z.money(p), row = (name, report, daily = null) => ({ name, counted: Math.round(sum(name) * 100) / 100, report, daily });
    const rows = [row('leads', pipe.totals.leads, days('leads')), row('qualified', pipe.totals.qualified, days('qualified')), row('meetings', pipe.totals.meetings, days('meetings')), row('missed', fast.missed), row('customers', pipe.totals.customers, days('customers')), row('closed', pipe.totals.closed, days('closed')), row('asked', fast.asked, days('asked')), row('answered', fast.answered), row('optouts', safe.optouts, days('optouts')), row('sent', safe.sent, days('sent')), row('blocked', safe.blocked, days('blocked')), row('questions', ai.roles[0]?.asked ?? 0), row('dollars', cash.deposits.reduce((a, x) => a + x.usd, 0)), ...ai.modes.flatMap((m) => ['unchanged', 'edited', 'refused', 'alone'].map((k) => row(`${m.mode} ${k}`, m[k])))];
    return { rows, outside: Object.keys(book).filter((d) => d < FROM || d > TO).length, days: kept.length, people: one('SELECT count(*) n FROM crm_people').n, pipe, fast, ai, cash, forecast: Z.forecast(), minutes: (Real.parse(p.b) - Real.parse(p.a)) / 6e4, took: Real.now() - began, stop: () => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
  } finally { globalThis.Date = Real; }
}
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const r = await replay(); console.log(`${FROM} to ${TO}, ${ZONE}. ${r.people} invented people, ${r.took} ms.`); console.table(r.rows.map((x) => ({ figure: x.name, 'counted beside': x.counted, 'in the report': x.report, 'sum of the days': x.daily ?? '', agrees: x.counted === x.report && (x.daily === null || x.daily === x.report) ? 'yes' : 'NO' }))); r.stop(); process.exit(r.rows.every((x) => x.counted === x.report && (x.daily === null || x.daily === x.report)) ? 0 : 1);
}
