# Lead sources and consent

Phase 5 of the sales plan: finding companies and people, and keeping the source and the consent of each one. It builds on [sales-records.md](sales-records.md).

**No real supplier is connected.** What works today is practice with invented data, files from suppliers and registers, lists from events and partners, and the rules around them. Nothing here sends a message or gives permission to contact anyone.

## For the team

| Page | What it is for | Who |
|---|---|---|
| Lead sources, Search | Look for companies and people, and save the ones you choose | Sales manager |
| Lists and consent | Lists from an event, a partner, or a supplier or register (CSV) | Sales manager |
| Partners | Licensed partners, their links, and personal links of customers | Sales manager |
| Sources and costs | Credits, monthly limits, stopping a source, removing its data | Sales manager |
| Supplier terms | What each supplier or register allows | Permission "rules" |

### Practice

Press **Start practice** on the Search page. The two practice sources never go online, work while everything is switched off, and can never lead to contact. To clean up, open **Sources and costs** and remove everything from both.

### Before a real supplier is used

1. Ask the supplier in writing whether it accepts this business, including crypto, and this use, and how long results may be kept. The plan found that Apollo may restrict crypto businesses, wants clear consent from each person before marketing email, and does not count its own data as consent.
2. Record the terms under **Supplier terms**. A second person confirms them.
3. Set a monthly limit under **Sources and costs**. It starts at 0, so nothing can be spent by accident.
4. A super admin presses **Go live**. "Lead sources" is one of the switches there. It stays off until a licence for outreach and confirmed terms exist.

People from outside data are saved only for countries with a licence for outreach that is live and a confirmed lawyer's approval. They can only be advisers or companies, never private people.

### Lists from an event

In the column `agreed`, write the channels the person said yes to. Each one is saved as its own consent with the day, the place, the exact words and where the proof is. Someone who opted out before is skipped.

## Rules

- **An address needs two permissions.** `mayContact()` asks the lawyer's rule and then the terms of the source, for the address that would really be used. The terms say no, only with consent, or yes, for each channel. New terms count at once for addresses we already have. The limit ends when the person gives us the same address.
- **Our own values are never replaced.** A source fills gaps only. What it said is still listed, marked "not used".
- **Details go when their time is over.** Every hour, `leadsDue()` removes what may not be kept longer, and the values that came only from there. Someone we know only from that source is deleted. Someone who wrote to us, agreed, met us or has an account stays, as do values that another source also gave. The country stays too. If a message was sent to a removed address, the message goes with it, and the entry in the outreach log stays.
- **An opt-out wins.** If a supplier returns an address that opted out, it is not saved.
- **Costs.** The most a request can cost is set aside first. The team is told once at 80%, and nothing is asked past 100%. Without a clear answer the credits stay counted. After three failures in a row the source stops, and the others go on.
- **A partner** needs a written agreement and a licence that was checked in the last 365 days, or its link and lists stop. Nothing is paid for referrals.

## Tables (`src/leads-schema.js`)

| Table | One row is |
|---|---|
| `data_sources` | one version of the terms of one source. It cannot be changed. `source` is the number that stays the same in every version |
| `lead_limits` | the monthly limit and the stop of one source |
| `lead_calls` | one request, with its credits. The same `key` is never asked twice |
| `lead_results` | one search result, encrypted, for seven days |
| `lead_facts` | one detail of one person or company from one source: `field, value` (encrypted), `used, ours, source, terms_id, call_id, batch_id, ref, got, keep_until` |
| `lead_batches` | one imported list, with the words and proof of the consent |
| `lead_partners`, `lead_referrals` | a partner, and a personal link |
| `point_checks` | the last check of an address, under its keyed code |

## Connecting a supplier

Add one file to `src/connectors/` with the shape described in `src/connectors/index.js`, and register it there. Keep its key in the encrypted settings (`SECRET` in `src/db.js`). It then appears under Supplier terms. The connector only asks and translates: terms, limits, time limits, stopping and saving are the same for all of them. Sending and receiving messages belongs to the email and telephone connections, not to these.

## Not built yet

- Connections to Apollo or any other real supplier or register.
- The email service's own rule about cold outreach. That belongs to the email phase. The plan notes that Resend bans it.
- Telling people that we got their details from someone else. Many countries require it within a month, so ask the lawyer before the first real import.
- A link to the partner's own page where people agree. The partner sends a list with the consent.
