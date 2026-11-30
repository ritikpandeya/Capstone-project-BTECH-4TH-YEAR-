// Regression tests for the SMS fixes:
//   1. consistent duplicate detection between live SMS and "Import last 30 days"
//   2. OTP vs. real transaction alerts, and "transferred" wording
// The same fixture file (tests/fixtures/sms-filter-cases.tsv) is also used by the Android filter check.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.DB_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.AUTO_SEED = 'false';
const { startServer } = await import('../server.js');
const { prepareSms, isOtpMessage } = await import('../services/smsClassify.js');
const { NEAR_DUPLICATE_WINDOW_MS } = await import('../services/smsService.js');

const dir = path.dirname(fileURLToPath(import.meta.url));
const CASES = fs.readFileSync(path.join(dir, 'fixtures', 'sms-filter-cases.tsv'), 'utf8').split(/\r?\n/).slice(1).filter(Boolean)
  .map((l) => { const [expect, sender, body] = l.split('\t'); return { expect, sender, body }; });

let server, base, token;
before(async () => {
  server = startServer(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
  const code = (await call('POST', '/sms/pairing-code')).body.code;
  token = (await call('POST', '/sms/pair', { code, name: 'Regression phone' })).body.token;
});
after(() => server.close());

const call = async (method, p, body, headers = {}) => {
  const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const send = async (...msgs) => (await call('POST', '/sms/ingest', { messages: msgs }, { Authorization: 'Bearer ' + token })).body;
const inbox = async () => (await call('GET', '/sms/inbox')).body.items;
const T0 = Date.parse('2026-10-20T10:00:00Z');
const MIN = 60_000;
const noRef = (amt, shop) => `INR ${amt}.00 spent on ICICI Card XX4321 at ${shop} on 26-Oct-26.`; // no bank reference number
const withRef = (amt, shop, ref) => `Rs.${amt}.00 debited from A/c XX1234 to ${shop}. UPI Ref No ${ref}.`;
const msg = (id, sender, body, receivedAt, origin) => ({ id, sender, body, receivedAt, origin });

// ---------------------------------------------------------------- 2. OTP / wording
test('fixture: server classification of OTPs, OTP-footer alerts and "transferred" wording', () => {
  for (const c of CASES) {
    const r = prepareSms(c.body);
    if (c.expect === 'reject') assert.equal(r.ok, false, 'should be rejected: ' + c.body);
    else { assert.equal(r.ok, true, 'should be accepted: ' + c.body); assert.equal(r.parsed.data.type, c.expect, c.body); }
  }
});

test('OTP detection: real OTPs yes, alert footers no', () => {
  assert.equal(isOtpMessage('482913 is your OTP for payment of Rs 450'), true);
  assert.equal(isOtpMessage('Enter OTP sent to your mobile to pay Rs 450'), true);
  assert.equal(isOtpMessage('Rs 450 debited from A/c XX1234. Never share OTP with anyone.'), false);
  assert.equal(isOtpMessage('Sent Rs.250.00 From A/c *1234 To Rahul. Do not share OTP.'), false);
});

test('"transferred" alerts keep their direction, merchant and reference', () => {
  const out = prepareSms('Rs.5,000.00 transferred from A/c XX1234 to Rahul on 26-10-26. UPI Ref No 629801234500.').parsed;
  assert.deepEqual([out.data.type, out.data.amount, out.data.merchant, out.reference, out.data.date], ['expense', 5000, 'Rahul', '629801234500', '2026-10-26']);
  const inc = prepareSms('Rs.12,000.00 transferred to your A/c XX9876 from ABC Pvt Ltd via NEFT. Ref No NEFT1234567890.').parsed;
  assert.deepEqual([inc.data.type, inc.data.amount, inc.data.merchant, inc.reference], ['income', 12000, 'ABC Pvt Ltd', 'NEFT1234567890']);
});

test('over HTTP: fixture messages are queued or ignored exactly as classified', async () => {
  let t = T0 + 30 * 24 * 60 * MIN;
  for (const c of CASES) {
    const r = await send(msg(1, c.sender, c.body, (t += MIN), 'live'));
    if (c.expect === 'reject') assert.deepEqual([r.queued, r.ignored], [0, 1], 'should be ignored: ' + c.body);
    else assert.deepEqual([r.queued, r.ignored], [1, 0], 'should be queued: ' + c.body);
  }
  const items = await inbox();
  const accepted = CASES.filter((c) => c.expect !== 'reject');
  assert.equal(items.length, accepted.length);
  for (const c of accepted) assert.equal(items.find((i) => i.excerpt.startsWith(c.body.slice(0, 40))).transaction.type, c.expect);
  assert.ok(items.every((i) => !('bodyKey' in i) && !('origin' in i)), 'internal fields are not exposed');
});

// ---------------------------------------------------------------- 1. duplicates
test('WITHOUT reference number: same SMS from live + backfill (same carrier time) is one message', async () => {
  const b = noRef(111, 'SHOPA'), t = T0 + 1 * 1000 * MIN;
  assert.equal((await send(msg(1, 'AX-ICICIB', b, t, 'live'))).queued, 1);
  const r = await send(msg(77, 'AX-ICICIB', b, t, 'backfill'));
  assert.deepEqual([r.queued, r.duplicates], [0, 1]);
});

test('WITHOUT reference number: backfill that fell back to device time (seconds apart) is still one message, in either order', async () => {
  const b1 = noRef(222, 'SHOPB'), t1 = T0 + 2 * 1000 * MIN;
  await send(msg(1, 'AX-ICICIB', b1, t1, 'live'));
  assert.equal((await send(msg(5, 'AX-ICICIB', b1, t1 + 45_000, 'backfill'))).duplicates, 1);
  const b2 = noRef(223, 'SHOPC'), t2 = T0 + 3 * 1000 * MIN;
  await send(msg(6, 'AX-ICICIB', b2, t2, 'backfill'));
  assert.equal((await send(msg(2, 'AX-ICICIB', b2, t2 - 20_000, 'live'))).duplicates, 1);
  assert.ok(45_000 < NEAR_DUPLICATE_WINDOW_MS);
});

test('legitimate repeats are preserved: identical purchases from the same origin, and different amounts', async () => {
  const b = noRef(333, 'SHOPD'), t = T0 + 4 * 1000 * MIN;
  assert.equal((await send(msg(1, 'AX-ICICIB', b, t, 'live'), msg(2, 'AX-ICICIB', b, t + 60_000, 'live'))).queued, 2);
  const c = noRef(334, 'SHOPE'), t2 = T0 + 5 * 1000 * MIN;
  assert.equal((await send(msg(3, 'AX-ICICIB', c, t2, 'backfill'), msg(4, 'AX-ICICIB', c, t2 + 30_000, 'backfill'))).queued, 2);
  // different amount a few seconds after a live message must not be merged
  assert.equal((await send(msg(5, 'AX-ICICIB', noRef(335, 'SHOPF'), t2 + 100_000, 'live'))).queued, 1);
  assert.equal((await send(msg(6, 'AX-ICICIB', noRef(336, 'SHOPF'), t2 + 110_000, 'backfill'))).queued, 1);
});

test('known limit: a backfill timestamp far outside the window (no reference) is queued, never silently dropped', async () => {
  const b = noRef(444, 'SHOPG'), t = T0 + 6 * 1000 * MIN;
  await send(msg(1, 'AX-ICICIB', b, t, 'live'));
  const r = await send(msg(2, 'AX-ICICIB', b, t + 10 * MIN, 'backfill'));
  assert.deepEqual([r.queued, r.duplicates], [1, 0]);
});

test('older app versions (no origin field) keep the previous behaviour', async () => {
  const b = noRef(555, 'SHOPH'), t = T0 + 7 * 1000 * MIN;
  assert.equal((await send(msg(1, 'AX-ICICIB', b, t))).queued, 1);
  assert.equal((await send(msg(1, 'AX-ICICIB', b, t))).duplicates, 1); // exact repeat still caught
  assert.equal((await send(msg(2, 'AX-ICICIB', b, t + 30_000))).queued, 1); // different time, no origin: not merged
});

test('WITH reference number: duplicate even when timestamps differ by hours, in either order; different refs are kept', async () => {
  const t = T0 + 8 * 1000 * MIN;
  const a = withRef(666, 'SHOPI', '700000000001');
  await send(msg(1, 'VM-HDFCBK', a, t, 'live'));
  assert.equal((await send(msg(9, 'VM-HDFCBK', a, t + 3 * 60 * MIN, 'backfill'))).duplicates, 1);
  const b = withRef(667, 'SHOPJ', '700000000002');
  await send(msg(2, 'VM-HDFCBK', b, t, 'backfill'));
  assert.equal((await send(msg(3, 'VM-HDFCBK', b, t + 5 * 60 * MIN, 'live'))).duplicates, 1);
  // same shop and amount but a different reference is a different (legitimate) transaction
  const r = await send(msg(4, 'VM-HDFCBK', withRef(666, 'SHOPI', '700000000003'), t + 10 * MIN, 'live'));
  assert.deepEqual([r.queued, r.duplicates], [1, 0]);
});

test('after review: imported and dismissed messages do not come back through a later backfill', async () => {
  const t = T0 + 9 * 1000 * MIN;
  const refMsg = withRef(777, 'SHOPK', '700000000004'), plain = noRef(778, 'SHOPL'), dismissed = noRef(779, 'SHOPM');
  await send(msg(1, 'VM-HDFCBK', refMsg, t, 'live'), msg(2, 'AX-ICICIB', plain, t, 'live'), msg(3, 'AX-ICICIB', dismissed, t, 'live'));
  const items = await inbox();
  const find = (s) => items.find((i) => i.excerpt.includes(s));
  const r = await call('POST', '/sms/inbox/confirm', { items: [find('SHOPK'), find('SHOPL')].map((i) => ({ id: i.id, transaction: i.transaction })) });
  assert.equal(r.body.imported, 2);
  assert.equal((await call('POST', '/sms/inbox/dismiss', { ids: [find('SHOPM').id] })).body.dismissed, 1);
  const again = await send(msg(11, 'VM-HDFCBK', refMsg, t + 2 * 60 * MIN, 'backfill'), msg(12, 'AX-ICICIB', plain, t + 30_000, 'backfill'), msg(13, 'AX-ICICIB', dismissed, t + 30_000, 'backfill'));
  assert.deepEqual([again.queued, again.duplicates], [0, 3]);
  assert.equal((await call('GET', '/transactions?q=SHOPK')).body.total, 1);
  assert.equal((await call('GET', '/transactions?q=SHOPL')).body.total, 1);
});

test('security is unchanged: no token, no ingest', async () => {
  const r = await call('POST', '/sms/ingest', { messages: [msg(1, 'AX-ICICIB', noRef(999, 'X'), T0, 'live')] });
  assert.equal(r.status, 401);
});
