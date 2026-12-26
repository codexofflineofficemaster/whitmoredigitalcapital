import { app } from './app.js';
import { PORT, HOST } from './env.js';
import { run, one } from './db.js';
import { flushOutbox, pollInbox } from './mail.js';
import { checkDue } from './rates.js';
import { refreshPrices, refreshCharts, refreshNews, refreshFx } from './market.js';
import { closeQuiet } from './chat.js';
import { start as startTelegram } from './telegram.js';
import { forget } from './whatsapp.js';
import { resume } from './channels.js';
import { sendDue } from './newsletter.js';
import { weeklyGuide } from './guides.js';
import { refreshDue, minimumsDue } from './money.js';
import { complianceDue } from './compliance.js';
import { investDue } from './invest.js';
import { loansDue } from './loans.js';
import { keepDay } from './statements.js';
import { requestsDue } from './company.js';
import { submitChanges } from './seo.js';
import { openTicket, addMessage, answer } from './tickets.js';

const every = (ms, f) => setInterval(() => Promise.resolve(f()).catch((e) => console.error(e.message)), ms);
every(5e3, flushOutbox);
every(60e3, () => pollInbox({ openTicket, addMessage, answer }));
every(60e3, sendDue);
every(60e3, refreshDue);
every(60e3, investDue);
every(60e3, loansDue);
every(36e5, requestsDue);
every(6e5, keepDay);
every(36e5, minimumsDue);
every(36e5, () => complianceDue()); setTimeout(() => complianceDue().catch((e) => console.error(e.message)), 15e3);
every(36e5, closeQuiet);
every(36e5, checkDue);
every(36e5, forget);
every(36e5, weeklyGuide);
every(6 * 36e5, submitChanges); setTimeout(submitChanges, 60e3);
every(36e5, () => { run('DELETE FROM sessions WHERE expires<?', Date.now()); run('DELETE FROM tokens WHERE expires<?', Date.now()); });
// Each job starts with the app, then repeats. A failed source keeps its last good answer.
for (const [ms, f] of [[60e3, refreshPrices], [15 * 60e3, refreshCharts], [10 * 60e3, refreshNews], [6 * 36e5, refreshFx]]) { every(ms, f); f(); }
startTelegram(); resume();
app.listen(PORT, HOST, () => {
  console.log(`Whitmore is running on port ${PORT}`);
  if (!one('SELECT 1 FROM admins')) console.log('No admins yet. Run: npm run create-admin -- you@example.com "Your Name"');
});
