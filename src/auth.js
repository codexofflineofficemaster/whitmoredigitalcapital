import { db, one, run } from './db.js';
import { sha, token } from './security.js';
import { PROD, SITE_URL } from './env.js';
import { PERMS } from './defaults.js';

const LIFE = { customer: 7 * 864e5, admin: 12 * 36e5 };
export const cookies = (req) => Object.fromEntries((req.headers.cookie || '').split(/; */).filter(Boolean).map((c) => { const i = c.indexOf('='); return [c.slice(0, i), c.slice(i + 1)]; }));
const NAME = (k) => `${PROD ? '__Host-' : ''}wdc_${k}`;
export function setCookie(res, kind, value, ms) {
  res.cookie(NAME(kind), value, { httpOnly: true, sameSite: 'lax', secure: PROD, path: '/', maxAge: ms });
}
export const readCookie = (req, kind) => cookies(req)[NAME(kind)];
export const clearCookie = (res, kind) => res.clearCookie(NAME(kind), { httpOnly: true, sameSite: 'lax', secure: PROD, path: '/' });

/** stage: 'full' once every check has passed, otherwise 'code' or 'enrol'. */
export function startSession(res, kind, userId, stage) {
  const t = token();
  const life = stage === 'full' ? LIFE[kind] : 15 * 60e3;
  run('INSERT INTO sessions VALUES(?,?,?,?,?)', sha(t), kind, userId, stage, Date.now() + life);
  setCookie(res, kind, t, life);
}
export function endSession(req, res, kind) {
  const t = readCookie(req, kind);
  if (t) run('DELETE FROM sessions WHERE id=?', sha(t));
  clearCookie(res, kind);
}
export const endAll = (kind, id) => run('DELETE FROM sessions WHERE kind=? AND user_id=?', kind, id);
export function loadUsers(req, _res, next) {
  for (const kind of ['customer', 'admin']) {
    const t = readCookie(req, kind);
    const s = t && one('SELECT * FROM sessions WHERE id=? AND kind=? AND expires>?', sha(t), kind, Date.now());
    if (!s) continue;
    const u = one(`SELECT * FROM ${kind}s WHERE id=? AND disabled=0`, s.user_id);
    if (!u) continue;
    if (kind === 'admin') { u.perms = JSON.parse(u.perms); u.can = (p) => u.role === 'super' || u.perms.includes(p); }
    req[s.stage === 'full' ? kind : `${kind}Pending`] = u;
    req[`${kind}Stage`] = s.stage;
  }
  next();
}
export const needCustomer = (req, res, next) => (req.customer ? next() : res.redirect('/login'));
export const needAdmin = (req, res, next) => (req.admin ? next() : res.redirect('/admin/login'));
export const need = (perm) => (req, res, next) => (req.admin?.can(perm) ? next() : res.status(403).send(`Your role does not include "${PERMS[perm] || 'team management'}". Ask a super admin.`));

export function makeToken(purpose, userId, ms) {
  const t = token();
  db.exec('SAVEPOINT issue_token');
  try {
    run('DELETE FROM tokens WHERE purpose=? AND user_id=?', purpose, userId);
    run('INSERT INTO tokens VALUES(?,?,?,?)', sha(t), purpose, userId, Date.now() + ms);
    db.exec('RELEASE issue_token');
  } catch (error) {
    db.exec('ROLLBACK TO issue_token; RELEASE issue_token');
    throw error;
  }
  return t;
}
const validToken = `WHERE id=? AND purpose=? AND expires>?
  AND (purpose!='invite' OR EXISTS (SELECT 1 FROM admins WHERE admins.id=tokens.user_id AND disabled=0))`;
export const peekToken = (purpose, t) => one('SELECT * FROM tokens '+validToken, sha(t || ''), purpose, Date.now());
export function useToken(purpose, t) {
  return one('DELETE FROM tokens '+validToken+' RETURNING *', sha(t || ''), purpose, Date.now());
}
export function completeSetup(t, passwordHash) {
  db.exec('SAVEPOINT complete_setup');
  try {
    const row = useToken('invite', t);
    if (row) {
      run('UPDATE admins SET password=?,totp=NULL WHERE id=?', passwordHash, row.user_id);
      endAll('admin', row.user_id);
    }
    db.exec('RELEASE complete_setup');
    return row;
  } catch (error) {
    db.exec('ROLLBACK TO complete_setup; RELEASE complete_setup');
    throw error;
  }
}
export function setAdminDisabled(id, disabled) {
  db.exec('SAVEPOINT admin_access');
  try {
    run('UPDATE admins SET disabled=? WHERE id=?', disabled ? 1 : 0, id);
    run("DELETE FROM tokens WHERE purpose='invite' AND user_id=?", id);
    endAll('admin', id);
    db.exec('RELEASE admin_access');
  } catch (error) {
    db.exec('ROLLBACK TO admin_access; RELEASE admin_access');
    throw error;
  }
}
/** Changes are accepted only from our own pages. */
export function sameOrigin(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || (req.path === '/unsubscribe')) return next();
  const o = req.headers.origin;
  const ok = o ? (PROD ? o === SITE_URL : new URL(o === 'null' ? 'http://x' : o).host === req.headers.host) : req.headers['sec-fetch-site'] === 'same-origin';
  return ok ? next() : res.status(403).send('This form was sent from another site and was not accepted.');
}
const hits = new Map();
setInterval(() => { for (const [k, v] of hits) if (v.until < Date.now()) hits.delete(k); }, 60e3).unref();
export const limit = (name, max, minutes, by = (req) => req.ip) => (req, res, next) => {
  const k = `${name}:${by(req)}`;
  let v = hits.get(k);
  if (!v || v.until < Date.now()) hits.set(k, v = { n: 0, until: Date.now() + minutes * 60e3 });
  if (++v.n > max) return res.status(429).send('Too many attempts. Please wait a few minutes and try again.');
  next();
};
