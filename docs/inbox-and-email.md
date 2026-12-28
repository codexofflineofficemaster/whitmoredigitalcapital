# Inbox and email follow-up

Sales phases 3 and 4. No sales email and no automatic reviewed answer leaves until a super admin presses **Go live**, and no campaign email while no email is set up under Settings. The inbox itself works after a deploy, because it only sorts what people write to us and lets staff answer. The formats of phases 1 and 2 are in [sales-records.md](sales-records.md).

## Who answers

One person or AI answers, never both. `src/ownership.js` is the only place that decides, for every channel.

| Function | What it does |
|---|---|
| `active(ref)` | Who answers now: `{ kind, id, name, rev, hold, handback }`. `ref` is `{ ticket }`, `{ deal }` or both |
| `mayAnswer(ref, actor, rev)` | An empty string, or why this actor may not send. Ask in the same step as sending |
| `takeOver(ref, admin, rev)` | AI is silent for this person on every channel, and what it had waiting is cancelled |
| `giveBack(ref, admin, { goal, limits, summary, until, rev })` | AI gets the goal, the limits and a summary, for at most 90 days |
| `needPerson(ticketId, why)` | AI stops until a person has looked |

`rev` changes with every change of hands. Someone who acts on an old page gets an answer with 409. When the time for AI ends, it stops and a person gets a task.

## The inbox

**Inbox** shows contact forms, chats, emails and booked meetings about sales. Messages stay on their ticket. A row in `inbox` links the ticket or booking to a person and a deal.

- Plain rules sort each message: interested, question, not now, wrong person, stop, complaint. They work while every AI is off, and a person can correct them. AI may help to sort only when the mode is not Manual.
- **Stop** closes every channel. A complaint moves to Complaints and fraud to Security.
- A complaint, a legal or tax question, distress, money already sent and suspected fraud stop AI and pause all selling to that person. Asking for a person only stops AI.
- After `inbox_hours` (4) without an answer, the one who handles it gets a reminder, and later the managers do. AI does not start because a person is slow.
- AI sends only **reviewed answers**: approved texts, chosen by phrases. That needs the mode AI-run, a deal that AI handles, one clear question, and a yes from `mayContact()`. In Assisted mode the text is laid ready for a person.
- The brief is at `/admin/crm/brief/meeting/<id>`, and `/admin/crm/brief/call/<id>` for a booking from the old website page. Other parts add to it with `addToBrief()` in `src/inbox.js`.

The sorting rules know English, and the words for stop, complaint and a few others in Spanish, Portuguese, French and German. Anything else counts as a question, so a person reads it.

## Email campaigns

A campaign has up to five steps. Each step uses an approved text whose first line is the subject (`Subject: ...`). Only `{{name}}` is filled in.

1. Someone from sales adds deals to the campaign.
2. When a step is due, the message waits under **Approve emails**. The one who handles the deal approves, skips, changes or stops it. Changed words need a second person.
3. `mayContact()` and the email rules are asked at the approval and again just before sending.

An answer, a booking, an opt-out, a complaint or a bounce ends the follow-up at once. This is worked out from the records each time, so a restart or a missed event changes nothing. If the server stops while an email is leaving, the email is marked as not known, and a person decides. It is never sent again by itself.

A campaign pauses itself above its limits for bounces, spam reports and opt-outs. Bounces and opt-outs count from 20 emails, or from the third one.

## One email to one person

`/admin/crm/letters`, in `src/letters.js`. An approved text leaves within minutes. Someone's own words are saved under Approved words, wait for a second person, and then leave by themselves. The same checks as for campaigns run when the email is prepared and again just before it leaves. An answer, an opt-out, a change of hands or a refusal stops it, and the writer gets a follow-up that says why. When nobody knows whether it arrived, a person decides on the page of the person.

## Cold email

Cold means that the person did not contact us and did not agree. It has its own switch and needs all of these: a super admin asked for it, the email service allows it, the campaign names the agreement with the address supplier, a legal approval covers the product, audience and country, and a person approved the message. It is never for private people.

Our own email sends none, unless a super admin allows a small number a day under **Email campaigns, Sending** (`first_day_max`, 0 at the start, 20 at most). When the number is used up, the rest waits for another day. Too many first emails can harm the good name of the domain, and with it the emails about accounts.

## The email service

**Email campaigns, Sending** shows how sales emails leave. By default they use the email that is already set up under Settings: the email server (SMTP) first, or else the Microsoft 365 mailbox, the same as newsletters. Go live then needs only that email, on our own domain, and a postal address. The daily limit of a campaign starts at 25, because these emails share the good name of the address with emails about accounts. [Microsoft allows 30 emails a minute and 10,000 a day](https://learn.microsoft.com/en-us/office365/servicedescriptions/exchange-online-service-description/exchange-online-limits) for each mailbox and advises a separate service for bulk email.

A bounce counts when the report comes back to the mailbox that the website reads. Spam complaints are not reported this way. Through Microsoft 365 the header for the unsubscribe button of a mail program may be lost. The unsubscribe link in the email itself always works.

A separate service, Resend, is optional. With it, email follow-up turns on with Go live only when there is a key, a signing secret, a postal address, a sender on a subdomain of its own, and SPF, DKIM and DMARC are found. Reports arrive at `/hooks/sales-mail`.

Resend asks that every receiver agreed first, so each person needs a recorded consent. [Its rules](https://resend.com/legal/acceptable-use) also forbid some loans and investment offers. Ask Resend whether it accepts Whitmore before going live.

## Tables

`sales_letters` holds one row for each email to one person: `state` is `review`, `ready` or `stopped`, and `item_id` leads to its row in `outreach_items`.

| Table | One row is |
|---|---|
| `inbox` | a conversation, or a booking from the old website page, with its label and risk |
| `inbox_questions` | a question that someone asked, and whether it was answered |
| `ai_handbacks` | one time that a person gave work back to AI |
| `reviewed_answers` | the phrases for one approved text |
| `campaigns`, `campaign_steps` | a campaign and its steps |
| `campaign_people` | one person's place in a campaign: active, stopped or finished |
| `mail_reviews` | one message on the approval list. `again` counts new tries that a person asked for |
| `campaign_marks` | one delivery, bounce, spam report or opt-out. Each counts once |
| `mail_dead` | an address that bounced, as a keyed code |

`src/signals.js` tells other parts what happened: `message`, `reply`, `owner` and `merged`.

## One inbox for support and sales

- `/admin/inbox` is the only list, for everyone with the permission for tickets or for sales. Someone with only sales sees sales conversations that are free, their own or handled by AI.
- `/admin/tickets/<number>` is the only page of a conversation. `/admin/tickets` and `/admin/inbox/<row>` lead there. Both are in `src/desk-web.js`.
- Every answer follows the rules in `src/ownership.js`, whoever writes it. Complaints and security keep their own steps.
- Live chat stays apart, because it is the app that staff install on a phone. It shows the same conversations. Complaints stay apart because of their legal deadlines.
- `/admin/today` is the one daily page. The old enquiries are joined with the customer records at the first start after the update, if every count matches (`joinLists` in `src/crm.js`). The old rows stay in the database. If a count differs, nothing switches, and a sales manager sees a link on Today.
