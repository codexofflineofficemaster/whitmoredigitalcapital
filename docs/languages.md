# Other languages

The website, the customer account and the emails come in English, Spanish, Brazilian Portuguese, French and German. English is the version that counts.

- **How it works.** Pages are written in English only. `src/i18n` translates the finished page just before it is sent, sentence by sentence. A page in Spanish has the address of the English page with `/es` in front, and the same routes serve it.
- **The words** are in `content/i18n/<code>.json`, as English sentence and translation. Links and bold inside a sentence are written as `<a>`, `<b>` and so on, in the order they appear. An entry with example figures ("3 months") also serves other figures, and `{a}` stands for any text. Months, dates and country names are made by the system.
- **After changing English text**, the changed sentence shows in English until it is translated. Admin, Languages lists it once somebody has opened the page. A test checks that the main pages stay complete, so add the new sentences to the four files.
- **What the browser writes** (chat, calculators, messages) is translated by `public/translate.js` with the same words. A new script in `public` for customers is picked up by itself. A script for the team goes on the `TEAM` list in `src/i18n/index.js`.
- **What is never translated:** anything inside `translate="no"`. Put it around text that a person wrote, names and signed documents. Agreements are always shown and signed in English, with a note. Admin is in English.
- **Legal pages** (`LEGAL` in `src/i18n/index.js`) stay in English with a note, and the AI job never touches them. When a lawyer has approved a translation, enter it under Admin, Languages by searching for the sentence.
- **Search engines** get a page in another language only when nine tenths of it is translated. The others carry `noindex`.
- **Add a language:** Admin, Languages. It needs an AI provider. AI translations are saved as not checked, and every page says so until someone ticks that a person has read them. The list of possible languages is `LANGUAGES`. All of them read from left to right; Arabic or Hebrew would need changes to the styles first.
- **Numbers** stay in the English form (1,000.50) everywhere. Pages with an amount to fill in say so, and "1,50" is refused rather than read as 150.
- **Phone.** `translate.js` and `languages.css` are on the `KEEP` list. The offline page carries its own words in `public/offline.js`.
