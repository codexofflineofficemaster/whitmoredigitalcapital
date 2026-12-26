# Identity checks, sanctions checks and the proof pages

Everything runs on our own server. No name, document or address of a customer is sent to another company, and AI is never used.

## Before the first customer

1. Under **My account** in the admin area, press **Let me do identity checks**. A super admin does not have this permission until then. It needs two-step login.
2. Open **Sanctions and payments** and see that all four lists were read. The server must be able to reach:
   `sanctionslistservice.ofac.treas.gov`, `sanctionslist.fcdo.gov.uk`, `webgate.ec.europa.eu`, `scsanctions.un.org` and `unsolprodfiles.blob.core.windows.net` (the United Nations site sends the download there).
3. Keep a safe copy of `APP_SECRET` (and `WHITMORE_KYC_KEY`, if you set one). Stored documents cannot be opened without it.

## Identity checks

- A person answers questions and sends an identity document, a photo of themselves holding a code, and a proof of address. A company also names its directors and owners and sends its papers.
- A reviewer looks at everything, ticks every point and rates the risk. Nothing is approved automatically.
- A check runs out after 6, 12 or 24 months depending on the risk, or when the document expires. The customer is then asked again.
- **A customer needs an approved check before a new deposit address is given.** Money that arrives anyway is always recorded, and marked for review.
- Converting money, joining a plan, sending a loan application and pledging for a new loan need it too. Adding security to a running loan, repaying and withdrawing do not.
- A loan is checked like a payment when it is approved, and cannot be paid out while that check is open.
- A withdrawal cannot be approved or completed while its check is open.

## Sanctions lists

- The lists of the United States, the United Kingdom, the European Union and the United Nations are read once a day. If a list is older than seven days, nobody can be approved and every payment waits for a person.
- Every customer is compared again when a list changes. A close name is a possible match, and a reviewer decides.
- Crypto addresses are compared with the addresses named on the lists. **The wider history of a wallet is not checked.** That needs a paid service.
- For a bank withdrawal, the account holder and the bank are compared with the lists. An account in another name, or one that two customers use, waits for a reviewer.
- The customer is never told about a possible match. Telling them can be against the law.

## Compliance and proof pages

- Everything is entered at **Compliance and proof pages** in the admin area. Nothing is filled in by the software.
- A page is on the website once something on it is published. One button hides all four pages. Identity and sanctions checks stay on.
- Published accounts, reserves and results cannot be changed or deleted, not even in the database. A correction appears beside the first figure, with the reason.
- Investment plans follow the published monthly results, also while the pages are hidden. A correction is worked through every later month.
