# Safety and support

## Set up, in this order

1. **Settings:** fill in "Email your team about new tickets at". Fraud alerts, late complaints and failed backups are emailed there too.
2. **Backups:** connect storage from a company other than your hosting company, save the recovery code and type it back.
3. **Support hours:** choose the time zone, days and public holidays. The update puts in 24 hours from Monday to Saturday, closed on Sunday, in US Central time. It does so once, and never replaces hours that someone saved or removed.
4. **Team:** tick "Fraud alerts" for the people who may decide them.

## Fraud monitoring

`src/fraud.js` checks logins, account changes, real deposits and real withdrawals every minute. The rules and their levels are in `RULES`, and a super admin can change the limits on the page.

- One serious alert, or two lesser ones, hold a withdrawal. `reviewWithdrawal` in `src/money.js` refuses to approve or complete it until each alert is decided. Rejecting is always possible.
- A person decides, and must write why. The decision is kept, and a decided alert is not raised again.
- A network address is never stored, only a code made from it. Login records are deleted after 90 days.
- Bank withdrawals are compared by the real account number, not the short label that lists show. Money converted on its way out is compared by its value.

## Complaints

Any ticket marked "Complaint" gets a record. The limits (2, 15 and 35 working days) are in `LIMITS` in `src/complaints.js` and are promised on `/complaints`, so change both together. Working days are Monday to Friday, without the closed days under Support hours.

## Status page

`/status` checks each part every five minutes and keeps 90 days. A gap counts as time when the website did not work. `/status.json` holds the same facts for tools. The page is on the same server, so it cannot tell anyone that the server is down: use an outside monitor on `/healthz` for that.

## Off-site backups

A copy each day, a restore test each week. The database is compressed and encrypted (AES-256-GCM) before it leaves the server. The newest 30 copies are kept, and the last one of each of the past 12 months. Restoring is in `deploy/README.md`. If the storage company offers it, turn on versioning or object lock, so that someone who breaks into the server cannot delete the copies.

## Still needed from outside

An independent security test, by a firm that did not build this. Give them a copy of the site on a separate server with made-up data, and ask them to cover: login and two-step login, the admin roles, deposits and the NOWPayments webhook, withdrawals and the two-person rule, identity documents, file uploads, and the server setup.
