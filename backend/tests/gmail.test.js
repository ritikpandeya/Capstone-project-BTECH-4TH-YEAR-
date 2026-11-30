// Tests the Gmail integration LOGIC against mocked Google responses. These do NOT prove the live integration works:
// that requires your own Google Cloud credentials and a real authorization (see README).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

process.env.DB_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.GOOGLE_CLIENT_ID = 'test-client-id';
process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret';
process.env.TOKEN_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
const gmail = await import('../services/gmailService.js');
const { db, getMeta } = await import('../database.js');

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64url');
const res = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const msg = (id, subject, text, { html = false, internalDate = String(Date.parse('2026-10-26T10:00:00')) } = {}) => ({
  id, internalDate,
  payload: { headers: [{ name: 'Subject', value: subject }, { name: 'From', value: 'alerts@examplebank.test' }], mimeType: 'multipart/alternative', parts: [{ mimeType: html ? 'text/html' : 'text/plain', body: { data: b64(text) } }] },
});
const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';

let calls, handlers;
function install() {
  calls = [];
  http_set(async (url, opts = {}) => {
    const u = new URL(String(url));
    const body = opts.body ? Object.fromEntries(new URLSearchParams(String(opts.body))) : {};
    calls.push({ path: u.origin + u.pathname, search: u.searchParams, body, auth: opts.headers?.Authorization });
    const h = handlers.find((x) => u.href.includes(x.match));
    if (!h) throw new Error('unexpected request ' + u.href);
    return h.reply(u, body);
  });
}
const http_set = (f) => { gmail.http.fetch = f; };

async function connect(expiresIn = 3600) {
  handlers = [
    { match: 'oauth2.googleapis.com/token', reply: () => res(200, { access_token: 'ACCESS-1', refresh_token: 'REFRESH-1', expires_in: expiresIn, scope: SCOPE }) },
    { match: '/profile', reply: () => res(200, { emailAddress: 'student@example.com' }) },
  ];
  install();
  const url = new URL(gmail.startAuth().url);
  await gmail.handleCallback({ code: 'auth-code', state: url.searchParams.get('state') });
  return url;
}
beforeEach(() => { db.prepare("DELETE FROM meta WHERE key = 'gmail_tokens'").run(); db.exec('DELETE FROM transactions; DELETE FROM import_refs;'); });

