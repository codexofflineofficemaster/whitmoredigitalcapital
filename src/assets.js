import fs from 'node:fs';
import { createHash } from 'node:crypto';

export const PUBLIC = new URL('../public/', import.meta.url);
export const hash = (x) => createHash('sha256').update(x).digest('hex').slice(0, 8);
const stamps = new Map();
export const stamp = (f) => { if (!stamps.has(f)) stamps.set(f, hash(fs.readFileSync(new URL(f, PUBLIC)))); return stamps.get(f); };
/** A file from the public folder, with a stamp in its address so that browsers fetch it again after a change. */
export const asset = (f) => `/${f}?v=${stamp(f)}`;
