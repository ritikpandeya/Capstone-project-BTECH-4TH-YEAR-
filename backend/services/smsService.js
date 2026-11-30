// Automatic SMS import via a paired Android companion app.
// The phone filters messages locally and uploads ONLY likely bank/UPI transaction messages. They land in a review inbox;
// nothing becomes a transaction until the user confirms it in the web app.
import crypto from 'node:crypto';
import { db } from '../database.js';
import { ApiError } from '../utils/errors.js';
import { checkTransaction } from '../utils/validate.js';
import { normalizeText } from './alertParserService.js';
import { prepareSms } from './smsClassify.js';
import { hashExists } from './transactionService.js';
import { createImported, refExists, refKeyOf } from './refService.js';
import { predictCategory } from './mlService.js';

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PAIR_TTL_MS = 10 * 60 * 1000;
const failures = new Map(); // ip -> { count, resetAt }

export function createPairingCode() {
  db.prepare('DELETE FROM sms_pairing WHERE expires_at < ?').run(Date.now());
  const code = Array.from(crypto.randomBytes(8), (b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
  db.prepare('INSERT INTO sms_pairing (code_hash, expires_at) VALUES (?, ?)').run(sha(code), Date.now() + PAIR_TTL_MS);
  return { code, expiresInMinutes: PAIR_TTL_MS / 60000 };
}

export function pairDevice({ code, name }, ip = 'local') {
  const f = failures.get(ip);
  if (f && f.resetAt > Date.now() && f.count >= 5) throw new ApiError(429, 'Too many wrong pairing codes. Wait 10 minutes.');
  const row = db.prepare('SELECT * FROM sms_pairing WHERE code_hash = ?').get(sha(String(code || '').trim().toUpperCase()));
  if (!row || row.expires_at < Date.now()) {
    const cur = f && f.resetAt > Date.now() ? f : { count: 0, resetAt: Date.now() + PAIR_TTL_MS };
    cur.count++; failures.set(ip, cur);
    throw new ApiError(401, 'Invalid or expired pairing code. Generate a new one in the web app.');
  }
  db.prepare('DELETE FROM sms_pairing WHERE code_hash = ?').run(row.code_hash); // single use
  const token = 'sst_' + crypto.randomBytes(32).toString('hex');
  const label = String(name || 'Android phone').trim().slice(0, 40) || 'Android phone';
  const info = db.prepare('INSERT INTO sms_devices (name, token_hash) VALUES (?, ?)').run(label, sha(token));
  return { token, deviceId: Number(info.lastInsertRowid), name: label };
}

export function authDevice(authorization) {
  const m = /^Bearer\s+(sst_[0-9a-f]{64})$/.exec(authorization || '');
  const dev = m && db.prepare('SELECT * FROM sms_devices WHERE token_hash = ? AND revoked = 0').get(sha(m[1]));
  if (!dev) throw new ApiError(401, 'Invalid or revoked device token. Pair the phone again.');
  db.prepare("UPDATE sms_devices SET last_seen_at = datetime('now') WHERE id = ?").run(dev.id);
  return dev;
}

const isoDate = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// Two copies of one SMS (live broadcast + "import last 30 days") can carry slightly different timestamps.
// A message with the same sender and text, from the OTHER origin, within this window is treated as that same SMS.
// Same-origin repeats (e.g. two identical purchases) are never merged by this rule.
export const NEAR_DUPLICATE_WINDOW_MS = 120_000;

function nearDuplicate(bodyKey, origin, ms) {
  if (!origin) return false; // older app versions do not say where a message came from
  return db.prepare("SELECT received_at FROM sms_inbox WHERE json_extract(parsed, '$.bodyKey') = ? AND json_extract(parsed, '$.origin') != ?")
    .all(bodyKey, origin).some((r) => Math.abs(Date.parse(r.received_at) - ms) <= NEAR_DUPLICATE_WINDOW_MS);
}

export function ingest(device, messages) {
  if (!Array.isArray(messages) || !messages.length) throw new ApiError(400, 'messages must be a non-empty array.');
  if (messages.length > 100) throw new ApiError(400, 'Send at most 100 messages per request.');
  const out = { received: messages.length, queued: 0, duplicates: 0, ignored: 0 };
  db.transaction(() => {
    for (const m of messages) {
      const body = typeof m?.body === 'string' ? m.body.slice(0, 1000) : '';
      const ms = Number(m?.receivedAt);
      if (!body || !Number.isFinite(ms)) { out.ignored++; continue; }
      const prepared = prepareSms(body, { fallbackDate: isoDate(ms) });
      if (!prepared.ok) { out.ignored++; continue; } // OTPs and non-transaction messages are never stored
      const parsed = prepared.parsed;
      const sender = String(m.sender || '').slice(0, 40);
      const norm = normalizeText(body);
      const msgHash = 'sms:' + sha(`${sender}|${norm}|${ms}`); // format unchanged, so existing rows still match
      const bodyKey = sha(`${sender}|${norm}`);
      const origin = m.origin === 'live' || m.origin === 'backfill' ? m.origin : null;
      const key = refKeyOf(parsed.reference);
      const dup = db.prepare('SELECT 1 FROM sms_inbox WHERE msg_hash = ?').get(msgHash)
        || (key && db.prepare('SELECT 1 FROM sms_inbox WHERE ref_key = ? AND status != ?').get(key, 'dismissed')) || refExists(key) || hashExists(msgHash)
        || nearDuplicate(bodyKey, origin, ms);
      if (dup) { out.duplicates++; continue; }
      const ml = parsed.data.type === 'income' ? null : predictCategory({ merchant: parsed.data.merchant, description: parsed.data.merchant ? '' : body });
      const tx = { ...parsed.data, category: ml && !ml.lowConfidence ? ml.category : parsed.data.category, notes: 'Imported from phone SMS' + (parsed.reference ? ` · Ref ${parsed.reference}` : '') };
      db.prepare('INSERT INTO sms_inbox (device_id, msg_hash, ref_key, sender, excerpt, received_at, parsed) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(device.id, msgHash, key, sender, body.replace(/\s+/g, ' ').slice(0, 300), new Date(ms).toISOString(),
          JSON.stringify({ transaction: tx, reference: parsed.reference, accountLast4: parsed.accountLast4, dateDetected: parsed.dateDetected, ml, ruleCategory: parsed.data.category, bodyKey, origin }));
      out.queued++;
    }
  })();
  return out;
}

export function listInbox(status = 'pending') {
  const s = ['pending', 'imported', 'dismissed'].includes(status) ? status : 'pending';
  return db.prepare('SELECT i.*, d.name AS device FROM sms_inbox i LEFT JOIN sms_devices d ON d.id = i.device_id WHERE i.status = ? ORDER BY i.received_at DESC LIMIT 200').all(s)
    .map((r) => { const { bodyKey, origin, ...info } = JSON.parse(r.parsed); return { id: r.id, sender: r.sender, excerpt: r.excerpt, receivedAt: r.received_at, device: r.device, status: r.status, ...info }; }); // eslint-disable-line no-unused-vars
}

export function confirmItems(items) {
  if (!Array.isArray(items) || !items.length) throw new ApiError(400, 'Select at least one message.');
  const results = items.map((it) => {
    const row = db.prepare('SELECT * FROM sms_inbox WHERE id = ?').get(Number(it?.id));
    if (!row || row.status !== 'pending') return { id: it?.id, status: 'not_pending' };
    const { ok, data, errors } = checkTransaction(it.transaction);
    if (!ok) return { id: row.id, status: 'invalid', errors };
    if (hashExists(row.msg_hash) || refExists(row.ref_key)) { db.prepare("UPDATE sms_inbox SET status = 'imported' WHERE id = ?").run(row.id); return { id: row.id, status: 'duplicate' }; }
    if (!data.notes) data.notes = 'Imported from phone SMS' + (row.ref_key ? ` · Ref ${row.ref_key.slice(4)}` : '');
    const tx = db.transaction(() => {
      const t = createImported(data, { source: 'alert', importHash: row.msg_hash, refKey: row.ref_key, channel: 'sms' });
      db.prepare("UPDATE sms_inbox SET status = 'imported' WHERE id = ?").run(row.id);
      return t;
    })();
    return { id: row.id, status: 'imported', transactionId: tx.id };
  });
  const n = (s) => results.filter((r) => r.status === s).length;
  return { imported: n('imported'), duplicates: n('duplicate'), invalid: n('invalid'), results };
}

export function dismiss(ids) {
  if (!Array.isArray(ids) || !ids.length) throw new ApiError(400, 'ids must be a non-empty array.');
  const st = db.prepare("UPDATE sms_inbox SET status = 'dismissed' WHERE id = ? AND status = 'pending'");
  return { dismissed: db.transaction(() => ids.reduce((a, id) => a + st.run(Number(id)).changes, 0))() };
}

export const listDevices = () =>
  db.prepare('SELECT id, name, created_at AS createdAt, last_seen_at AS lastSeenAt, revoked FROM sms_devices ORDER BY id DESC').all().map((d) => ({ ...d, revoked: !!d.revoked }));

export function revokeDevice(id) {
  if (!db.prepare('UPDATE sms_devices SET revoked = 1 WHERE id = ?').run(id).changes) throw new ApiError(404, 'Device not found');
}
