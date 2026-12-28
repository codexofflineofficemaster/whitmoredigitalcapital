# Sales and marketing

| Area | Staff page | Public page |
| --- | --- | --- |
| Start page: what waits, what to do, and what is missing before the first sales email | `/admin/start` | |
| Enquiries and follow-ups (now under People and deals and Today) | `/admin/crm/deals` | Contact page, "Investment plans or loans" and "adviser or partner" |
| Customer records, after the move from the enquiries (see [sales-records.md](sales-records.md)) | `/admin/crm` | |
| Shared inbox, email campaigns and meeting briefs (see [inbox-and-email.md](inbox-and-email.md)) | `/admin/inbox` | |
| Licences, Go live, banned countries, approvals, wording and the stop button | `/admin/go-live`, `/admin/licences`, `/admin/bans`, `/admin/approvals`, `/admin/wording`, `/admin/outreach` | |
| Lead sources, lists with consent, partners and supplier terms (see [lead-sourcing.md](lead-sourcing.md)) | `/admin/leads`, `/admin/supplier-terms` | |
| Meetings: who handles what, calendars and notes (see [meetings.md](meetings.md)) | `/admin/meetings` | `/meeting/…`, a private link |
| One email to one person (see [inbox-and-email.md](inbox-and-email.md)) | `/admin/crm/letters` | |
| AI and the team: who is away, daily searches (see [automation-and-reports.md](automation-and-reports.md)) | `/admin/ai-team` | |
| What to say about each product, and monthly goals | `/admin/handbook`, `/admin/goals` | |
| Webinars | `/admin/webinars` | `/webinars` |
| Reviews | `/admin/reviews` | `/reviews`, written at `/account/review` |
| Channel report, tagged links, advertising spend | `/admin/channels` | |
| Daily plan, suggestions, queue, AI roles and the six reports (see [automation-and-reports.md](automation-and-reports.md)) | `/admin/today`, `/admin/reports` | `/partner/…`, a private link |
| Welcome and follow-up emails | `/admin/series` | |

The Automatic emails page uses the "Newsletters, email series and contacts" permission. The others use "Enquiries, meetings, webinars, reviews and channel reports".

A super admin gives each person a role under Team. Sales staff, sales managers, support, marketing, finance and compliance have a fixed set of permissions, listed in `src/staff-roles.js`. Admin uses the ticks on that page.

## Before the site opens

1. Set the time zone of the office under Meeting setup. It starts as New York.
2. Add the sending server and postal address in Settings. Email series and review requests wait until both are there. Reminders wait for a way to send email.
3. Set "Email your team about new tickets at" in Settings. Alerts about follow-ups go there when nobody handles the enquiry.

## For developers

- Every minute, `countCustomers` in `src/sales.js` looks for people whose first real deposit was credited or whose first loan was paid out. It counts each one once, under the channel that first brought them, and moves their enquiry to "Customer".
- `salesSchema` runs at every start and can be repeated safely, so it takes no number in `STEPS`.
- Visits are matched in memory for up to a day, using a keyed code of the IP address and browser. The key is lost at restart. Only daily totals reach the database. Nothing is stored on the visitor's device.
- Every email in a series goes through `queueMarketing`, which adds the unsubscribe link. `flushOutbox` checks again before sending.
- Finding leads is described in [lead-sourcing.md](lead-sourcing.md). A person starts every search or saves it as a daily one, and nothing there contacts anyone.

## Country pages

- Checked rules are in `src/countries.js`. Drafts that nobody has approved are in `src/country-drafts.js`. The website, the search engine files and the AI assistant do not use drafts.
- Under **Countries** in the admin area, a country with a draft opens with the text filled in and a list of points that could not be confirmed.
- Read the sources, correct the text, tick the box and save. That puts the rules on the page. **Remove these rules** takes them off again and brings the draft back.
- A page describes the law for all crypto companies. It never says that Whitmore has a licence, and publishing it does not open a service in that country.
