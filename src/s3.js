/** A small client for storage that speaks the S3 protocol: Backblaze B2, Cloudflare R2, Amazon S3, Wasabi, Hetzner and others. */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { pipeline } from 'node:stream/promises';

const hash = (s) => crypto.createHash('sha256').update(s).digest('hex');
const hmac = (k, s) => crypto.createHmac('sha256', k).update(s).digest();
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
export const EMPTY = hash('');
/** Signature version 4. headers must hold every header to sign, in lower case, with x-amz-date and x-amz-content-sha256. */
export function authorization({ method, path, query = {}, headers, region, id, secret }) {
  const names = Object.keys(headers).sort(), day = headers['x-amz-date'].slice(0, 8), scope = `${day}/${region}/s3/aws4_request`;
  const q = Object.keys(query).sort().map((k) => `${enc(k)}=${enc(query[k])}`).join('&');
  const ask = [method, path, q, ...names.map((n) => `${n}:${String(headers[n]).trim()}`), '', names.join(';'), headers['x-amz-content-sha256']].join('\n');
  const key = ['aws4_request'].reduce(hmac, hmac(hmac(hmac(`AWS4${secret}`, day), region), 's3'));
  return `AWS4-HMAC-SHA256 Credential=${id}/${scope},SignedHeaders=${names.join(';')},Signature=${hmac(key, ['AWS4-HMAC-SHA256', headers['x-amz-date'], scope, hash(ask)].join('\n')).toString('hex')}`;
}
const WORDS = { SignatureDoesNotMatch: 'The secret key is not right.', InvalidAccessKeyId: 'The key ID is not right.', NoSuchBucket: 'There is no bucket with that name.', AccessDenied: 'This key is not allowed to do that. Give it read, write, list and delete access to the bucket.', NoSuchKey: 'That file is not in the storage.', RequestTimeTooSkewed: "This server's clock is wrong." };

/** store: { endpoint, region, bucket, id, secret }. */
export function s3(store) {
  const base = new URL(store.endpoint), wire = base.protocol === 'http:' ? http : https;
  /** Sends one request. body is a string or { file, bytes, sha }. Resolves with the answer's stream once the status is good. */
  const call = (method, key, { query = {}, body = '' } = {}) => new Promise((yes, no) => {
    const path = `/${enc(store.bucket)}${key ? `/${key.split('/').map(enc).join('/')}` : ''}`, q = Object.keys(query).sort().map((k) => `${enc(k)}=${enc(query[k])}`).join('&');
    const headers = { host: base.host, 'x-amz-content-sha256': body.file ? body.sha : body ? hash(body) : EMPTY, 'x-amz-date': new Date().toISOString().replace(/[-:]|\.\d+/g, '') };
    headers.authorization = authorization({ method, path, query, headers, ...store });
    if (method === 'PUT') headers['content-length'] = body.file ? body.bytes : Buffer.byteLength(body);
    const req = wire.request({ hostname: base.hostname, port: base.port || undefined, method, path: q ? `${path}?${q}` : path, headers, timeout: 60e3 }, (res) => {
      if (res.statusCode < 300) return yes(res);
      let text = ''; res.setEncoding('utf8'); res.on('data', (d) => { if (text.length < 4000) text += d; }); res.on('error', no);
      res.on('end', () => { const code = text.match(/<Code>([^<]+)/)?.[1] || ''; no(Object.assign(new Error(WORDS[code] || `The storage answered ${res.statusCode}${code ? ` (${code})` : ''}.`), { code })); });
      return undefined;
    });
    req.on('timeout', () => req.destroy(new Error('The storage did not answer in time.')));
    req.on('error', (e) => no(e.code === 'ENOTFOUND' ? new Error('That storage address does not exist.') : e));
    if (body.file) pipeline(fs.createReadStream(body.file), req).catch(no); else req.end(body);
  });
  const text = async (res) => { let s = ''; res.setEncoding('utf8'); for await (const d of res) s += d; return s; };
  return {
    put: async (key, body) => { await text(await call('PUT', key, { body })); },
    get: (key) => call('GET', key),
    read: async (key) => text(await call('GET', key)),
    remove: async (key) => { await text(await call('DELETE', key)); },
    /** Every name that starts with prefix, with sizes, in order. */
    async list(prefix) {
      const out = []; let token = '';
      do {
        const xml = await text(await call('GET', '', { query: { 'list-type': '2', prefix, ...(token ? { 'continuation-token': token } : {}) } }));
        for (const [, x] of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) out.push({ key: x.match(/<Key>([^<]+)/)[1].replaceAll('&amp;', '&'), bytes: Number(x.match(/<Size>(\d+)/)?.[1]) });
        token = /<IsTruncated>true/.test(xml) ? (xml.match(/<NextContinuationToken>([^<]+)/)?.[1] || '').replaceAll('&amp;', '&') : '';
      } while (token);
      return out.sort((a, b) => a.key.localeCompare(b.key));
    },
  };
}
