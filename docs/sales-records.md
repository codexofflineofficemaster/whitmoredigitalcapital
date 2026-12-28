# Sales records, rules and going live

This describes what phases 1 and 2 of the sales department store, for the people and later phases that build on it. The tables are in `src/rules-schema.js` and `src/crm-schema.js`. Both run at every start and do not use a number in `STEPS`.

## Nothing is open until a person opens it

A service (deposits, investments, loans or outreach) is open in a country only while all of this is true:

1. The country is not banned.
2. A licence that covers the service there is recorded and in force.
3. A super admin pressed **Go live** after that.
4. The worldwide switch for the service is on.

`serviceOpen(service, country, { region, at })` in `src/markets.js` is the one question to ask. It returns `{ allowed, code, reason, licence }`. The codes are `open`, `country_unknown`, `country_banned`, `licence_missing`, `licence_later`, `licence_expired`, `licence_region` and `not_live`.

**After this version is installed, new deposits, investments and loan applications are closed in every country until licences are entered and Go live is pressed.** Withdrawals, repayments, and investments and loans that already run, carry on. Someone with an approved or running loan can still deposit to repay it.

### Steps for the team

1. **Licences** (super admin, or the permission "rules"): add each licence, or upload the sheet. `docs/licences-template.csv` has the columns. If one row is wrong, nothing is saved.
2. **Go live** (super admin): read what opens and what stays off, then confirm. If a licence, ban or switch changed in between, the page asks you to look again.
3. **Switch everything off** on the same page closes every service everywhere.

A licence added later opens nothing until Go live is pressed again. A licence that runs out closes its service by itself. Accounts do not record a state or province, so a licence for one part of a country does not open services for customers there.

The evidence is a link to the public register, not an uploaded file. The program cannot check that a licence is real. The person who enters it confirms that.

### Banned countries

Sixteen countries start as banned. For eight, the website already said so: Afghanistan, Bangladesh, China, Iraq, Kuwait, Nepal, Qatar and Saudi Arabia. The other eight come from later research, with the source and any doubt in `src/market-notes.js`: Guyana, Lebanon, Macao, Maldives, Moldova, Myanmar, Trinidad and Tobago, and Yemen. Nobody can register in a banned country.

A super admin can lift or add a ban under **Banned countries**, with a reason and a link. Every change stays in `country_bans`. Lifting a ban opens registration, but no service: the country then needs a licence and Go live. The text of the country page does not change by itself. Uzbekistan, Tajikistan, Monaco and Serbia are not banned, but a note beside their licence says how they restrict foreign companies.

### For later phases

Add your own switch with `addSwitch({ key, name, service, ready, isOn, set })` from `src/go-live.js`. It then appears in the list, and goes on and off with the same buttons. `ready()` returns an empty string, or says in words what is missing.

## Permission to contact

`mayContact(dealId, channel, campaign, text, { actor, at, item, action })` in `src/outreach-gate.js` answers `{ allowed, outcome, reasons: [{ code, reason }], rule, licences, copy, at, log }`. Call it when you prepare a message and again just before sending. `prepare()` and `attempt(id, send)` in `src/outreach.js` do both. No role can skip it. For a page or an advert, use `mayPublish()`.

It checks the stop button, the outreach switch, the ban, the licence, the legal approval, the approved words, the opt-out, the consent, who handles the deal, the mode and how often the person was contacted.

| Table | One row is | Notes |
|---|---|---|
| `licences` | one version of a licence | `country, region, regulator, number, version, services (JSON), valid_from, expires, evidence, state` |
| `market_services` | one open service in one country | Written only by Go live |
| `country_bans` | one ban or lifted ban | The last row for a country counts |
| `legal_approvals` | one version of a rule | An allow rule needs a second person. A block works at once and wins |
| `copy_blocks` | one version of a text | A second person approves it. One changed word is a new version |
| `suppressions` | one address that must not be contacted | A keyed code, not the address. It stays when the person is deleted |
| `sales_stops`, `sales_modes` | a stop, and who may act | The strictest mode wins. The default is manual |
| `outreach_log` | one decision | Cannot be changed or deleted. It holds record numbers, never names |

`suppressed(kind, value)` and `suppress(...)` are in `src/suppression.js`. Leaving the newsletter closes every channel.

Sales outreach is by email. A person can also write on LinkedIn, and records the consent for it. There are no calls, texts or WhatsApp messages. `purpose` is `sales`, or `service` for an email about the person's own meeting.

An address from a supplier also has to be allowed by the terms of that supplier. See [lead-sourcing.md](lead-sourcing.md).

## Customer records

| Table | One row is | Important columns |
|---|---|---|
| `crm_companies` | a company | `name, match, country, type, website, notes, source` |
| `crm_people` | a person | `name, country, region, audience, company_id, zone, source, campaign, inbound, customer_id, opted_out, paused` |
| `crm_points` | an email address, phone number or profile | `kind, value` (encrypted), `code` (keyed code for finding it), `source` |
| `crm_deals` | one product line for one person | `line, stage, interest, owner_kind, owner_id, owner_rev, next_step, worth, decides, stage_at`. `worth` and `decides` are guesses of the salesperson |
| `crm_tags` | one label on one person | `tag` |
| `crm_moves` | one change of stage | `was, stage, admin_id, why` |
| `crm_events` | one line of history | `kind`: `event`, `note`, `consent`, `meeting` or `handover` |
| `crm_tasks` | a follow-up | `title, due, owner, done` |
| `crm_meetings` | a meeting | `host, starts, minutes, status, notes` |
| `consents` | one consent, for one channel and one product | `words, place, proof, given, withdrawn` |
| `outreach_items` | one message | A unique `key`, and `state`: `waiting, sending, sent, blocked, cancelled, failed, unknown` |

Rules that later phases can rely on:

- The numbers of people, companies and deals are never used twice. After a merge, the old number still leads to the new record. Use `getPerson`, `getDeal` and `getCompany`.
- Product lines are `investments, loans, company, partners, education`. Audiences are `private, professional, company, adviser`. A person has at most one open deal for each line.
- Stages are `new, allowed, talking, qualified, meeting, decision, account, customer, closed`. Change them with `move()`, which checks the conditions. `customer` comes only from a real first deposit or loan, and is counted once.
- Change who handles a deal with `transfer(deal, to, rev, admin)`. `rev` is the `owner_rev` that was read. If someone was faster, it fails with 409.
- Write history with `event()`, and follow-ups with `addTask()`.
- Times are UTC in ISO format. Countries are two-letter codes.
- Sales staff see their own deals, the shared queue and what AI handles. The permission `sales_manage` sees all, and is needed for import, export, merging, deleting and the move.

## The move from the old enquiries

**Customer records, Move the old enquiries** copies every enquiry and shows the counts on both sides. The old tables do not change, and copying again adds nothing. The switch is possible only when every count matches. Afterwards, new enquiries still arrive in `sales_leads` and are carried over within a minute, and old links lead to the new records.

## Not built yet

- Email follow-up, the inbox and taking over are described in [inbox-and-email.md](inbox-and-email.md). Other channels pass their own `send` function.
- The check for forbidden claims knows wordings in English, Spanish, Portuguese, French and German. The second person still reads every text.
- Marketing works through the permissions for content and adverts, and a partner has a private page without a login. See [automation-and-reports.md](automation-and-reports.md).
- Companies cannot be merged yet, only people.
- The content calendar and adverts are described in `docs/content-and-ads.md`.
