# Content calendar and adverts

This is phase 7 of the sales plan. It builds on `docs/sales-records.md`. Everything is off until Go live, and every advert and social network is a practice one: it shows nothing to anyone and costs nothing.

## For the team

**Content calendar** (permission "Pages and articles") holds guides, videos, webinars, posts, newsletters and landing pages.

1. Add an item, with an owner, an audience and a country.
2. Write the words, or let AI draft them from **Checked sources**. The risk text is added at the end by itself.
3. Someone else, with the permission for wording, approves exactly those words. Whoever wrote them, or asked AI for them, cannot.
4. Publish, or choose a day. The page lists what is still missing.

A landing page is for one audience in one country. "Copy it for another audience, country or language" makes the next one, which needs its own approval. Give them the same campaign word to compare them side by side. The page shows the licence from the licence record. The words may not mention one.

A published page asks at every visit whether it may still be open. It closes by itself when the licence, the legal approval, the wording or Go live ends. New words wait for approval while the approved version stays in place.

A newsletter only becomes a draft under Newsletters, and a person sends it there. Videos and webinars are put up by a person, who adds the link.

**Adverts** (permission "Adverts") needs all of this before a campaign can start:

- a published landing page, and an approved advert
- a legal approval that includes the channel "Advert"
- the rule of the network, recorded by one person and confirmed by another under **What the networks allow**
- a daily and a monthly limit, a monthly budget for the network, and one for the whole company, which only a super admin sets. A budget of zero allows nothing.
- the switch "Adverts", which Go live turns on only when a real network is connected

A warning comes at 80% of any limit. At 100% of the daily limit the campaign rests until the next day (UTC). At 100% of a monthly limit it stops until a person starts it again. Networks report with a delay, so the last charges can go a little over. Each network also gets the limit as its own daily cap. "Try the spending limits" shows all of this with made-up charges.

A campaign also stops when anything on the list above ends, when someone presses Stop, and when the network has not reported spending for three hours. If the network does not confirm the stop, the page says so and the system tries again every minute.

AI suggests changes. A person presses the button for each one.

## What the networks say

Read on 27 December 2026. Read them again before spending.

- **[Google](https://support.google.com/adspolicy/answer/14009787):** crypto loans are listed as not allowed. Certificates are for exchanges, wallets and coin trusts, so investment plans need a written answer. Education is possible without investment advice, tips or calculators.
- **[Meta](https://transparency.meta.com/policies/ad-standards/restricted-goods-services/cryptocurrency-products-and-services):** written permission and a recognised licence. The page now names borrowing and lending of crypto, which the plan said was unclear.
- **LinkedIn and X:** not checked. They are closed like the others until a rule is recorded.

## For developers

| File | What it does |
|---|---|
| `src/content.js` | Items, words, the check before publishing, posts, sources, comments |
| `src/campaigns.js` | Campaigns, spending, limits. `decide()` is the only place that compares spending with limits |
| `src/ad-networks.js` | The interface, the connections, the network rules and the practice networks |
| `src/content-web.js` | The admin pages and `/p/...` |
| `src/content-copy.js` | Risk texts and page frame in five languages |

To connect a real network, call `connect('google', adapter)` with the functions described at the top of `src/ad-networks.js`. Amounts are whole US cents and days are UTC, so the adapter converts. Keep its keys encrypted (`SECRET` in `src/db.js`). Pass incoming comments to `receive()`, which checks the signature and keeps each event once. There is no public address for them yet.

- `mayPublish()` has a new channel, `social`, for posts. A stop for `channel:advert` or `campaign:ad-7` works on adverts.
- A post whose fate is not known is never sent again by itself. A person says whether it arrived.
- A post about anything but general education needs a network that can limit it to chosen countries.
- Advert spending is kept in `ad_spend`. Channels and the sales reports use the same sum (`src/spend.js`): what a network reported counts before what the team typed in for the same channel.

## Not built yet

- Connections to real networks. Each needs an account, its approval and a developer.
- The translated risk texts were written by AI. A person who reads the language approves them with each page.
- Replies to comments are written on the network itself.
