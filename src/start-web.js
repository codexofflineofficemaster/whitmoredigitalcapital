/** The start page for sales and marketing: what waits, what someone can do in plain words, and what is still missing before anything can be sent. It keeps nothing itself. Every figure comes from the page it links to. */
import { h } from './html.js';
import { all, one, now, setting } from './db.js';
import { need } from './auth.js';
import { card } from './panel.js';
import { icon } from './art.js';
import { maySee } from './admin-menu.js';
import { ownRoutes } from './mail.js';
import { mailMissing, letterProblem } from './sales-mail.js';
import { copyBlocks, rules } from './approvals.js';
import { licences, licenceRuns } from './markets.js';
import { anyReal } from './ad-networks.js';
import { waitingCount } from './desk-web.js';
import { waitingFor } from './sequences.js';
import { isManager, syncLeads } from './crm.js';

const SALES = ['sales', 'sales_manage'], ANY = [...SALES, 'content', 'ads', 'contacts', 'rules'];
/** Things to do: address, what it is in the words of someone new, one line about it, icon, permission. */
const SELL = [
  ['/admin/inbox', 'Answer people who wrote to us', 'Every question from customers, in one inbox', 'chat', ['tickets', 'sales']],
  ['/admin/crm/deals', 'See who we are talking to', 'Everyone who is interested, and how far we are', 'people', 'sales'],
  ['/admin/leads', 'Find new customers', 'Search for companies and advisers who may need us', 'spark', 'sales'],
  ['/admin/leads/services', 'Connect Apollo and other lead services', 'Enter each key once, and the whole team can search', 'gear', ['sales_manage', 'rules']],
  ['/admin/crm/new', 'Add someone I met', 'Write down a name, and never lose it', 'contacts', 'sales'],
  ['/admin/inbox/campaigns', 'Send follow-up emails', 'A few emails with days between them. Ready-made ones are included', 'send', 'sales'],
  ['/admin/crm/calendar', 'See my meetings', 'What is planned, and with whom', 'calendar', 'sales'],
  ['/admin/webinars', 'Give an online talk', 'People sign up on the website, and get reminders', 'video', 'sales'],
  ['/admin/reports', 'See how sales are going', 'New people, meetings and customers in numbers', 'chart', [...SALES, 'content', 'ads', 'rules']],
];
const PROMOTE = [
  ['/admin/newsletters', 'Send a newsletter', 'One email to everyone who signed up for news', 'news', 'contacts'],
  ['/admin/content/new?kind=guide', 'Write a guide', 'An article for the website that explains something', 'book', 'content'],
  ['/admin/content/new?kind=page', 'Make a page for one country', 'A page to send people to from an advert or an email', 'page', 'content'],
  ['/admin/content/new?kind=post', 'Post on social media', 'Write it once, and choose the day', 'reply', 'content', true],
  ['/admin/adverts', 'Run an advert', 'You set the most it may cost', 'target', 'ads', true],
  ['/admin/series', 'Welcome new readers', 'Emails that go out by themselves', 'steps', 'contacts'],
  ['/admin/search', 'Get found on Google and AI', 'What people search for, and where we show up', 'pulse', 'content'],
  ['/admin/channels', 'See where people come from', 'Which adverts, posts and partners work', 'chart', 'sales'],
];
/** What has to be in place before a sales email can leave: name, why, address, permission that opens it, done. */
function setup() {
  const reviewers = all('SELECT role,perms FROM admins WHERE disabled=0').filter((a) => a.role === 'super' || JSON.parse(a.perms).includes('rules')).length;
  return [
    ['Connect the company email', 'So that emails come from your own address.', '/admin/settings', 'settings', ownRoutes().length > 0],
    ['Enter the postal address', 'The law asks for it at the end of marketing emails. The website never shows it.', '/admin/settings', 'settings', !!setting('postal_address')],
    ['Invite a second person to check', 'Words and legal approvals need two people: one writes, another approves. The second person needs the role Compliance staff or Super admin.', '/admin/team', 'super', reviewers > 1],
    ['Have one email approved', 'Take a ready-made one, and let the second person approve it.', '/admin/inbox/campaigns/ready', 'sales_manage', copyBlocks().some((c) => c.state === 'approved' && !letterProblem(c.text))],
    ['Enter the licences', 'Choose "Outreach" on the licence of each country where you want to write to people.', '/admin/licences', 'rules', licences().some((l) => licenceRuns(l) && l.services.includes('outreach'))],
    ['Write down what the lawyer allows', 'For which product, to whom, and in which countries.', '/admin/approvals', 'rules', rules().some((r) => r.effect === 'allow' && r.state === 'confirmed' && (!r.valid_to || r.valid_to >= now().slice(0, 10)))],
    ['Press Go live', 'The last step. Until then no sales email is sent, so you can prepare campaigns safely. Newsletters are separate, and go out when you send them.', '/admin/go-live', 'super', setting('mail_on') === '1'],
  ];
}
export function startAdmin(admin, { show }) {
  const may = (req, res, next) => (maySee(req.admin, ANY) ? next() : need('sales')(req, res, next));
  admin.get('/start', may, (req, res) => {
    const a = req.admin, sells = a.can('sales'), manages = isManager(a), n = (q, ...v) => one(q, ...v).n; if (sells) syncLeads();
    const waits = [
      maySee(a, ['tickets', 'sales']) && [waitingCount(a), 'to answer', '/admin/inbox', 'chat'],
      sells && [n("SELECT count(*) n FROM crm_tasks t WHERE t.done IS NULL AND t.due<=? AND (t.owner=? OR (t.owner IS NULL AND EXISTS(SELECT 1 FROM crm_deals d WHERE d.id=t.deal_id AND d.owner_id=?)))", now(), a.id, a.id), 'follow-ups due', '/admin/today', 'check'],
      sells && [n("SELECT count(*) n FROM crm_deals d WHERE d.owner_kind IS NULL AND d.stage IN ('new','allowed')"), 'new people nobody handles', '/admin/crm/deals?owner=none', 'people'],
      sells && [waitingFor(a).length, 'emails to approve', '/admin/inbox/approve', 'send'],
      a.can('rules') && [n("SELECT count(*) n FROM copy_blocks WHERE state='review' AND written_by IS NOT ?", a.id), 'texts to approve', '/admin/wording', 'page'],
      a.can('ads') && [n('SELECT count(*) n FROM ad_alerts WHERE seen IS NULL'), 'advert alerts', '/admin/adverts', 'target'],
    ].filter((x) => x && x[0] > 0);
    const real = anyReal(), tile = ([u, t, d, i, p, network]) => maySee(a, p) && h`<a class="do" href="${u}"><span>${icon(i)}</span><div><b>${t}</b><small>${d}${network && !real && '. Practice only, until a network is connected'}</small></div></a>`;
    const group = (title, l) => { const mine = l.filter((x) => maySee(a, x[4])); return mine.length > 0 && h`<h2>${title}</h2><div class="dos">${mine.map(tile)}</div>`; };
    const steps = setup(), left = steps.filter((x) => !x[4]).length, last = left === 0 && mailMissing();
    const guide = (manages || a.can('rules') || a.can('settings')) && left > 0 && card('Before the first sales email can leave', h`<p>${steps.length - left} of ${steps.length} done. You can do these in any order, and Go live last.</p><progress class="progress" max="${steps.length}" value="${steps.length - left}">${steps.length - left} of ${steps.length}</progress>
<ul class="ready">${steps.map(([t, why, u, p, done]) => h`<li class="${done ? 'done' : ''}"><span class="tick">${icon('check')}</span><div><b>${done ? t : maySee(a, p) ? h`<a href="${u}">${t}</a>` : t}</b><small>${done ? 'Done' : `${why}${maySee(a, p) ? '' : ' Someone with that permission does this.'}`}</small></div></li>`)}</ul>`);
    res.send(show(req, 'Sales and marketing', h`${waits.length > 0 ? h`<div class="tiles">${waits.map(([v, t, u, i]) => h`<a class="tile warm" href="${u}"><span>${icon(i)}</span><div><b>${v}</b><small>${t}</small></div></a>`)}</div>` : h`<p class="note good">Nothing is waiting for you.</p>`}
${last && h`<p class="note warn">${last}</p>`}${guide && h`<p class="note">Sales emails cannot leave yet. <a href="#setup">See the ${left === 1 ? 'last step' : `${left} steps that are left`}</a>. You can still prepare everything.</p>`}<p class="intro">What do you want to do?</p>${group('Sales: talk to people', SELL)}${group('Marketing: get known', PROMOTE)}${guide && h`<h2 id="setup">Getting ready</h2>${guide}`}`, '', h``));
  });
}
