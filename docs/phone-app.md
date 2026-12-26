# The phone app

The website installs as an app from the browser (iPhone, Android, computer). There is no App Store or Google Play version.

- **What a phone keeps.** Only the files listed in `src/app-shell.js` (styles, scripts, fonts, pictures) and the offline page. The server writes the exact list into `/sw.js`. When any of them changes, phones fetch the new set by themselves. Add a new style or script that every page loads to `KEEP`.
- **What it never keeps.** Pages, balances, prices, documents. Without a connection the app says so and shows no figures.
- **Old figures.** An account page that comes back after 30 seconds in the background is loaded again. A page with a form is not, because that would lose what is being written; it shows the time it was loaded and a Refresh button. `data-live` on `<body>` marks pages that are safe to load again. Pages that answer a form do not have it.
- **Sending without a connection.** A form is held back when the phone knows it is offline. When the connection drops while sending, the offline page says that it may have arrived.
- **Lighter files.** `scripts/build-phone.py` makes the smaller heading font, grain, seal and iPhone opening pictures from the full ones.
