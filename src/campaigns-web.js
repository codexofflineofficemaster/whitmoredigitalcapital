/** Admin pages for email follow-up: the approval list, campaigns with their health, and the email service. */
import { h, raw, when, date } from './html.js';
import { field, area, select, note } from './views.js';
import { all, one, setting, setSetting, audit } from './db.js';
import { need } from './auth.js';
import { card } from './panel.js';
import { SITE_URL } from './env.js';
import { PRODUCTS, AUDIENCES, productName, copyBlocks, getCopy } from './approvals.js';
import { getItem } from './outreach.js';
import { INBOX_COUNT } from './inbox.js';
import { tabs, trying } from './inbox-web.js';
import { SERVICES, service, mailMissing, badSender, checkDomain, lastCheck, readLetter, letterProblem, fill } from './sales-mail.js';
import * as C from './crm.js';
import * as Q from './sequences.js';

const fail = (m, status = 400) => { throw Object.assign(new Error(m), { status }); };
/** For My day: what waits in the inbox and on the approval list. */
export const inboxCard = (a) => { const n = one(INBOX_COUNT['/admin/inbox']).n, m = Q.waitingFor(a).length; return card('Inbox', h`<ul class="trail-log"><li><a href="/admin/inbox">${n === 1 ? '1 conversation waits' : `${n} conversations wait`} for an answer</a></li><li><a href="/admin/inbox/approve">${m === 1 ? '1 email waits' : `${m} emails wait`} for approval</a></li></ul>`); };

