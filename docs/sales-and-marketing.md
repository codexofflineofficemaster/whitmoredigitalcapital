# Sales and marketing

| Area | Staff page | Public page |
| --- | --- | --- |
| Enquiries and follow-ups | `/admin/sales` | Contact page, "Investment plans or loans" and "adviser or partner" |
| Calls | `/admin/calls` | `/book-a-call` |
| Webinars | `/admin/webinars` | `/webinars` |
| Reviews | `/admin/reviews` | `/reviews`, written at `/account/review` |
| Channel report, tagged links, advertising spend | `/admin/channels` | |
| Welcome and follow-up emails | `/admin/series` | |

The Email series page uses the "Newsletters, email series and contacts" permission. The others use "Enquiries, calls, webinars, reviews and channel reports".

## Before the site opens

1. Set the time zone and hours on the Calls page. They start as Monday to Friday, 9:00 to 17:00, New York time.
2. Add the sending server and postal address in Settings. Email series and review requests wait until both are there. Reminders wait for a way to send email.
3. Set "Email your team about new tickets at" in Settings. Alerts about calls and follow-ups go there when nobody handles the enquiry.

## For developers

- Every minute, `countCustomers` in `src/sales.js` looks for people whose first real deposit was credited or whose first loan was paid out. It counts each one once, under the channel that first brought them, and moves their enquiry to "Customer".
- `salesSchema` runs at every start and can be repeated safely, so it takes no number in `STEPS`.
- Visits are matched in memory for up to a day, using a keyed code of the IP address and browser. The key is lost at restart. Only daily totals reach the database. Nothing is stored on the visitor's device.
- Every email in a series goes through `queueMarketing`, which adds the unsubscribe link. `flushOutbox` checks again before sending.
- Finding and contacting leads automatically is not built. The build plan leaves it for later.

## Country pages

- Checked rules are in `src/countries.js`. Drafts that nobody has approved are in `src/country-drafts.js`. The website, the search engine files and the AI assistant do not use drafts.
- Under **Countries** in the admin area, a country with a draft opens with the text filled in and a list of points that could not be confirmed.
- Read the sources, correct the text, tick the box and save. That puts the rules on the page. **Remove these rules** takes them off again and brings the draft back.
- A page describes the law for all crypto companies. It never says that Whitmore has a licence, and publishing it does not open a service in that country.
