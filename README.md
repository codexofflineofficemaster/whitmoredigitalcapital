# Whitmore Digital Capital

Phase 1 of whitmoredigitalcapital.com: the public site, learning centre, customer accounts, tickets and chat, the admin area, email and AI modes. It installs as an app on Android and iPhone.

**No money moves in this version.** Investing, loan applications, deposits, withdrawals, ID checks and lead emails are Phase 2. That work starts after Whitmore's licences are found in the public registers.

## Run it

Needs Node 22.13 or newer.

```
npm install
cp .env.example .env        # then set APP_SECRET and SITE_URL
npm run create-admin -- you@example.com "Your Name"
npm start
```

`create-admin` prints a link for setting your password and two-step login. Use it again if the last super admin is ever locked out.

`npm test` runs the checks.

## Put it online

For an Ubuntu or Debian server, follow the steps in [deploy/README.md](deploy/README.md). For anything else:

Use one server that keeps a permanent disk, with HTTPS in front. Set `NODE_ENV=production`, `SITE_URL`, a random `APP_SECRET` of 32 or more characters, `DATA_DIR` on the permanent disk, and `TRUST_PROXY` to the number of proxies in front. Back up `DATA_DIR` and keep `APP_SECRET` somewhere safe. Run a single copy of the app, because the database is one file and login limits are held in memory.

## First steps in admin (`/admin`)

1. **Settings:** legal name, Microsoft email or an email server, countries, social accounts. The postal address is only for newsletter emails and never appears on the website.
2. **AI:** add a key, press "Save and test", then choose a provider and mode for each job.
3. **Pages:** have a lawyer review every page linked from `/legal` before launch. They are drafts.

## Rules built into the code

- The "not open yet" notice (`STATUS` in `src/defaults.js`) shows on every public page and is not an admin setting.
- `src/claims.js` stops pages, plans, articles, emails and replies that claim FDIC cover, promised returns, licences or no risk, or that ask for a payment. It is a wording filter, so people still need to read what they publish.
- Deleting tickets and chats needs its own permission under Team, and complaints can only be deleted by a super admin. Deleted text stays in older backups until those are replaced.
- AI replies that fail that check, or need a person, are saved as drafts in every mode.
- Plans have no return field. Phase 2 works returns out from recorded results and costs.

## Where things are

| Path | What it holds |
| --- | --- |
| `src/channels.js`, `src/conversation.js`, `src/telegram.js`, `src/whatsapp.js` | Messaging apps. A new app needs one file like `telegram.js`, plugged into `channels.js`. Text from these apps is stored encrypted |
| `src/public.js`, `src/account.js`, `src/admin.js` | Pages for visitors, customers and admins |
| `src/ai.js`, `src/tickets.js`, `src/mail.js`, `src/microsoft.js` | AI providers, ticket flow, email in and out |
| `src/rates.js` | Competitor rate tracking |
| `deploy/` | Server install, updates and backups |
| `src/defaults.js`, `content/articles/` | Starting text, plans, settings and guides |
| `src/auth.js`, `src/security.js` | Logins, roles, encryption |
| `public/` | Styles, scripts, fonts, icons and app files |

## Adding starting content later

New plans or guides that should reach sites already running go in a new step at the end of `STEPS` in `src/db.js`. Each step runs once. Edits and deletions made in admin are left alone. Page wording lives in `content/pages/`, `src/copy.js`, `src/more-copy.js` and `src/defaults.js`. A new file in `content/pages/` becomes a new page at its `route`, and appears in admin, search and the site map by itself; text edited in admin wins over both.
