import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.DB_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.AUTO_SEED = 'false';
process.env.AUTH_USERNAME = 'testuser';
process.env.AUTH_PASSWORD = 'TestPassword123!';
process.env.AUTH_TOKEN_SECRET = 'test-secret-key-for-automated-tests-123456';

const { startServer } = await import('../server.js');

let server, base, token, appToken;

before(async () => {
  server = startServer(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;

  const login = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: 'testuser',
      password: 'TestPassword123!'
    })
  });

  const data = await login.json();
  assert.equal(login.status, 200);
  appToken = data.token;
});

after(() => server.close());

const call = async (method, path, body, headers = {}) => {
  const r = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${appToken}`,
      ...headers
    },
    body: body ? JSON.stringify(body) : undefined
  });

  return {
    status: r.status,
    body: await r.json().catch(() => null)
  };
};

const auth = () => ({ Authorization: 'Bearer ' + token });
const now = Date.now();
const DEBIT = { id: 1, sender: 'VM-HDFCBK', receivedAt: now - 5000, body: 'Rs.450.00 debited from A/c XX1234 on 26-10-26 to VPA zomato@okaxis. UPI Ref No 629801234567.' };
const SALARY = { id: 2, sender: 'AX-SBIINB', receivedAt: now - 4000, body: 'Salary of INR 35,000.00 credited to your A/c XX9876. Ref No SAL2610000123.' };
const PROMO = { id: 3, sender: 'AX-PROMO', receivedAt: now - 3000, body: 'Flat 50% off today only. Use code SAVE50.' };

test('pairing: wrong code rejected, correct code works once', async () => {
  assert.equal((await call('POST', '/sms/pair', { code: 'WRONGCOD' })).status, 401);
  const { body } = await call('POST', '/sms/pairing-code');
  assert.equal(body.code.length, 8);
  const p = await call('POST', '/sms/pair', { code: body.code.toLowerCase(), name: 'Test phone' });
  assert.equal(p.status, 201);
  assert.match(p.body.token, /^sst_[0-9a-f]{64}$/);
  token = p.body.token;
  assert.equal((await call('POST', '/sms/pair', { code: body.code })).status, 401); // single use
  assert.equal((await call('GET', '/sms/ping', null, auth())).body.device, 'Test phone');
});

test('ingest requires a valid device token', async () => {
  assert.equal((await call('POST', '/sms/ingest', { messages: [DEBIT] })).status, 401);
  assert.equal((await call('POST', '/sms/ingest', { messages: [DEBIT] }, { Authorization: 'Bearer sst_' + '0'.repeat(64) })).status, 401);
  assert.equal((await call('POST', '/sms/ingest', { messages: [] }, auth())).status, 400);
});

test('ingest queues only transaction messages and blocks duplicates', async () => {
  const r = await call('POST', '/sms/ingest', { messages: [DEBIT, SALARY, PROMO] }, auth());
  assert.deepEqual(r.body, { received: 3, queued: 2, duplicates: 0, ignored: 1 });
  const again = await call('POST', '/sms/ingest', { messages: [DEBIT, SALARY] }, auth());
  assert.deepEqual([again.body.queued, again.body.duplicates], [0, 2]);
  const inbox = (await call('GET', '/sms/inbox')).body.items;
  assert.equal(inbox.length, 2);
  const d = inbox.find((i) => i.reference === '629801234567');
  assert.deepEqual([d.transaction.amount, d.transaction.merchant, d.transaction.type, d.ml.category], [450, 'zomato', 'expense', 'Food']);
});

test('review and confirm creates the transaction exactly once; reference blocks the same bank txn from other channels', async () => {
  const d = (await call('GET', '/sms/inbox')).body.items.find((i) => i.reference === '629801234567');
  const bad = await call('POST', '/sms/inbox/confirm', { items: [{ id: d.id, transaction: { ...d.transaction, amount: -1 } }] });
  assert.equal(bad.body.invalid, 1);
  const ok = await call('POST', '/sms/inbox/confirm', { items: [{ id: d.id, transaction: d.transaction }] });
  assert.equal(ok.body.imported, 1);
  assert.equal((await call('POST', '/sms/inbox/confirm', { items: [{ id: d.id, transaction: d.transaction }] })).body.results[0].status, 'not_pending');
  const list = (await call('GET', '/transactions?q=zomato')).body;
  assert.equal(list.total, 1);
  assert.match(list.items[0].notes, /phone SMS/);
  // the same bank reference arriving through the pasted-alert path is refused
  const text = 'Rs. 450.00 debited from your account to Zomato. UPI Ref No 629801234567.';
  const prev = (await call('POST', '/import/alert/preview', { text })).body;
  assert.equal(prev.duplicate, true);
  assert.equal((await call('POST', '/import/alert/confirm', { text, reference: prev.reference, transaction: prev.data })).status, 409);
});

test('dismiss, revoke, and the remote-access guard', async () => {
  const s = (await call('GET', '/sms/inbox')).body.items.find((i) => i.reference === 'SAL2610000123');
  assert.equal((await call('POST', '/sms/inbox/dismiss', { ids: [s.id] })).body.dismissed, 1);
  assert.equal((await call('GET', '/sms/inbox')).body.items.length, 0);
  // a request that looks remote (proxy header) may reach only the phone endpoints
  assert.equal((await call('GET', '/transactions', null, { 'X-Forwarded-For': '203.0.113.9' })).status, 403);
  assert.equal((await call('GET', '/sms/ping', null, { 'X-Forwarded-For': '203.0.113.9' })).status, 401);
  const dev = (await call('GET', '/sms/devices')).body.devices[0];
  assert.equal((await call('DELETE', `/sms/devices/${dev.id}`)).status, 200);
  assert.equal((await call('GET', '/sms/ping', null, auth())).status, 401);
});

test('ML endpoints work over HTTP', async () => {
  const p = await call('POST', '/ml/predict', { merchant: 'Swiggy', description: 'dinner' });
  assert.equal(p.body.prediction.category, 'Food');
  assert.equal((await call('POST', '/ml/feedback', { merchant: 'Swiggy', predictedCategory: 'Food', finalCategory: 'Food' })).status, 201);
  assert.equal((await call('POST', '/ml/feedback', { merchant: 'Swiggy', finalCategory: 'Salary' })).status, 400);
  assert.equal((await call('GET', '/ml/status')).body.feedback.total, 1);
});
