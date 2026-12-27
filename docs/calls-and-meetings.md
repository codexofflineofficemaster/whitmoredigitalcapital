# Calls, texts and meetings

Phase 6 of the sales department. Everything here is off until a super admin presses **Go live**, and Go live refuses while the supplier is the simulation, a key is missing or no monthly budget is set. Until then, calls and texts go to a simulation that reaches nobody.

## Before Go live

| What | Where | Who gives it |
|---|---|---|
| Twilio account, auth token, phone number, monthly budget | Phone settings | Whoever pays for the phone account |
| The web addresses that Twilio must call | Phone settings, "Addresses to enter at the supplier" | Copy them into Twilio |
| How many days recordings are kept. Empty means nothing can be recorded | Phone settings | The lawyer |
| Twilio's written approval for sales texts, and Meta's for WhatsApp. One person records it, a second confirms it | Phone settings | The supplier |
| WhatsApp templates that Meta approved, with the same words as our approved text | Phone settings | Meta |
| Answers from the national do-not-call lists | Phone settings | The official service of each country |
| Google and Microsoft app keys, for calendars | Meeting setup | The company's Google and Microsoft accounts |
| Each salesperson's phone, products, languages, countries and hours | Meeting setup | The salesperson or a manager |
| Approved call scripts and texts | Sales wording | Two people |

## Rules for each contact

`src/phone-rules.js` adds these to `mayContact()`. They are asked when a call or text is prepared, again before it is sent, and for a call once more when the salesperson picks up.

- **National lists.** A number in the United States or Canada needs an answer from the national list that is at most 31 days old, and one in the United Kingdom at most 28 (the UK figure was not confirmed at the source). The number counts as well as the country, so a US number of someone in Germany is checked too. The days are a setting, and a lawyer should confirm them.
- **Hours.** The quiet hours follow the clock where the person lives. In Canada the legal hours count as well: 9:00 to 21:30, and 10:00 to 18:00 at the weekend. With an unknown time zone nobody is called.
- **Calls.** Only people phone out, never AI. A script says who calls, why and what the risks are, and may not ask for a password, a code, a recovery phrase or a payment.
- **Texts.** A sales text needs the supplier's approval, the name Whitmore and the word STOP. Sales texts to the United States and Canada are always refused, because Twilio allows investing and crypto companies only service texts there.
- **WhatsApp.** A first message needs Meta's approval and a template.

STOP, or a no on the phone, closes every channel and cancels what is waiting. A wrong number closes the phone channels only.

## A call

The salesperson presses Call. Their own phone rings first, they press a key, and then the customer is connected. Pressing twice makes one call. A call that could not start is never made later by itself.

Recording starts only after the salesperson confirms that everyone agreed. One no ends it for the whole call. The hourly job deletes recordings at the supplier when their time is over, or when the customer record is deleted.

Calls that come in go to whoever handles the person, or to those on duty. AI answers only if that is chosen in Phone settings and the mode for phone calls is AI-run. It says first that it is AI. It passes the call on when the caller asks for a person, complains, mentions fraud or is not understood, and then stays silent. A missed call becomes a task.

## Meetings

A free time is shown only if someone with the right product, language and country is free then. Among those, the one with the fewest calls gets it. The database refuses two bookings for one person at one time. Hours follow the clock of each salesperson, also when it changes in spring and autumn.

From a connected calendar we read only when someone is busy. We write our own entries there without the customer's name. If a calendar cannot be reached, the last known busy times still count.

Reminders by text go only to people who ticked the box, once, an hour before. They do not go out for a moved or cancelled meeting. Notes count after the salesperson ticks that they are right. Then the next step becomes a task, and the next brief shows them.

Each week the same number of calls is picked for every salesperson, whatever the result was. Nobody reviews their own.

## Money and trouble

Calls and texts are counted with the prices in Phone settings. The team is warned at 80% of the budget, and everything stops at 100%. The real bill may differ, so set a limit at the supplier too.

If the supplier has trouble, its queue waits and the others carry on. If it is unclear whether a message went out, it is marked "unknown" and is never sent again by itself. Every request from Twilio must carry the right signature, and each counts once.

## Tables

| Table | One row is |
|---|---|
| `phone_calls` | a call, in or out. Notes are encrypted |
| `phone_recordings` | a recording at the supplier, and when it is deleted |
| `phone_events` | one request from the supplier, so that it counts once |
| `phone_costs` | what one call or text cost |
| `phone_checks` | the answer of one national list for one number, as a keyed code |
| `channel_permits` | a supplier's written approval |
| `whatsapp_templates` | a template and the text it belongs to |
| `meeting_hosts`, `meeting_calendars`, `meeting_busy`, `meeting_links` | how each salesperson works, their calendar, busy times and our entries |
| `meeting_notes`, `call_reviews` | notes, and quality reviews |

Texts and WhatsApp messages are rows in `outreach_items`. A person's data export and deletion include all of this.

## Not done

- Nothing was tried with a real Twilio, Google, Microsoft or Meta account. The tests use a simulation and stand-ins. Make a test call and a test text to your own phone before Go live.
- National lists are compared by downloading and uploading a sheet, not by a direct connection.
- Other countries have calling rules that are not listed here. The legal approval for each country decides if calls are allowed.
