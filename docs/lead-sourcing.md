# Lead sources and consent

Phase 5 of the sales plan: finding companies and people, and keeping the source and the consent of each one. It builds on [sales-records.md](sales-records.md).

Six lead services can be connected with a key: Apollo, Seamless.AI, Hunter.io, Lusha, RocketReach and People Data Labs. **None of them has been tried with a real key yet.** The connections follow their documentation as read on 28 December 2026, and the tests play back answers in that shape. Nothing here sends a message or gives permission to contact anyone.

Four free sources need no key: OpenStreetMap (companies of one kind in one city), the GLEIF register, a web search through the connected AI, and company websites (the general address of an office, such as info@). They find companies, never private people. **None of them has been asked for real yet**, only with played back answers. The website reader keeps to `robots.txt`, and leaves out addresses that say they want no advertising. Google Maps does not allow keeping its results, and Google closes its search service for other websites, so neither is used.

## For the team

| Page | What it is for | Who |
|---|---|---|
| Find new customers, Search | Look for companies and people, and save the ones you choose. Sales staff see their own searches, managers all | Sales staff |
| Lead services | Each service: its key, its written yes, its monthly limit | Key and limit: sales manager. Written yes: permission "rules" |
| Lists and consent | Lists from an event, a partner, or a supplier or register (CSV) | Sales manager |
| Partners | Licensed partners, their links, and personal links of customers | Sales manager |
| Sources and costs | Credits, monthly limits, stopping a source, removing its data | Sales manager |
| Supplier terms | What each supplier or register allows | Permission "rules" |

### Practice

Press **Start practice** on the Search page. The two practice sources never go online, work while everything is switched off, and can never lead to contact. To clean up, open **Sources and costs** and remove everything from both.

### Connecting a service

All of it is on **Lead services** (`/admin/leads/services`):

1. Paste the key. It is tested with a free request where the service has one, stored encrypted, and never shown again. A key that the service refuses is not saved.
2. Send the service the ready-made question, and record its written yes, with the number of days we may keep results and the monthly limit. The link, the uses and the email rule of each service are filled in already.
3. A second person with the permission "rules" confirms it.
4. A super admin presses **Go live**. "Lead sources" is one of the switches there. It stays off until a licence for outreach and confirmed terms exist.

**Supplier terms** has every detail, and takes registers and suppliers that only send files.

A search for people needs a country, and is refused before anything is asked or paid while nobody there could be saved.

| Service | Finds | Credits we set aside | What to know (read on 28 December 2026) |
|---|---|---|---|
| Apollo | companies, people | company page 1, people search 0, details 1 | May restrict crypto businesses. Wants consent before marketing email, and says its data is not consent, so email is set to "only if the person agreed". Hides surnames until the details are bought |
| Seamless.AI | companies, people | search 1 (not documented, counted to be safe), details 1 | Needs its Public API licence. All data must be deleted when the contract ends |
| Hunter.io | companies, people inside one company, address check | companies 0, people up to 10, address 1, check 1 | No selling to private people |
| Lusha | people | search up to 2, address up to 2 | No selling to private people, no credit decisions. Gives an address only for people from its own search |
| RocketReach | people | search 0, lookup 1 | Stop using the data when the subscription ends. The fields of a lookup are not fully documented |
| People Data Labs | people | 10 for a search, 1 for one person | Its contract could not be read. The free plan hides addresses |

Not connected, with the reason on the page: ZoomInfo, Cognism, Snov.io and Clay.

People from outside data are saved only for countries with a licence for outreach that is live and a confirmed lawyer's approval. They can only be advisers or companies, never private people.

### Lists from an event

In the column `agreed`, write the channels the person said yes to. Each one is saved as its own consent with the day, the place, the exact words and where the proof is. Someone who opted out before is skipped.

## Rules

- **An address needs two permissions.** `mayContact()` asks the lawyer's rule and then the terms of the source, for the address that would really be used. The terms say no, only with consent, or yes, for each channel. New terms count at once for addresses we already have. The limit ends when the person gives us the same address.
- **Our own values are never replaced.** A source fills gaps only. What it said is still listed, marked "not used".
- **Details go when their time is over.** Every hour, `leadsDue()` removes what may not be kept longer, and the values that came only from there. Someone we know only from that source is deleted. Someone who wrote to us, agreed, met us or has an account stays, as do values that another source also gave. The country stays too. If a message was sent to a removed address, the message goes with it, and the entry in the outreach log stays.
- **The address is bought before the person is saved.** The country and address that come with it are checked first. If the service names a banned or closed country, nobody is saved.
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

Add one file to `src/connectors/` with the shape described in `src/connectors/index.js`, and register it there. Put the name of its key in `SETTINGS` (`src/defaults.js`) and `SECRET` (`src/db.js`). It then appears under Lead services by itself. The connector only asks and translates: terms, limits, time limits, stopping and saving are the same for all of them. `call()` in `http.js` sends the key in a header, never follows a redirect, and turns errors into plain words. Sending and receiving messages belongs to the email connection, not to these.

## Not built yet

- Company registers of single countries. A file from one can be imported.
- A first search with a real key at each service.
- Phone numbers. The services sell them, but the team contacts people by email only.
- The email service's own rule about cold outreach. That belongs to the email phase. The plan notes that Resend bans it.
- Telling people that we got their details from someone else. Many countries require it within a month, so ask the lawyer before the first real import.
- A link to the partner's own page where people agree. The partner sends a list with the consent.