test('auth URL uses PKCE, a random state and only the gmail.readonly scope', () => {
  const u = new URL(gmail.startAuth().url);
  assert.equal(u.origin + u.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(u.searchParams.get('scope'), SCOPE);
  assert.equal(u.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(u.searchParams.get('redirect_uri'), 'http://localhost:4000/api/gmail/callback');
  assert.equal(u.searchParams.get('access_type'), 'offline');
  assert.ok(u.searchParams.get('state').length >= 30);
});

test('unconfigured server gives a clear setup error', () => {
  const id = process.env.GOOGLE_CLIENT_ID; delete process.env.GOOGLE_CLIENT_ID;
  assert.throws(() => gmail.startAuth(), (e) => e.details.code === 'not_configured');
  process.env.GOOGLE_CLIENT_ID = id;
});

test('callback: rejects bad state, verifies PKCE, stores tokens encrypted', async () => {
  await assert.rejects(() => gmail.handleCallback({ code: 'x', state: 'bogus' }), (e) => e.details.code === 'invalid_state');
  await assert.rejects(() => gmail.handleCallback({ error: 'access_denied' }), (e) => e.details.code === 'access_denied');
  const authUrl = await connect();
  const exchange = calls.find((c) => c.body.grant_type === 'authorization_code');
  const challenge = crypto.createHash('sha256').update(exchange.body.code_verifier).digest('base64url');
  assert.equal(challenge, authUrl.searchParams.get('code_challenge'));
  assert.deepEqual({ ...gmail.status() }, { configured: true, connected: true, email: 'student@example.com', connectedAt: gmail.status().connectedAt, redirectUri: 'http://localhost:4000/api/gmail/callback', scope: SCOPE });
  const stored = getMeta('gmail_tokens');
  assert.ok(stored && !stored.includes('ACCESS-1') && !stored.includes('REFRESH-1') && !Buffer.from(stored, 'base64').toString('latin1').includes('REFRESH-1'));
});

test('scan: pagination, transaction detection, promo filtering, HTML bodies, duplicates', async () => {
  await connect();
  handlers = [
    { match: '/messages?', reply: (u) => res(200, u.searchParams.get('pageToken') ? { messages: [{ id: 'msgHTML001' }] } : { messages: [{ id: 'msgDEBIT01' }, { id: 'msgPROMO01' }], nextPageToken: 'PAGE2' }) },
    { match: '/messages/msgDEBIT01', reply: () => res(200, msg('msgDEBIT01', 'Transaction alert', 'Rs.450.00 debited from A/c XX1234 on 26-10-2026 to VPA zomato@okaxis. UPI Ref No 629801234567.')) },
    { match: '/messages/msgPROMO01', reply: () => res(200, msg('msgPROMO01', 'Big sale', 'Flat Rs 500 off on shoes. Shop now!')) },
    { match: '/messages/msgHTML001', reply: () => res(200, msg('msgHTML001', 'Credit alert', '<html><body><p>INR 35,000.00 has been <b>credited</b> to your account.</p><p>Ref No: SAL26100012</p></body></html>', { html: true })) },
  ];
  install();
  const p1 = await gmail.scan({ days: 30, senders: 'alerts@examplebank.test, bad!sender' });
  assert.equal(p1.nextPageToken, 'PAGE2');
  assert.deepEqual(p1.stats, { scanned: 2, transactionAlerts: 1, ignored: 1, duplicates: 0 });
  const c = p1.candidates[0];
  assert.deepEqual([c.transaction.type, c.transaction.amount, c.transaction.merchant, c.transaction.date, c.reference, c.accountLast4], ['expense', 450, 'zomato', '2026-10-26', '629801234567', '1234']);
  assert.equal(c.ml.category, 'Food');
  const q = calls.find((x) => x.search.get('q')).search.get('q');
  assert.match(q, /newer_than:30d/); assert.match(q, /from:\(alerts@examplebank\.test\)/); assert.ok(!q.includes('bad!sender'));
  const p2 = await gmail.scan({ pageToken: 'PAGE2' });
  assert.equal(p2.nextPageToken, null);
  assert.equal(p2.candidates[0].transaction.type, 'income');
  assert.equal(p2.candidates[0].transaction.amount, 35000);
  assert.equal(p2.candidates[0].reference, 'SAL26100012');
  assert.equal(p2.candidates[0].transaction.date, '2026-10-26'); // from the email's own timestamp
  // import, then the same scan flags duplicates
  const r = gmail.importItems([{ messageId: c.messageId, reference: c.reference, transaction: c.transaction }]);
  assert.equal(r.imported, 1);
  assert.equal(gmail.importItems([{ messageId: c.messageId, reference: c.reference, transaction: c.transaction }]).duplicates, 1);
  assert.equal(gmail.importItems([{ messageId: 'anotherMsg01', reference: c.reference, transaction: c.transaction }]).duplicates, 1); // same bank reference, different email
  assert.equal((await gmail.scan({})).candidates[0].duplicate, 'This Gmail message was already imported.');
  assert.equal(gmail.importItems([{ messageId: '!!', transaction: c.transaction }]).invalid, 1);
});

test('empty mailbox result is handled', async () => {
  await connect();
  handlers = [{ match: '/messages?', reply: () => res(200, { resultSizeEstimate: 0 }) }];
  install();
  const r = await gmail.scan({});
  assert.deepEqual([r.candidates.length, r.nextPageToken, r.stats.scanned], [0, null, 0]);
});

test('expired access token is refreshed automatically', async () => {
  await connect(1); // expires in 1s -> must refresh before the next call
  handlers = [
    { match: 'oauth2.googleapis.com/token', reply: () => res(200, { access_token: 'ACCESS-2', expires_in: 3600 }) },
    { match: '/messages?', reply: () => res(200, {}) },
  ];
  install();
  await gmail.scan({});
  assert.ok(calls.some((c) => c.body.grant_type === 'refresh_token' && c.body.refresh_token === 'REFRESH-1'));
  assert.equal(calls.find((c) => c.path.endsWith('/messages')).auth, 'Bearer ACCESS-2');
});

test('revoked permission (invalid_grant) clears tokens and asks to reconnect', async () => {
  await connect(1);
  handlers = [{ match: 'oauth2.googleapis.com/token', reply: () => res(400, { error: 'invalid_grant' }) }];
  install();
  await assert.rejects(() => gmail.scan({}), (e) => e.status === 401 && e.details.code === 'reauth_required');
  assert.equal(gmail.status().connected, false);
  await assert.rejects(() => gmail.scan({}), (e) => e.details.code === 'not_connected');
});

test('API disabled and rate-limit errors are explained', async () => {
  await connect();
  handlers = [{ match: '/messages?', reply: () => res(403, { error: { message: 'Gmail API has not been used in project 1 before or it is disabled.', errors: [{ reason: 'accessNotConfigured' }] } }) }];
  install();
  await assert.rejects(() => gmail.scan({}), (e) => e.details.code === 'api_not_enabled');
  handlers = [{ match: '/messages?', reply: () => res(429, { error: { message: 'Too many requests' } }) }];
  install();
  await assert.rejects(() => gmail.scan({}), (e) => e.status === 429 && e.details.code === 'rate_limited');
});

test('disconnect revokes at Google and deletes the stored tokens', async () => {
  await connect();
  handlers = [{ match: 'oauth2.googleapis.com/revoke', reply: () => res(200, {}) }];
  install();
  assert.equal((await gmail.disconnect()).revokedAtGoogle, true);
  assert.equal(calls[0].body.token, 'REFRESH-1');
  assert.equal(getMeta('gmail_tokens'), null);
});
