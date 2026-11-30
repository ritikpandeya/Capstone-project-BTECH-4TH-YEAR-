import crypto from 'node:crypto';

const attempts = new Map();
const TOKEN_LIFETIME_SECONDS = 12 * 60 * 60;

function safeEqual(a, b) {
  const hashA = crypto.createHash('sha256').update(String(a)).digest();
  const hashB = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function getSecret() {
  const secret = process.env.AUTH_TOKEN_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error('AUTH_TOKEN_SECRET must contain at least 32 characters.');
  }
  return secret;
}

export function login(username, password, ip = 'unknown') {
  const now = Date.now();
  const record = attempts.get(ip) || { count: 0, start: now };

  if (now - record.start > 15 * 60 * 1000) {
    record.count = 0;
    record.start = now;
  }

  if (record.count >= 5) {
    return { ok: false, status: 429, error: 'Too many login attempts. Try again after 15 minutes.' };
  }

  record.count += 1;
  attempts.set(ip, record);

  const expectedUsername = process.env.AUTH_USERNAME || '';
  const expectedPassword = process.env.AUTH_PASSWORD || '';

  if (!expectedUsername || !expectedPassword) {
    return { ok: false, status: 503, error: 'Login is not configured on the server.' };
  }

  if (!safeEqual(username, expectedUsername) || !safeEqual(password, expectedPassword)) {
    return { ok: false, status: 401, error: 'Invalid username or password.' };
  }

  attempts.delete(ip);

  const payload = Buffer.from(JSON.stringify({
    sub: expectedUsername,
    exp: Math.floor(Date.now() / 1000) + TOKEN_LIFETIME_SECONDS
  })).toString('base64url');

  const signature = crypto
    .createHmac('sha256', getSecret())
    .update(payload)
    .digest('base64url');

  return { ok: true, token: `${payload}.${signature}` };
}

export function verifyToken(token) {
  try {
    const [payload, signature] = String(token || '').split('.');
    if (!payload || !signature) return false;

    const expected = crypto
      .createHmac('sha256', getSecret())
      .update(payload)
      .digest();

    const received = Buffer.from(signature, 'base64url');
    if (received.length !== expected.length || !crypto.timingSafeEqual(received, expected)) {
      return false;
    }

    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return data.sub === process.env.AUTH_USERNAME &&
      Number.isFinite(data.exp) &&
      data.exp > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

export function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';

  if (!verifyToken(token)) {
    return res.status(401).json({ error: 'Authentication required. Please log in.' });
  }

  next();
}
