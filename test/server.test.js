/** The program that runs on the server starts: every timed job has its function, and the first page answers. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
test('the server starts and answers', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wdc-server-')), port = 20000 + Math.floor(Math.random() * 20000); let said = '';
  // Nothing leaves: prices and news are asked for at the start.
  const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--import', `data:text/javascript,${encodeURIComponent("globalThis.fetch = async () => { throw new Error('No request may leave'); };")}`, 'src/server.js'], { cwd: new URL('..', import.meta.url), env: { ...process.env, NODE_ENV: 'test', DATA_DIR: dir, PORT: String(port), HOST: '127.0.0.1', APP_SECRET: 'test-only-secret-not-for-use-outside-unit-tests-123456' } });
  const over = new Promise((r) => p.once('exit', r));
  try {
    await new Promise((ok, no) => { const wait = setTimeout(() => no(new Error(`It did not start in time.\n${said}`)), 30e3); for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { said += d; if (/is running on port/.test(said)) { clearTimeout(wait); ok(); } }); p.once('exit', () => { clearTimeout(wait); no(new Error(`It stopped.\n${said}`)); }); });
    assert.equal((await fetch(`http://127.0.0.1:${port}/`)).status, 200);
  } finally { p.kill(); await over; fs.rmSync(dir, { recursive: true, force: true }); }
});
