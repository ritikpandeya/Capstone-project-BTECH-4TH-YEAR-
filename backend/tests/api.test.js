import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.DB_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.AUTO_SEED = 'false';
process.env.AUTH_USERNAME = 'testuser';
process.env.AUTH_PASSWORD = 'TestPassword123!';
process.env.AUTH_TOKEN_SECRET = 'test-secret-key-for-automated-tests-123456';

const { startServer } = await import('../server.js');
const { currentMonth } = await import('../utils/dates.js');

let server, base, authToken;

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
  authToken = data.token;
});

after(() => server.close());

const call = async (method, path, body) => {
  const res = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${authToken}`
    },
    body: body ? JSON.stringify(body) : undefined
  });

  return {
    status: res.status,
    body: await res.json().catch(() => null)
  };
};

const M = currentMonth();
const tx = (o = {}) => ({ type: 'expense', amount: 500, description: 'Lunch', merchant: 'Cafe', category: 'Food', paymentMethod: 'UPI', date: `${M}-05`, ...o });

test('health check', async () => {
  const r = await call('GET', '/health');
  assert.equal(r.status, 200);
  assert.equal(r.body.status, 'ok');
});

test('transaction validation rejects bad input', async () => {
  assert.equal((await call('POST', '/transactions', tx({ amount: -5 }))).status, 400);
  assert.equal((await call('POST', '/transactions', tx({ date: '2026-13-45' }))).status, 400);
  assert.equal((await call('POST', '/transactions', tx({ category: 'Salary' }))).status, 400);
});

test('transaction CRUD', async () => {
  const c = await call('POST', '/transactions', tx());
  assert.equal(c.status, 201);
  const id = c.body.id;
  assert.equal((await call('GET', `/transactions/${id}`)).body.amount, 500);
  const u = await call('PUT', `/transactions/${id}`, tx({ amount: 750.5 }));
  assert.equal(u.body.amount, 750.5);
  assert.equal((await call('DELETE', `/transactions/${id}`)).status, 200);
  assert.equal((await call('GET', `/transactions/${id}`)).status, 404);
});

test('budget spent includes refunds as reductions, duplicates rejected', async () => {
  await call('POST', '/transactions', tx({ category: 'Shopping', amount: 1000, description: 'Shoes' }));
  await call('POST', '/transactions', tx({ type: 'refund', category: 'Shopping', amount: 200, description: 'Return' }));
  const b = await call('POST', '/budgets', { category: 'Shopping', month: M, limit: 1000 });
  assert.equal(b.status, 201);
  assert.equal(b.body.spent, 800);
  assert.equal(b.body.status, 'warning');
  assert.equal((await call('POST', '/budgets', { category: 'Shopping', month: M, limit: 2000 })).status, 409);
  await call('POST', '/transactions', tx({ category: 'Shopping', amount: 500, description: 'Bag' }));
  const list = await call('GET', `/budgets?month=${M}`);
  assert.equal(list.body.budgets[0].status, 'over');
});

test('dashboard totals come from the database', async () => {
  await call('POST', '/transactions', tx({ type: 'income', category: 'Salary', amount: 50000, description: 'Salary' }));
  const d = (await call('GET', `/dashboard/summary?month=${M}`)).body;
  assert.equal(d.totals.income, 50000);
  assert.ok(d.totals.expenses > 0);
  assert.equal(d.totals.savings, d.totals.income - d.totals.expenses);
  assert.ok(d.health.score >= 0 && d.health.score <= 100);
});

test('alert import: preview, confirm, duplicate blocked', async () => {
  const text = 'Rs. 450.00 debited from your account for UPI payment to Zomato on 26-10-2026.';
  const p = await call('POST', '/import/alert/preview', { text });
  assert.equal(p.status, 200);
  assert.equal(p.body.data.merchant, 'Zomato');
  const c = await call('POST', '/import/alert/confirm', { text, transaction: { ...p.body.data, description: 'Zomato dinner' } });
  assert.equal(c.status, 201);
  assert.equal((await call('POST', '/import/alert/confirm', { text, transaction: p.body.data })).status, 409);
  assert.equal((await call('POST', '/import/alert/preview', { text: 'no amount here' })).status, 422);
});

test('CSV import is validated and not duplicated', async () => {
  const csv = 'Date,Type,Category,Description,Merchant,Payment Method,Amount (INR),Notes\n2026-01-05,expense,Food,Pizza,Dominos,UPI,350,\n2026-01-06,expense,Food,Bad row,,UPI,abc,\n';
  const p = await call('POST', '/import/csv/preview', { csv });
  assert.equal(p.body.summary.valid, 1);
  assert.equal(p.body.summary.invalid, 1);
  assert.equal((await call('POST', '/import/csv/confirm', { csv })).body.inserted, 1);
  assert.equal((await call('POST', '/import/csv/confirm', { csv })).body.inserted, 0);
});

test('backup and restore round trip; restore needs confirm and valid data', async () => {
  const backup = (await call('GET', '/data/backup')).body;
  const n = backup.transactions.length;
  assert.equal((await call('POST', '/data/restore', { backup })).status, 400);
  assert.equal((await call('POST', '/data/restore', { confirm: true, backup: { app: 'x' } })).status, 400);
  assert.equal((await call('POST', '/data/restore', { confirm: true, backup })).status, 200);
  assert.equal((await call('GET', '/transactions?pageSize=100')).body.total, n);
});

test('insights and reports respond', async () => {
  assert.equal((await call('GET', '/insights')).body.sufficientData, false); // only 4 expenses so far
  await call('POST', '/transactions', tx({ description: 'Dinner', amount: 900 }));
  await call('POST', '/transactions', tx({ description: 'Taxi', category: 'Transport', amount: 300 }));
  const i = (await call('GET', '/insights')).body;
  assert.equal(i.method, 'rule-based');
  assert.equal(i.sufficientData, true);
  assert.equal((await call('GET', '/reports/monthly')).body.months.length, 12);
  assert.equal((await call('GET', '/reports/categories')).status, 200);
});

test('unknown route returns JSON 404', async () => {
  assert.equal((await call('GET', '/nope')).status, 404);
});