export function campaignsAdmin(admin, { show, table }) {
  const may = need('sales'), manager = need('sales_manage'), boss = need('super');
  const off = () => setting('mail_on') !== '1' && h`<p class="note">Email follow-up is off, so nothing is sent. It turns on with Go live. ${mailMissing()}</p>`;

  // ---- The approval list
  const approve = (req, msg) => {
    Q.sweep(); const list = Q.waitingFor(req.admin), a = req.admin;
    return show(req, 'Approve emails', h`${tabs('/admin/inbox/approve')}${off()}<p>Every sales email waits here until a person has read it. Only the one who handles the deal can approve it.</p>${list.length ? list.map((v) => {
      const p = C.getPerson(v.person_id), d = C.getDeal(v.deal_id), c = getCopy(v.copy_id), l = readLetter(c.text), unsure = v.state === 'approved', bad = unsure ? [] : Q.checks(v, a), form = (body) => h`<form method="post" action="/admin/inbox/approve/${v.id}" class="bar">${body}</form>`;
      return card(`${p.name}, step ${v.pos} of ${v.campaign}`, h`<div class="grid2"><div><p><b>${fill(l?.subject || '', p)}</b></p><p class="said">${fill(l?.body || c.text, p)}</p><p class="fine">The email also says that it is an advertisement, why they receive it, our postal address, and how to leave.</p></div>
<div><dl class="facts"><div><dt>Who</dt><dd><a href="/admin/crm/people/${p.id}">${p.name}</a>, ${AUDIENCES[p.audience].toLowerCase()}</dd></div><div><dt>Why</dt><dd>${productName(d.line)}. ${d.interest || 'No question noted'}</dd></div><div><dt>Came from</dt><dd>${p.source}</dd></div><div><dt>Approved text</dt><dd>${c.name}, version ${c.version}</dd></div></dl>
${unsure ? h`<div class="note warn"><p><b>Nobody knows whether this email arrived.</b> ${getItem(v.item_id)?.why || ''} Look in the email service before you choose.</p></div>${form(h`<button class="btn small" name="do" value="arrived">It arrived</button><button class="btn small plain" name="do" value="again">It did not. Prepare it again</button>`)}`
      : h`${bad.length ? h`<div class="note warn"><p><b>This may not be sent yet.</b></p><ul>${bad.map((x) => h`<li>${x}</li>`)}</ul></div>` : h`<p class="note good">Every check says yes. They are asked again just before sending.</p>`}${form(h`${!bad.length && h`<button class="btn small" name="do" value="approve">Approve and send</button>`}<button class="btn small plain" name="do" value="skip">Skip this step</button><button class="btn small plain" name="do" value="stop">Stop for this person</button>`)}
<details class="edit"><summary>Change the words</summary><form method="post" action="/admin/inbox/approve/${v.id}" class="form"><input type="hidden" name="do" value="edit">${area('Text for this person only', 'text', c.text, { rows: 8 })}<button class="btn small">Save for review</button><p class="fine">Someone else approves changed words under Sales wording before they can leave.</p></form></details>`}</div></div>`);
    }) : h`<p class="empty">Nothing waits for you.</p>`}`, msg, h``);
  };
  admin.get('/inbox/approve', may, (req, res) => res.send(approve(req)));
  admin.post('/inbox/approve/:id', may, trying(approve, (req) => {
    const v = Q.getReview(req.params.id), a = req.admin, b = req.body; if (!v || !one(`SELECT 1 FROM crm_deals d WHERE d.id=? AND ${C.seesDeal(a)}`, v.deal_id)) fail('This message is gone.', 404);
    if (b.do === 'approve') Q.approve(v, a); else if (b.do === 'skip') Q.skip(v, a); else if (b.do === 'edit') Q.edit(v, b.text, a); else if (b.do === 'arrived' || b.do === 'again') Q.decide(v, b.do, a);
    else if (b.do === 'stop') Q.stopRun(one('SELECT * FROM campaign_people WHERE id=?', v.run_id), `${a.name} stopped it.`); else fail('Nothing was changed.');
    return '/admin/inbox/approve?ok=1';
  }));

  // ---- Campaigns
  const pct = (n, of) => (of ? `${n} (${((n / of) * 100).toFixed(n && n / of < 0.01 ? 2 : 1)}%)` : String(n));
  const campaigns = (req, msg) => {
    Q.sweep(); const list = all('SELECT c.*,(SELECT count(*) FROM campaign_people WHERE campaign_id=c.id) people FROM campaigns c ORDER BY c.id DESC LIMIT 200');
    return show(req, 'Email campaigns', h`${tabs('/admin/inbox/campaigns')}${off()}${table(['Campaign', 'Product', 'State', 'People', 'Sent', 'Bounced', 'Spam reports', 'Opted out'], list.map((c) => { const x = Q.health(c); return [h`<a href="/admin/inbox/campaigns/${c.id}">${c.name}</a>${c.cold ? h`<br><small>Cold email</small>` : ''}`, `${productName(c.line)}, ${AUDIENCES[c.audience].toLowerCase()}`, Q.CSTATES[c.state], String(c.people), String(x.sent), pct(x.bounced, x.sent), pct(x.complained, x.sent), pct(x.optout, x.sent)]; }), 'No campaigns yet.')}`, msg, C.isManager(req.admin) ? h`<a class="btn" href="/admin/inbox/campaigns/new">New campaign</a>` : h``);
  };
  const form = (req, c, v) => {
    const texts = copyBlocks().filter((x) => x.state === 'approved' && !letterProblem(x.text)), list = c ? Q.steps(c.id) : [], at = (k, d) => v?.[k] ?? c?.[k] ?? d;
    return h`<form method="post" action="/admin/inbox/campaigns/${c?.id || 'new'}" class="form"><input type="hidden" name="do" value="save"><div class="form cols">${field('Name', 'name', { value: at('name', ''), attrs: 'maxlength="100"' })}${select('Product', 'line', Object.entries(PRODUCTS).map(([k, x]) => [k, x.name]), at('line', 'company'))}${select('For', 'audience', Object.entries(AUDIENCES), at('audience', 'company'), 'Start small, and with companies')}</div>
<h3>Steps</h3>${!texts.length && h`<p class="note warn">No approved text can be used yet. Write one under <a href="/admin/wording">Sales wording</a>. Its first line must be the subject, such as "Subject: Your question about loans".</p>`}${[0, 1, 2, 3, 4].map((i) => { const s = list[i]; return h`<div class="form cols">${select(`Step ${i + 1}`, `copy${i}`, [['', i ? 'No step' : 'Choose a text'], ...texts.map((x) => [x.number, `${x.name}, ${productName(x.product)}`])], v?.[`copy${i}`] ?? s?.copy_number ?? '')}${i ? field('Wait, in working days', `wait${i}`, { type: 'number', value: v?.[`wait${i}`] ?? s?.wait ?? 3, attrs: 'min="1" max="60"' }) : ''}${i ? select('Condition', `only${i}`, Object.entries(Q.CONDITIONS), v?.[`only${i}`] ?? s?.only_if ?? 'always') : h`<input type="hidden" name="only0" value="always">`}</div>`; })}
<h3>Limits</h3><div class="form cols">${field('Create a task after working days without an answer', 'task_days', { type: 'number', value: at('task_days', 3), attrs: 'min="1" max="30"' })}${field('Then let them rest, in days', 'rest_days', { type: 'number', value: at('rest_days', 90), attrs: 'min="7" max="730"' })}${field('Emails each day, at most', 'day_max', { type: 'number', value: at('day_max', 25), attrs: 'min="1" max="500"' })}${field('Pause at this share of bounces, %', 'max_bounce', { type: 'number', value: at('max_bounce', 3), attrs: 'min="0.1" max="10" step="any"' })}${field('Pause at this share of spam reports, %', 'max_complaint', { type: 'number', value: at('max_complaint', 0.08), attrs: 'min="0.01" max="0.3" step="any"' })}${field('Pause at this share of opt-outs, %', 'max_optout', { type: 'number', value: at('max_optout', 5), attrs: 'min="0.1" max="20" step="any"' })}</div>
<details class="edit" ${raw(at('cold', 0) ? 'open' : '')}><summary>Cold email, to people who did not contact us and did not agree</summary><p>This stays off until the lawyer, the address supplier, the email service and local law all allow it. It is never for private people.</p><label class="check"><input type="checkbox" name="cold" value="1" ${raw(String(at('cold', 0)) === '1' ? 'checked' : '')}> <span>This campaign may include them</span></label>${field('Agreement with the address supplier that allows this use', 'supplier', { value: at('supplier', ''), optional: true, attrs: 'maxlength="500"' })}</details><button class="btn">Save</button></form>`;
  };
  const makeNew = (req, msg) => show(req, 'New campaign', h`${tabs('')}${form(req, null, req.method === 'POST' ? req.body : null)}`, msg, h``);
  const campaign = (req, msg) => {
    Q.sweep(); const c = Q.getCampaign(req.params.id); if (!c) return ''; const a = req.admin, url = `/admin/inbox/campaigns/${c.id}`, big = C.isManager(a), x = Q.health(c), list = Q.steps(c.id), can = c.state === 'draft' || c.state === 'paused', people = all(`SELECT r.*,p.name FROM campaign_people r JOIN crm_people p ON p.id=r.person_id JOIN crm_deals d ON d.id=r.deal_id WHERE r.campaign_id=? AND ${C.seesDeal(a)} ORDER BY r.updated DESC LIMIT 300`, c.id);
    const free = c.state === 'ended' ? [] : all(`SELECT d.id,p.name,p.country FROM crm_deals d JOIN crm_people p ON p.id=d.person_id WHERE d.line=? AND p.audience=? AND d.stage NOT IN ('customer','closed') AND d.owner_kind='person' AND p.opted_out IS NULL AND p.paused IS NULL AND NOT EXISTS(SELECT 1 FROM campaign_people r WHERE r.person_id=p.id AND (r.campaign_id=? OR r.state='active' OR r.rest_until>strftime('%Y-%m-%dT%H:%M:%fZ','now'))) AND ${C.seesDeal(a)} ORDER BY d.updated DESC LIMIT 200`, c.line, c.audience, c.id);
    return show(req, c.name, h`${tabs('')}${off()}${c.why && h`<p class="note ${c.state === 'paused' ? 'warn' : ''}">${c.why}</p>`}<div class="grid2"><div>${card('Steps', h`<ol>${list.map((s) => { const t = Q.approvedNow(s.copy_number); return h`<li><b>${t?.name || 'This text is no longer approved'}</b>${s.pos > 1 && h`<br><small>After ${s.wait} working days. ${Q.CONDITIONS[s.only_if]}.</small>`}</li>`; })}</ol><p>Follow-up ends at once when someone answers, books, opts out or complains, or when an email bounces. After ${c.task_days} working days without an answer there is a task, and then they rest for ${c.rest_days} days.</p>`)}
${card(`People (${people.length})`, h`${table(['Name', 'Step', 'State', 'Next'], people.map((r) => [h`<a href="/admin/crm/people/${r.person_id}">${r.name}</a>`, String(Math.min(r.pos, list.length)), h`${{ active: 'Active', stopped: 'Stopped', finished: 'Finished' }[r.state]}${r.why && h`<br><small>${r.why}</small>`}`, r.state === 'active' ? date(r.next_at) : r.rest_until ? `Rests until ${date(r.rest_until)}` : '']), 'Nobody yet.')}
${free.length > 0 && h`<details class="edit"><summary>Add people (${free.length} fit)</summary><form method="post" action="${url}" class="form"><input type="hidden" name="do" value="add">${free.map((d) => h`<label class="check"><input type="checkbox" name="deal" value="${d.id}"> <span>${d.name}</span></label>`)}<button class="btn small">Add the chosen people</button></form></details>`}`)}</div>
<div>${card('Health', h`<dl class="facts"><div><dt>State</dt><dd>${Q.CSTATES[c.state]}</dd></div><div><dt>Sent</dt><dd>${x.sent}</dd></div><div><dt>Delivered</dt><dd>${pct(x.delivered, x.sent)}</dd></div><div><dt>Bounced</dt><dd>${pct(x.bounced, x.sent)}, pauses at ${c.max_bounce}%</dd></div><div><dt>Spam reports</dt><dd>${pct(x.complained, x.sent)}, pauses at ${c.max_complaint}%</dd></div><div><dt>Opted out</dt><dd>${pct(x.optout, x.sent)}, pauses at ${c.max_optout}%</dd></div></dl>`)}
${big && c.state !== 'ended' && card('Start and stop', h`<form method="post" action="${url}" class="form">${c.state !== 'draft' && field(c.state === 'paused' ? 'What was looked at?' : 'Reason', 'why', { optional: true, attrs: 'maxlength="300"' })}<div class="row">${can ? h`<button class="btn small" name="do" value="running">Start</button>` : h`<button class="btn small" name="do" value="paused">Pause</button>`}<button class="btn small plain" name="do" value="ended">End for good</button></div></form>`)}</div></div>${big && can && h`<details class="edit"><summary>Change the campaign</summary>${form(req, c, req.method === 'POST' && req.body.do === 'save' ? req.body : null)}</details>`}`, msg, h``);
  };
  admin.get('/inbox/campaigns', may, (req, res) => res.send(campaigns(req)));
  admin.get('/inbox/campaigns/new', may, manager, (req, res) => res.send(makeNew(req)));
  admin.post('/inbox/campaigns/new', may, manager, trying(makeNew, (req) => `/admin/inbox/campaigns/${Q.saveCampaign(req.body, req.admin)}?ok=1`));
  admin.get('/inbox/campaigns/:id', may, (req, res) => { const p = campaign(req); res.status(p ? 200 : 404).send(p || show(req, 'Not found', tabs(''), '', h``)); });
  admin.post('/inbox/campaigns/:id', may, trying(campaign, (req) => {
    const c = Q.getCampaign(req.params.id), a = req.admin, b = req.body, url = `/admin/inbox/campaigns/${c?.id}`; if (!c) fail('Not found.', 404);
    if (b.do === 'add') { const said = [b.deal || []].flat().slice(0, 200).map((id) => Q.enrol(c, Number(id), a)).filter(Boolean); if (said.length) fail(`${said.length} could not be added. ${[...new Set(said)].join(' ')}`); return `${url}?ok=1`; }
    if (!C.isManager(a)) fail('Only a sales manager can change a campaign.', 403);
    if (b.do === 'save') Q.saveCampaign(b, a, c.id); else if (['running', 'paused', 'ended'].includes(b.do)) Q.setState(c, b.do, a, b.why); else fail('Nothing was changed.');
    return `${url}?ok=1`;
  }));

  // ---- The service that carries the emails
  const servicePage = (req, msg) => {
    const s = service(), d = lastCheck(), miss = mailMissing(), top = req.admin.role === 'super', yes = (x) => (x ? 'Found' : 'Not found');
    return show(req, 'Email service', h`${tabs('/admin/inbox/service')}<p class="note ${miss ? '' : 'good'}">${miss || 'Everything is ready. Email follow-up turns on with Go live.'}</p><p>Sales emails leave through a service of their own, from an address on a subdomain of their own. Emails about someone's account are not affected.</p>
${card('Now', h`<dl class="facts"><div><dt>Service</dt><dd>${s.name}</dd></div><div><dt>Sender</dt><dd>${setting('sales_mail_from') || 'Not set'}</dd></div><div><dt>Email follow-up</dt><dd>${setting('mail_on') === '1' ? 'On' : 'Off'}</dd></div><div><dt>Cold email</dt><dd>${setting('cold_on') === '1' ? 'On' : setting('cold_wanted') === '1' ? 'Asked for, and off' : 'Off'}</dd></div>${d && h`<div><dt>Checked</dt><dd>${d.domain}, ${when(d.at)}. SPF: ${yes(d.spf)}. DKIM: ${yes(d.dkim)}. DMARC: ${yes(d.dmarc)}.</dd></div>`}</dl>`)}
${s.optIn && h`<p class="note warn">${s.name} allows only emails to people who agreed first. It forbids cold email and bought lists, and its rules also name some kinds of loans and investments. Ask ${s.name} in writing whether it accepts Whitmore before you go live.</p>`}
${top && h`${card('Connect', h`<form method="post" action="/admin/inbox/service" class="form"><input type="hidden" name="do" value="save">${select('Service', 'provider', Object.entries(SERVICES).map(([k, x]) => [k, x.name]), s.key)}${field('Send from', 'from', { value: setting('sales_mail_from'), optional: true, hint: `An address on a subdomain of its own, such as team@news.${new URL(SITE_URL).hostname.replace(/^www\./, '')}` })}${field('Key', 'key', { type: 'password', optional: true, hint: setting('sales_mail_key') ? 'Saved. Leave empty to keep it' : 'From the email service', attrs: 'autocomplete="off"' })}${field('Signing secret for reports', 'hook', { type: 'password', optional: true, hint: setting('sales_mail_hook') ? 'Saved. Leave empty to keep it' : 'Starts with whsec_', attrs: 'autocomplete="off"' })}<button class="btn">Save</button><p class="fine">Let the service send its reports to ${SITE_URL}/hooks/sales-mail, for delivered, bounced and complained. Saving turns email follow-up off until the next Go live.</p></form>`)}
${setting('sales_mail_from') && s.key !== 'simulated' && h`<form method="post" action="/admin/inbox/service"><button class="btn small" name="do" value="check">Check the sender records</button></form>`}${card('Cold email', h`<p>Leave this off unless a lawyer, the address supplier and the email service all allow it. Every other check still applies to each message.</p><form method="post" action="/admin/inbox/service" class="form"><input type="hidden" name="do" value="cold"><label class="check"><input type="checkbox" name="wanted" value="1" ${raw(setting('cold_wanted') === '1' ? 'checked' : '')}> <span>Let Go live turn on cold email, when it is allowed</span></label><button class="btn small">Save</button></form>`)}`}`, msg, h``);
  };
  admin.get('/inbox/service', may, manager, (req, res) => res.send(servicePage(req)));
  admin.post('/inbox/service', may, boss, trying(servicePage, async (req) => {
    const b = req.body, t = (k) => String(b[k] || '').trim().slice(0, 300);
    if (b.do === 'check') { await checkDomain(); return '/admin/inbox/service?ok=1'; }
    if (b.do === 'cold') { setSetting('cold_wanted', b.wanted === '1' ? '1' : '0'); if (b.wanted !== '1') setSetting('cold_on', '0'); audit(req.admin, b.wanted === '1' ? 'Asked for cold email' : 'Turned cold email off'); return '/admin/inbox/service?ok=1'; }
    if (!Object.hasOwn(SERVICES, b.provider)) fail('Choose a service.'); if (t('from') && badSender(t('from'))) fail(badSender(t('from'))); if (t('hook') && !/^whsec_[A-Za-z0-9+/=]+$/.test(t('hook'))) fail('The signing secret starts with whsec_.');
    setSetting('mail_on', '0'); setSetting('cold_on', '0'); setSetting('sales_mail_provider', b.provider); setSetting('sales_mail_from', t('from').toLowerCase()); if (t('key')) setSetting('sales_mail_key', t('key')); if (t('hook')) setSetting('sales_mail_hook', t('hook')); audit(req.admin, 'Changed the sales email service', b.provider); return '/admin/inbox/service?ok=1';
  }));
}
