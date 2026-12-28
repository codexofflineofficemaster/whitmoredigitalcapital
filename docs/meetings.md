# Meetings

Sales are by email only. The platform makes no calls and sends no texts or WhatsApp messages of its own, and the website does not offer a call. If someone wants to talk, a member of the team agrees on a time with them by email. How they then talk is up to that person, outside the platform.

Website chat, Telegram and WhatsApp stay for support, where the customer writes first.

## Planning a meeting

1. Agree on a time by email.
2. Open the customer record and choose **Plan the meeting**. Fill in the time, who holds it, and the place or link.
3. Tick "Send them the invitation and reminders by email". The email shows the time in the person's own time zone. Reminders go out a day before and an hour before.

The link in the email opens `/meeting/<id>`. There the person can add the meeting to a calendar, cancel it or ask for another time. The last two become a task for whoever holds it. Each invitation is checked with `mayContact()`, so an opt-out, a banned country and the stop button count. Nothing leaves before Go live.

One person cannot have two meetings at the same time, and what is in their own calendar counts too.

## Meeting setup (`/admin/meetings`)

- **What to handle:** the products and countries of each salesperson. New deals are shared out by it.
- **Office:** the time zone (`calls_zone`, an old name) and the days until the first follow-up. This needs the settings permission.
- **Calendar:** each salesperson connects their own Google or Microsoft calendar. We read when they are busy, never why, and write our meetings there without the customer's name. If a calendar cannot be reached, the last known busy times still count. The app keys need the settings permission.

## Notes

After a meeting, the salesperson writes notes or lets AI tidy them. They count after the salesperson ticks that they are right. Then the next step becomes a task, and the next brief shows them.

## What was there before

Until December 2026 people could book a call on the website, and there were calls, texts and a quality review of calls. When the server starts after the update:

- Bookings that are still to come become meetings, once. The host gets a task to write where the meeting takes place. The link in the old email leads to the meeting.
- `/book-a-call` leads to the contact page.
- The settings of the phone supplier are deleted. Its tables are deleted if they are empty, and stay if they hold anything.
- `sales_calls` keeps past bookings for the reports and for a person's data export. Nothing is added to it.

## Tables

| Table | One row is |
|---|---|
| `crm_meetings` | a meeting, with its time, host, place and reminders |
| `meeting_hosts` | what one salesperson handles |
| `meeting_calendars`, `meeting_busy`, `meeting_links` | a calendar, its busy times and our entries |
| `meeting_notes` | the notes of a meeting, encrypted |

## Not done

Nothing was tried with a real Google or Microsoft account. The tests use a simulation and stand-ins.
