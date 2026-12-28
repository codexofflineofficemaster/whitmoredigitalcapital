/** Bank details for a withdrawal, and the transfer receipt that staff upload. Both are kept encrypted. */
import { one, run, now } from './db.js';
import { fail } from './ledger.js';
import { seal, unseal, sealFile, openFile } from './security.js';
import { mimeOf } from './files.js';

export const MAX_RECEIPT = 8 * 1024 * 1024;
const text = (v, max) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
const IBAN_LANDS = /^(A[DELTZ]|B[AEGHRY]|C[HRYZ]|D[EKO]|E[EGS]|F[IOR]|G[BEILRT]|H[RU]|I[ELQST]|JO|K[WZ]|L[BCITUVY]|M[CDEKRTU]|N[LO]|P[KLST]|QA|R[OS]|S[ACEIKMV]|T[LNR]|UA|VA|VG|XK)\d\d/;
/** The checksum of an IBAN, which catches typing mistakes. */
export const validIban = (s) => /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s) && [...(s.slice(4) + s.slice(0, 4))].reduce((r, c) => Number(`${r}${parseInt(c, 36)}`) % 97, 0) === 1;
/** Cleans and checks a form. Returns the details to keep, or stops with what is wrong. */
export function readBank(b) {
  const d = { holder: text(b.holder, 120), bank: text(b.bank, 120), country: text(b.country, 60), account: text(b.account, 40).toUpperCase().replace(/[\s-]/g, ''), swift: text(b.swift, 11).toUpperCase().replace(/\s/g, ''), code: text(b.code, 30), address: text(b.address, 200), note: text(b.note, 140) };
  for (const [k, t] of [['holder', 'the account holder'], ['bank', 'the name of the bank'], ['country', 'the country of the bank'], ['account', 'the account number or IBAN'], ['address', 'your address']]) if (!d[k]) fail(`Please fill in ${t}.`);
  if (!/^[A-Z0-9]{4,34}$/.test(d.account)) fail('The account number can have letters and digits only.');
  if (IBAN_LANDS.test(d.account) && d.account.length >= 15 && !validIban(d.account)) fail('That IBAN has a typing mistake. Copy it again from your bank.');
  if (d.swift && !/^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(d.swift)) fail('A SWIFT or BIC code has 8 or 11 letters and digits.');
  if (!d.swift && !d.code) fail('Add the SWIFT or BIC code, or the local bank code such as a routing number or sort code.');
  return d;
}
/** What lists, emails and approvers see: never the full number. */
export const bankLabel = (d) => `${d.bank}, account ending ${d.account.slice(-4)}`;
/** Both run inside the transaction of the withdrawal. */
export const saveBank = (payout, d) => run('INSERT INTO money_banks VALUES(?,?)', payout, seal(JSON.stringify(d)));
export const bankOf = (payout) => { const r = one('SELECT box FROM money_banks WHERE payout_id=?', payout); return r && JSON.parse(unseal(r.box)); };

const about = (id, mime) => JSON.stringify(['receipt', id, mime]);
export function saveReceipt(admin, id, buf) {
  const mime = Buffer.isBuffer(buf) && buf.length <= MAX_RECEIPT ? mimeOf(buf) : null;
  if (!mime) fail('Use a PDF, JPEG or PNG file of up to 8 MB.');
  run('INSERT INTO money_receipts VALUES(?,?,?,?,?) ON CONFLICT(payout_id) DO UPDATE SET mime=excluded.mime,box=excluded.box,by_admin=excluded.by_admin,created=excluded.created', id, mime, sealFile(buf, about(id, mime)), admin, now());
}
export const hasReceipt = (id) => !!one('SELECT 1 FROM money_receipts WHERE payout_id=?', id);
export function receiptOf(id) { const r = one('SELECT * FROM money_receipts WHERE payout_id=?', id); if (!r) fail('There is no receipt for this withdrawal.', 404); return { mime: r.mime, body: openFile(r.box, about(id, r.mime)) }; }
