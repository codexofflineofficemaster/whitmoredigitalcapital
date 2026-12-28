/** The process beside the website for work that waits for an AI provider. src/server.js starts it, and starts it again if it stops. It never sends a message to anyone. */
import './db.js';
import { report } from './health.js';
import { work } from './jobs.js';
import './sales-ai.js';
import './cover.js';

let last = 0;
const loop = async () => {
  try { await work('worker', 5); if (Date.now() - last > 60e3) { last = Date.now(); report('worker'); } } catch (e) { console.error('Worker:', e.message); }
  setTimeout(loop, 5e3);
};
// Without the website there is nothing to do.
process.on('disconnect', () => process.exit(0));
loop();
