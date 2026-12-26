# Customer documents and signing

- `src/documents.js`: rules, sending, signing, reminders. The top of the file lists the calls for other parts of the app (`issueFor`, `signedFor`, `outstanding`, `onSigned`).
- `src/document-schema.js`: tables, created at every start (not a numbered step in `db.js`). Triggers refuse changes to published versions, sent text and signatures.
- `src/document-copy.js`: starting wording. **Drafts for a lawyer to check.** Used once; later changes are made in admin as new versions.
- `src/document-pdf.js`: the downloadable copy. A PDF, or an HTML file for alphabets the PDF fonts lack.

Sign-up documents go out when the customer confirms their email. Investment and loan agreements go out when the money code asks for them through `src/links.js`, which `src/papers.js` connects when the server starts. A customer signs the sign-up documents before the first investment or loan application.

A signature keeps the exact text, its SHA-256 fingerprint, name, role, time, IP address, browser and how the person was confirmed, sealed with `APP_SECRET`. Changing `APP_SECRET` makes old records show as not matching, so keep it with the backups.

Closing an account deletes unsigned documents and keeps signed ones, no longer linked to an account.
