// AES-256-GCM encryption for secrets stored in the database (Gmail tokens).
// The key comes from TOKEN_ENCRYPTION_KEY (64 hex chars) or is generated once into backend/data/.secret_key (git-ignored).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const keyFile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../data/.secret_key');
let cached = null;

function getKey() {
  const env = process.env.TOKEN_ENCRYPTION_KEY;
  if (env) {
    if (!/^[0-9a-fA-F]{64}$/.test(env)) throw new Error('TOKEN_ENCRYPTION_KEY must be exactly 64 hex characters.');
    return Buffer.from(env, 'hex');
  }
  if (cached) return cached;
  if (fs.existsSync(keyFile)) cached = Buffer.from(fs.readFileSync(keyFile, 'utf8').trim(), 'hex');
  else {
    cached = crypto.randomBytes(32);
    fs.mkdirSync(path.dirname(keyFile), { recursive: true });
    fs.writeFileSync(keyFile, cached.toString('hex'), { mode: 0o600 });
  }
  return cached;
}

export function encrypt(plain) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const ct = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
}

export function decrypt(b64) {
  const buf = Buffer.from(b64, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', getKey(), buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8');
}
