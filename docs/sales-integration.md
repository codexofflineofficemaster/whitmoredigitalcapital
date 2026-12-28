# All sales phases together

This branch holds the work of pull requests 17, 21, 20, 18 and 19 and phase 8 on top.

## How to merge

**Easiest:** merge only this pull request into `main`, with **Create a merge commit**. It contains every commit of the five others, so GitHub marks them as merged. Do not use "Squash" or "Rebase" here: the five would stay open, and their conflicts would come back.

**One at a time:** 17, 21, 20, 18, 19, and this one last, each with a merge commit and into `main`. 18 and 19 then have conflicts. The answers are below, and are already in this branch.

Pull request 16 (country pages) is separate. It has conflicts in two files with everything here:

- `docs/sales-and-marketing.md`: keep both parts.
- `src/search-admin.js`, the list of countries: use the drafts and the note about waiting drafts from 16, but keep `excluded()` and the link to **Banned countries** from here. The old advice to close countries under Settings is out of date.

## How the conflicts were resolved

Both sides were kept everywhere. Where the order matters:

| File | Choice |
|---|---|
| `src/db.js` | All tables, in the order rules, customer records, content, leads, enquiries, phone, inbox, automation. The list of secret settings is the union of all |
| `src/app.js` | `/hooks` takes `hooks, phoneHooks, moneyHook, mailHook` |
| `src/server.js` | All timed jobs. At a start: `afterRestart, callsAfterRestart, contentRestart, leadsRestart` |
| `src/admin.js` | The menu entries are in `src/admin-menu.js`. Here the numbers beside them join `CONTENT_COUNT, SALES_COUNT, CRM_COUNT`, and the inbox uses `waitingCount` from `src/desk-web.js` |
| `src/crm-web.js` | The meetings card of phase 6, with the link "Brief" of phase 3 |
| `src/tickets.js` | A social post is not sent by email (phase 7), and an email by AI is marked, so that taking over can still stop it (phase 4) |
| `src/outreach-gate.js` | Supplier terms count for every purpose. The consent that a supplier needs counts only for sales |

New in this branch: `whole()` in `src/crm.js` takes the write lock at once, because a second process now writes to the same database.

## The demonstration (page 13 of the plan)

`test/together.test.js`, three runs, with invented people: a list imported twice, a duplicate merged, one deal, an answered enquiry, a meeting, a handover, and two deposits that count as one customer. The second run has an opt-out between scheduling and delivery. The third has every AI off.

## The acceptance cases (page 25)

"Passed" means: in the automatic tests, on sample data, with simulated email and phone. **None of them was run on the deployed system.**

| Case | Result |
|---|---|
| 1. Nothing is sent, called, advertised or published without an approval, also by an admin or a job | Passed |
| 2. A permission runs out while a message waits | Passed |
| 3. Unknown country, closed country and audience each have their own explanation | Passed |
| 4. One changed word goes back to review | Passed |
| 5. Guarantee, invented review, false deadline and rate, in five languages | Passed for the listed wordings. No list finds every wording |
| 6. Opt out by email, then the other channels, then delete and import again | Passed |
| 7. A stopped campaign stays stopped after a restart | Passed. The restart is played in the test, by running the start jobs again and reading the stop from a second connection |
| 8. Taking over while AI answers | Passed |
| 9. An email that gives orders to AI | Passed for the program: it is treated as data, and no order can be carried out. No real model was asked |
| 10. The whole journey with every AI off | Passed |
| 11. One page about one message | Passed |
| 12. Export and delete a person, with supplier records | Passed for our own database. No real supplier is connected, so deleting at a supplier was not tried |
| 13. Customers against the ledger | Passed |
| 14. Independent security review | **Not done.** It needs a reviewer from outside |

## Still to do before Go live

- An outside security review (case 14), and the acceptance cases once more on the server.
- A trial with the real email, phone, calendar, advert and AI services. Each was built from its documentation and tested only with stand-ins.
- The licence details, the legal approvals and the written permissions of the suppliers. See [sales-records.md](sales-records.md), [calls-and-meetings.md](calls-and-meetings.md), [inbox-and-email.md](inbox-and-email.md), [content-and-ads.md](content-and-ads.md) and [lead-sourcing.md](lead-sourcing.md).
- A native reader for the risk texts and the wording rules in Spanish, Portuguese, French and German.
