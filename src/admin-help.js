/** The short "How this works" box at the top of the sales and marketing pages. The frame in src/admin.js shows it by itself.
 * By address: what the page is for, in one plain sentence, and up to four steps. A key that ends in "/" is for the pages below that address. Write for someone who never did sales or marketing. */
export const HELP = {
  '/admin/launch': ['Everything that has to be done before the website opens to customers. When nothing is left here, you can press Go live.', ['Open the first step, and do what it says.', 'Most steps are marked done by themselves.', 'For work done elsewhere, such as by a lawyer, someone signs here with where the proof is.', 'When every needed step is done, press Go live.']],
  '/admin/today': ['Your list for today. Start at the top and work down.', ['Open the first line.', 'Do what it says: answer someone, follow up, or approve an email.', 'It leaves the list when it is done.']],
  '/admin/leads': ['Search Apollo, Hunter.io and the other lead services from here. You never have to visit their websites.', ['Choose the service and the country, and write a job title or a company.', 'Tick the people you want.', 'Press Save. Their email address comes with them.', 'Find them again under People and deals.']],
  '/admin/leads/search/': ['What the search found. Nobody is saved until you choose them.', ['Tick the people you want.', 'Press Save the chosen ones.']],
  '/admin/leads/services': ['Connect each lead service once, and the whole sales team can use it.', ['Paste the key of the service. It is tested at once.', 'Send the service the ready question, and record its yes.', 'A second person confirms it.', 'A super admin presses Go live.']],
  '/admin/leads/costs': ['What each service has cost this month. Change a limit here, or stop a service.', []],
  '/admin/supplier-terms': ['What each supplier allows, with every detail. For the services with a key, the page Lead services is shorter.', []],
  '/admin/crm/deals': ['Everyone you are talking to. A "deal" is one person and one product they asked about.', ['New people start on the left.', 'As the talks go on, drag their card to the right, or press Move.', 'Open a name to see everything about that person, write to them or plan a meeting.']],
  '/admin/crm/people': ['Your address book. Everyone who wrote to you, or whom you added.', ['Search by name, company, or a full email address.', 'Open a name to see the whole story.']],
  '/admin/crm/people/': ['Everything about one person. The most useful parts are at the top.', ['See how far the talks are, and what to do next.', 'Add a follow-up, so that you do not forget them.', 'Write a note after each contact. Only your team sees it.']],
  '/admin/crm/companies': ['The companies that your people work for.', []],
  '/admin/crm/calendar': ['Your meetings. To plan one, open a person and choose "Plan a meeting".', []],
  '/admin/crm/duplicates': ['The same person can be in the list twice. Join them here, and nothing is lost.', []],
  '/admin/crm/import': ['Bring in a list of people from a spreadsheet.', []],
  '/admin/inbox/campaigns': ['A campaign is a few emails that go to the same people, with some days between them. It stops by itself when someone answers.', ['Pick a ready-made plan, or write your own emails.', 'A second person reads the words and approves them.', 'Add people, and press Start.', 'Before each email leaves, you read it under "Approve emails".']],
  '/admin/inbox/campaigns/ready': ['Emails that are already written. Pick a plan, and change the words later if you like.', ['Choose the product, and add a plan.', 'A second person approves the words under Approved words.', 'Come back here and press "Use this plan".']],
  '/admin/inbox/campaigns/new': ['Only three things are needed: a name, who it is for, and the first email. The rest is filled in with safe numbers.', []],
  '/admin/inbox/approve': ['Emails that are ready and wait for you to read them. Nothing leaves without your yes.', ['Read the email.', 'Press "Approve and send", or skip it.']],
  '/admin/inbox/answers': ['Ready answers to questions that people often ask.', []],
  '/admin/inbox/service': ['Which email address your sales emails come from. If your company email works, there is nothing to do here.', []],
  '/admin/webinars': ['A webinar is a talk that people watch online. People sign up on your website, and the reminders go out by themselves.', ['Add a webinar with a day, a time and the link to join.', 'Open it for sign-up.', 'Share its page.']],
  '/admin/reports': ['How sales are going, in numbers. Choose a tab and a period.', []],
  '/admin/meetings': ['Tell the system what you handle, and connect your calendar so that nobody plans a meeting while you are busy.', []],
  '/admin/channels': ['See which websites, adverts and partners bring you people, and what each one costs.', ['Make a link here for each advert, post or partner.', 'Use that link when you publish.', 'Come back to see how many people came through it.']],
  '/admin/outreach': ['The emergency brake. Press "Stop now" and no sales message leaves, until a manager starts it again.', []],
  '/admin/approvals': ['Write down what your lawyer allows: which product, to whom, and in which countries. No sales message leaves without this.', ['One person records what the lawyer said.', 'A second person confirms it.']],
  '/admin/wording': ['The words you may use in sales emails. A second person has to approve each text.', ['Write a text, or add a ready-made one under Email campaigns.', 'Someone else reads it and presses Approve.', 'Now it can be used in a campaign.']],
  '/admin/outreach/log': ['A history of every message: what was sent, what was stopped, and why.', []],
  '/admin/content': ['Everything you plan to publish, in one calendar.', ['Press "Make something" and choose what it is.', 'Write the words, or let AI write a first draft.', 'A second person approves them.', 'Choose a day. It goes out by itself.']],
  '/admin/content/sources': ['The facts that AI may use when it writes for you. AI uses nothing else, so it cannot make things up from elsewhere.', []],
  '/admin/adverts': ['Paid adverts on Google, Facebook and others. You decide the most you want to spend, and the adverts stop when it is reached.', ['Set the most the company may spend in a month.', 'Make the page that the advert leads to.', 'Make the advert campaign, and write the advert.']],
  '/admin/adverts/rules': ['Google, Facebook and the others have their own rules about crypto. Write down here what they allow.', []],
  '/admin/newsletters': ['One email to everyone who signed up for your news.', ['Tell AI what it is about, or write it yourself.', 'Send a test to yourself.', 'Send it now, or choose a day.']],
  '/admin/series': ['Emails that go out by themselves, such as a welcome to a new reader. Switch one on, and it runs.', ['Read the emails, and change the words if you like.', 'Switch the series on.']],
  '/admin/contacts': ['The people who signed up for your newsletter.', []],
  '/admin/email': ['How your emails look, and the words of the automatic ones.', []],
  '/admin/search': ['How well people find you on Google and in AI tools such as ChatGPT.', []],
  '/admin/reviews': ['What customers wrote about you. You decide which ones show on the website.', []],
};
/** The key whose text is shown for an address, or ''. A key that ends in "/" is for the pages below it only. */
export function helpKey(path) {
  const p = path.replace(/\/$/, ''); if (Object.hasOwn(HELP, p)) return p;
  const under = Object.keys(HELP).filter((k) => k.endsWith('/') && p.startsWith(k)); return under[0] || '';
}
