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

- When a customer first puts in real money or takes a loan, call `becameCustomer({ customerId })` from `src/sales.js`, outside a rollback. It counts the customer once, under the channel that first brought them. Until something calls it, "Customers" counts only people the team moves to that stage.
- `salesSchema` runs at every start and can be repeated safely, so it takes no number in `STEPS`.
- Visits are matched in memory for up to a day, using a keyed code of the IP address and browser. The key is lost at restart. Only daily totals reach the database. Nothing is stored on the visitor's device.
- Every email in a series goes through `queueMarketing`, which adds the unsubscribe link. `flushOutbox` checks again before sending.
- Finding and contacting leads automatically is not built. The build plan leaves it for later.
