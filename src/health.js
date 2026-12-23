/** The last time each connected service worked, or why it did not. Shown on the System health page. */
import { run, now } from './db.js';

export function report(key, error = null) {
  if (error) run('INSERT INTO health(key,error,error_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET error=excluded.error,error_at=excluded.error_at', key, String(error.message || error).slice(0, 300), now());
  else run('INSERT INTO health(key,ok_at) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET ok_at=excluded.ok_at,error=NULL', key, now());
}
