/**
 * A lasting queue. A job has one key for life, so asking for it twice makes one, and a restart loses nothing.
 * Short work on our own records runs inside the website. Work that waits for an AI provider runs in a process of its own (src/worker.js), so it cannot slow the website down.
 * No job sends a message to anyone. Messages stay in outreach_items, where mayContact() is asked again just before each one.
 */
import { all, one, run, now, audit } from './db.js';
import { stopped } from './outreach-gate.js';
import { on } from './signals.js';

const KINDS = {}, LEASE = 10 * 60e3, ago = (ms) => new Date(Date.now() - ms).toISOString(), later = (ms) => new Date(Date.now() + ms).toISOString();
export const JSTATES = { waiting: 'Waiting', running: 'Running', done: 'Done', failed: 'Failed', cancelled: 'Cancelled' };
/** f(data, job) does the work. It may run again after a crash, so it must be safe to repeat. acts: the stop button for all outreach holds it back. */
export const define = (kind, f, { name = kind, place = 'app', most = 3, acts = true } = {}) => { KINDS[kind] = { f, name, place, most, acts }; };
export const kindName = (kind) => KINDS[kind]?.name || kind;
export function addJob(kind, key, data = {}, { at = now(), deal = null } = {}) {
  const k = KINDS[kind]; if (!k) throw new Error(`Unknown job ${kind}`);
  return run('INSERT INTO sales_jobs(key,kind,place,data,deal_id,most,run_at,created,updated) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING', key, kind, k.place, JSON.stringify(data), deal, k.most, at, now(), now()).changes === 1;
}
export const getJob = (key) => one('SELECT * FROM sales_jobs WHERE key=?', key);
/** Does what is due in this place, one after another. Returns how many it tried. */
let busy = false;
export async function work(place, most = 20) {
  if (busy) return 0; busy = true; let n = 0;
  try {
    // Whoever had it stopped in the middle.
    run("UPDATE sales_jobs SET state=CASE WHEN tries>=most THEN 'failed' ELSE 'waiting' END,why='The program stopped while this was running.',lease=NULL,updated=? WHERE place=? AND state='running' AND lease<?", now(), place, now());
    const held = !!stopped(['all']), names = Object.keys(KINDS).filter((k) => KINDS[k].place === place && !(held && KINDS[k].acts)); if (!names.length) return 0;
    while (n < most) {
      const j = one(`UPDATE sales_jobs SET state='running',tries=tries+1,lease=?,updated=? WHERE id=(SELECT id FROM sales_jobs WHERE place=? AND state='waiting' AND run_at<=? AND kind IN (${names.map(() => '?').join(',')}) ORDER BY run_at,id LIMIT 1) AND state='waiting' RETURNING *`, later(LEASE), now(), place, now(), ...names);
      if (!j?.id) break; n++;
      const end = (state, why = null, at = j.run_at) => run("UPDATE sales_jobs SET state=?,why=?,run_at=?,lease=NULL,updated=? WHERE id=? AND state='running' AND tries=?", state, why && String(why).slice(0, 300), at, now(), j.id, j.tries);
      // status: a rule said no. Trying again changes nothing. Anything else may pass: after one, five and twenty-five minutes.
      try { const why = await KINDS[j.kind].f(JSON.parse(j.data), j); end('done', typeof why === 'string' ? why : null); } catch (e) { if (e.status || j.tries >= j.most) end(e.status ? 'cancelled' : 'failed', e.message); else end('waiting', e.message, later(60e3 * 5 ** (j.tries - 1))); }
    }
  } finally { busy = false; }
  return n;
}
export const cancelJobs = (deal, why) => run("UPDATE sales_jobs SET state='cancelled',why=?,updated=? WHERE deal_id=? AND state='waiting'", why, now(), deal).changes;
export function again(id, admin) { if (run("UPDATE sales_jobs SET state='waiting',tries=0,run_at=?,why=NULL,updated=? WHERE id=? AND state IN ('failed','cancelled')", now(), now(), Number(id) || 0).changes) audit(admin, 'Started a job again', `Job ${id}`); }
export function drop(id, admin) { if (run("UPDATE sales_jobs SET state='cancelled',why=?,updated=? WHERE id=? AND state IN ('waiting','failed')", `${admin.name} cancelled it.`, now(), Number(id) || 0).changes) audit(admin, 'Cancelled a job', `Job ${id}`); }
export const jobs = (limit = 60) => all("SELECT * FROM sales_jobs ORDER BY state='failed' DESC,state='running' DESC,state='waiting' DESC,updated DESC LIMIT ?", limit);
export const counts = () => Object.fromEntries(all('SELECT state,count(*) n FROM sales_jobs GROUP BY state').map((x) => [x.state, x.n]));
export const forgetJobs = () => run("DELETE FROM sales_jobs WHERE state IN ('done','cancelled') AND updated<?", ago(90 * 864e5)).changes;
// A person who takes over does the work themselves.
on('owner', ({ deal, to }) => { if (to?.kind !== 'ai') cancelJobs(deal, 'Someone else handles this deal now.'); });
on('merged', ({ kind, from, into }) => { if (kind === 'deal') run('UPDATE sales_jobs SET deal_id=? WHERE deal_id=?', into, from); });
