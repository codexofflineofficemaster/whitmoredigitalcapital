# Automation and reports (sales phase 8)

The daily plan, suggestions, the job queue, the AI roles with their limits, and the six reports. Everything works while every AI is off.

| Page | Who | What |
|---|---|---|
| `/admin/today` | Sales | The plan of the day, most urgent first. Managers also see the team |
| `/admin/today/suggestions` | Sales | Next steps and free deals. A person decides about each one |
| `/admin/today/queue` | Sales manager | Waiting messages, jobs, and the settings of the plan |
| `/admin/today/roles` | Sales manager reads, super admin changes | Switch, provider, monthly limit and instructions of each AI role |
| `/admin/reports` | By permission, see below | The reports, and a download with a reason |
| `/admin/outreach/message/<id>` | Sales for their own people, compliance | Source, consent, words, approval, checks and result of one message |
| `/partner/<id>/<code>` | A partner, by a private link | Counts and a simple state for each person they sent. No names |

## Who sees what

| Job | Permission | Reports |
|---|---|---|
| Salesperson | Enquiries | Pipeline and speed, own deals only |
| Sales manager | Sales manager | All, and downloads |
| Marketing | Pages and articles, Adverts | Channels, and pipeline totals without names of staff or reasons |
| Compliance | Licences, legal approvals and wording | Safety and the totals of each day |
| Partner | No login | Their own page. The link closes when the partnership ends, or its licence or yearly check runs out. It changes when the agreement changes |
| Owner | Super admin | All |

## The plan of the day

It is made at a set time on working days. Meetings and people who wait for an answer always come first and are never left out. Then come emails to approve, follow-ups, suggestions and deals that stand still, up to the limit. A line is done when its record says so. Making the plan again adds lines and moves none.

Free deals go to whoever sells that product in that country and has the fewest open deals. In the modes Manual and Assisted this is a suggestion to the manager. In the mode AI-run it happens by itself.

## Jobs

`sales_jobs` is a lasting queue (`src/jobs.js`). A job has one key for life, so asking twice makes one. A failure is tried again after 1, 5 and 25 minutes. A refusal by a rule is final. The stop button for all outreach holds back jobs that act. When a person takes over a deal, its waiting jobs are cancelled.

**A second process.** `src/server.js` starts `src/worker.js` for work that waits for an AI provider, and starts it again if it stops. Nothing has to be installed: it belongs to the same service. **System health** shows when it was last seen. It never sends a message. Messages stay in `outreach_items`, and `mayContact()` is asked again just before each one.

## The AI roles

| Role | Suggests | Stays with people |
|---|---|---|
| Sales manager | A follow-up for a deal that stands still | Campaigns, limits, budgets |
| Qualifier | A stage, or one question. Sorts unclear messages | Eligibility, refusing someone |
| Writer | A running campaign or an approved email that fits, or a new email in its own words. A first draft on the page where someone writes. Drafts of pages and posts | Sending and publishing |
| Researcher | Companies found by searching the web, when a person asks or a daily search is due | A new source, and who is written to |
| Meeting helper | A summary of rough notes | The meeting, and checking the notes |
| Analyst | Changes to adverts | Every change |

A role works only when all of this is true: its switch is on, its provider is connected, somebody entered what the provider charges, its monthly limit is above zero and not used up, and its instructions passed the test conversations with the model in use. Every role starts off with a limit of zero. The limit is checked before each question, so the last question of a month can go slightly over it.

AI gets no name, address, number, document or balance. It answers with structured data. Ordinary code checks it, and refuses anything outside the list, any selling claim and any request for a password or money. A person who seems pressured or in distress goes to a person, and selling to them is paused.

The instructions of the first three roles have versions that the team can change under **Instructions and test conversations**. The words of the other questions (sorting, notes, drafts, advert ideas) are part of the program and have no test set of their own.

## AI and the team (`/admin/ai-team`, `src/cover.js`)

- **Away.** Someone in sales notes the first day away and the day they are back. In the mode AI-run, their open deals go to AI with `giveBack()`, and `comeBack()` returns them on that day. A deal that a colleague took over stays with the colleague. In any other mode the deals stay where they are.
- **Deals that fit nobody.** The daily sharing out skips people who are away. If nobody fits, AI takes the deal, but only in the mode AI-run, with the Writer switched on and `ai_takes_free` ticked.
- **Emails for deals that AI handles** need the approval of a sales manager, and new words need a second person after that. They leave with the actor `ai`, and end with a note that the AI assistant prepared them and that an answer reaches a person.
- **Checks on what the Writer wrote.** `readWords()` in `src/sales-ai.js` refuses links, addresses, rates, promises and personal advice about money. When the fixed rules change, raise `RULES` there, so that the instructions have to pass the test conversations again.
- **Daily searches.** A sales manager saves a search in a free source. The job `watch` runs it on working days, saves at most ten new companies with the address of their office, and skips those we have. It counts toward the monthly limit of the source.

## The reports

- A day begins at midnight of the office (`calls_zone`). The day on which the clocks change has 23 or 25 hours.
- One person is one customer, however many deposits, products or repeated records there are.
- Practice records from suppliers and practice adverts are never counted.
- **Money** reads only the ledger. A customer whom somebody marked by hand is listed apart and never added. If sales counted fewer customers than the ledger knows, the page names the missing ones.
- **Channels** shows the first and the last contact. What a network reported wins over what somebody typed in. A typed month is spread over its days and marked as an estimate.
- **The estimate** in Pipeline needs 20 finished deals of the last half year. It is marked, and never shown to customers.
- **AI and people** counts by the mode at that moment, so what really happened in Assisted stands apart. "Edited" means that at least half of the words stayed. The words of drafts are kept only as codes.
- `sales_days` keeps the totals of each day. They stay when a record is deleted later.

`node --disable-warning=ExperimentalWarning scripts/replay-sales.js` replays four invented weeks in a throwaway database and compares each figure with a separate count.

## Wording rules

`checkSelling()` in `src/claims.js` now guards every sales text, in English, Spanish, Portuguese, French and German: guarantees, "no risk", licences, false deadlines, reviews, and **every percentage rate, also loan rates**. A rate belongs on the product page, where it can be kept right. No list finds every wording, so a second person still reads each text.

## Tables

`ai_roles, ai_prompts, ai_runs, ai_usage, ai_proposals, ai_drafts, ai_wrong, ai_handovers, sales_jobs, day_plans, sales_days, staff_away, away_deals, lead_watches, watch_found, sales_goals`, in `src/automation-schema.js`.
