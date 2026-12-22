import fs from 'node:fs';
import path from 'node:path';
try { process.loadEnvFile('.env'); } catch { /* no .env file: use the real environment */ }
export const PROD = process.env.NODE_ENV === 'production';
export const HOST = process.env.HOST || '0.0.0.0';
export const PORT = Number(process.env.PORT || 3000);
export const SITE_URL = (process.env.SITE_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
export const DATA_DIR = path.resolve(process.env.DATA_DIR || './data');
export const TRUST_PROXY = Number(process.env.TRUST_PROXY || 0);
if (PROD && (process.env.APP_SECRET || '').length < 32) {
  throw new Error('APP_SECRET must be at least 32 characters in production. See .env.example.');
}
export const APP_SECRET = process.env.APP_SECRET || 'development-only-secret-do-not-use-live';
fs.mkdirSync(DATA_DIR, { recursive: true });
