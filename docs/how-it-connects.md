# How the parts connect

Each thing is kept in one place. Other pages show it and link to it, and never hold a second copy.

| What | Kept in | Shown on |
|---|---|---|
| Starting and stopping a service | Go live (`src/go-live.js`) | Money, Investments, Loans, Countries, the customer page |
| Everything about a country | Countries (`src/countries-web.js`), with tabs for licences and bans | The customer page |
| Licences | Licences (`licences` table) | Go live, Countries, and the public Company and permissions page, which stores only the number of the record |
| Every conversation, for support and sales | The inbox (`src/desk-web.js`), one page per conversation at `/admin/tickets/:id` | The customer page, the sales record, Today |
| Meetings | `crm_meetings` (`src/meetings.js`), arranged by email | The calendar in People and deals, Today, the customer page |
| Sending email | The company mailbox or SMTP server under Settings (`src/mail.js`) | Every email, for support and sales |
| Every step before the website can open | Steps to go live (`src/launch.js`), at `/admin/launch`. A step looks at the record it is about, and keeps no copy | The overview, Go live, and the start page for sales |
| What the website says is open, licensed or named | `src/opening.js`, from Go live and what is published under Compliance and proof pages | Home, help, status, transparency, plans, country pages, account, the AI assistant |
| What the company has published | The table on the transparency page, made in `src/pages.js`. A row appears when the thing is published | Transparency |
| The admin menu | `src/admin-menu.js` | Every admin page |
| Where to begin with sales and marketing | `src/start-web.js`, at `/admin/start`. It only counts and links | The top of the menu |
| "How this works" at the top of a page | `src/admin-help.js`, one entry for each address | The sales and marketing pages |
| Ready-made email plans | `src/ready-texts.js`. Adding one saves its texts under Approved words | Email campaigns |
| Who the company is | `src/identity.js`, from Settings, the published company details and the live listings | About, the home page, the press page, the data for search engines, `llms.txt`, and the to-do list under Search and AI |
| Keeping robots out of forms | Settings (`src/human.js`). The Cloudflare keys are entered once, and every public form and the chat use them | Every public form, System health |
| What a role may do | `src/staff-roles.js` | Team |
| One customer | `/admin/customers/:id` (`src/customer-web.js`) | Linked from money, investments, loans, identity checks, documents and the sales record |
| Keys of the lead services | Lead services (`/admin/leads/services`), entered once | Find new customers, the page of a person |
| Spending on adverts | `src/spend.js` | Where people come from, and Sales reports |
| Who must get no marketing | The do-not-contact list (`src/suppression.js`) | Newsletters, email series, review requests, outreach |
| How each connected service is doing | `src/system-state.js` | The overview and System health |

- **A service in a country** needs four things: no ban, a valid licence, Go live, and the switch for the whole world. `serviceNow()` answers for all four.
- **The first Go live** waits until every needed step under Steps to go live is done. Once a service is open, the button can be pressed again for new licences without that.
- **A step is known in one of three ways.** The site checked it, the team entered it, or someone signed for it with the name of who did it and where the proof is. Only the first is ever called checked. A signature keeps a fingerprint of what was signed for, such as the legal pages, and the step opens again when that changes.
- **To add a step,** add an entry to `STEPS` in `src/launch.js`. The top of that file explains the fields.
- **A switch stopped by hand** stays off at the next Go live, until someone starts it again.
- **The content calendar** follows the record that was made from it. Opening, moving or cancelling a webinar changes its item. Taking a guide down hides the article. Webinars and newsletters made elsewhere show in the month as well.
- **Someone who left** and later confirms the newsletter again gets the newsletter only. Other marketing stays closed.
- **No calls.** Sales are by email, and a member of the team who wants to call does so themselves.
- **The inbox** opens for support and for sales. Support sees every conversation, and sales staff only those about sales that are not a colleague's.
- **The customer page** opens for Customers, Money, Loans, Identity and Fraud. Each person sees only the parts their role covers, and only Customers can change the account.
- **A list of people** is imported once, into the customer records. Contacts no longer has an import of its own.
- **What visitors read is true today.** No page says that something comes later, is planned or is missing. Leave it out, and let it appear by itself when it is there. Page text can hold `{{status}}`, `{{licences}}`, `{{custodian}}` and `{{officer}}`, and `[[words while closed||words while open]]`. A test reads every public and customer page, closed and open, and looks for the words in `UNFINISHED` (`src/opening.js`). The step "Finish every text on the website" does the same for texts that the team changed.
- **A country has a page** only when its rules have been checked and saved under Countries. Before that the address gives "not found" and nothing links to it.
