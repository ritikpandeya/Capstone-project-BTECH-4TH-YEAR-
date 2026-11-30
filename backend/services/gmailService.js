// Gmail integration using the official Gmail REST API and OAuth 2.0 (authorization code + PKCE).
// Scope: gmail.readonly (the narrowest scope that lets an app read message bodies). Nothing is ever sent, deleted or modified.
// Tokens are encrypted (AES-256-GCM) in the local database and are never logged or returned to the browser.
import crypto from 'node:crypto';
import { db, getMeta, setMeta } from '../database.js';
import { decrypt, encrypt } from '../utils/secrets.js';
import { ApiError } from '../utils/errors.js';
import { checkTransaction } from '../utils/validate.js';
import { parseAlert } from './alertParserService.js';
import { hashExists } from './transactionService.js';
import { createImported, refExists, refKeyOf } from './refService.js';
import { predictCategory } from './mlService.js';

export const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';

// Tests replace http.fetch with a mock. Production uses the real fetch.
export const http = { fetch: (...a) => globalThis.fetch(...a) };

export class GmailError extends ApiError {
  constructor(status, code, message) { super(status, message, { code }); }
}

export function config() {
  const e = process.env;
  return {
    clientId: e.GOOGLE_CLIENT_ID || '', clientSecret: e.GOOGLE_CLIENT_SECRET || '',
    redirectUri: e.GOOGLE_REDIRECT_URI || 'http://localhost:4000/api/gmail/callback',
    frontendUrl: (e.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, ''),
    configured: !!(e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET),
  };
}

// ---------- token storage ----------
function saveTokens(t) { setMeta('gmail_tokens', encrypt(JSON.stringify(t))); }
function clearTokens() { db.prepare("DELETE FROM meta WHERE key = 'gmail_tokens'").run(); }
function loadTokens() {
  const raw = getMeta('gmail_tokens');
  if (!raw) return null;
  try { return JSON.parse(decrypt(raw)); } catch { clearTokens(); return null; }
}

export function status() {
  const c = config();
  const t = loadTokens();
  return { configured: c.configured, connected: !!t, email: t?.email || null, connectedAt: t?.connectedAt || null, redirectUri: c.redirectUri, scope: SCOPE };
}

// ---------- OAuth ----------
const pending = new Map(); // state -> { verifier, expires }
const b64url = (buf) => buf.toString('base64url');

export function startAuth() {
  const c = config();
  if (!c.configured) throw new GmailError(400, 'not_configured', 'Gmail is not configured. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to backend/.env (see the README) and restart the backend.');
  for (const [k, v] of pending) if (v.expires < Date.now()) pending.delete(k);
  const state = b64url(crypto.randomBytes(24));
  const verifier = b64url(crypto.randomBytes(48));
  pending.set(state, { verifier, expires: Date.now() + 10 * 60 * 1000 });
  const p = new URLSearchParams({
    client_id: c.clientId, redirect_uri: c.redirectUri, response_type: 'code', scope: SCOPE,
    access_type: 'offline', prompt: 'consent', state,
    code_challenge: b64url(crypto.createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256',
  });
  return { url: `${AUTH_URL}?${p}` };
}

async function tokenRequest(params) {
  const c = config();
  let res;
  try {
    res = await http.fetch(TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, ...params }) });
  } catch { throw new GmailError(502, 'network', 'Could not reach Google. Check your internet connection.'); }
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, body };
}

export async function handleCallback({ code, state, error }) {
  if (error) throw new GmailError(400, error === 'access_denied' ? 'access_denied' : 'oauth_error', error === 'access_denied' ? 'You declined access on the Google consent screen.' : 'Google returned an error: ' + String(error).slice(0, 80));
  const entry = pending.get(state);
  pending.delete(state);
  if (!code || !entry || entry.expires < Date.now()) throw new GmailError(400, 'invalid_state', 'The sign-in session expired or is invalid. Please click "Connect Gmail" again.');
  const c = config();
  const { ok, body } = await tokenRequest({ code, grant_type: 'authorization_code', redirect_uri: c.redirectUri, code_verifier: entry.verifier });
  if (!ok) throw new GmailError(400, 'token_exchange_failed', 'Google rejected the sign-in: ' + String(body.error_description || body.error || 'unknown error').slice(0, 160));
  if (!String(body.scope || '').includes('gmail.readonly')) throw new GmailError(400, 'scope_missing', 'The Gmail read permission was not granted. Please try again and tick the Gmail permission.');
  const prev = loadTokens();
  const refreshToken = body.refresh_token || prev?.refreshToken;
  if (!refreshToken) throw new GmailError(400, 'no_refresh_token', 'Google did not return a refresh token. Remove SmartSpend at myaccount.google.com/permissions and connect again.');
  const tokens = { accessToken: body.access_token, refreshToken, expiresAt: Date.now() + (Number(body.expires_in) || 3600) * 1000, email: null, connectedAt: new Date().toISOString() };
  saveTokens(tokens);
  try { tokens.email = (await api('/profile')).emailAddress; saveTokens(tokens); } catch (e) { clearTokens(); throw e; }
  return { email: tokens.email };
}

async function refresh() {
  const t = loadTokens();
  if (!t) throw new GmailError(401, 'not_connected', 'Gmail is not connected.');
  const { ok, body } = await tokenRequest({ grant_type: 'refresh_token', refresh_token: t.refreshToken });
  if (!ok) {
    if (body.error === 'invalid_grant') { clearTokens(); throw new GmailError(401, 'reauth_required', 'Google access was revoked or has expired. Please connect Gmail again.'); }
    throw new GmailError(502, 'google_error', 'Google could not refresh the sign-in: ' + String(body.error_description || body.error || 'unknown').slice(0, 120));
  }
  const n = { ...t, accessToken: body.access_token, expiresAt: Date.now() + (Number(body.expires_in) || 3600) * 1000, refreshToken: body.refresh_token || t.refreshToken };
  saveTokens(n);
  return n;
}

async function accessToken() {
  const t = loadTokens();
  if (!t) throw new GmailError(401, 'not_connected', 'Gmail is not connected.');
  return t.expiresAt > Date.now() + 60_000 ? t.accessToken : (await refresh()).accessToken;
}

async function api(path, params = {}, retried = false) {
  const url = new URL(API + path);
  Object.entries(params).forEach(([k, v]) => v !== undefined && v !== null && v !== '' && url.searchParams.set(k, v));
  let res;
  try { res = await http.fetch(url, { headers: { Authorization: 'Bearer ' + (await accessToken()) } }); }
  catch (e) { if (e instanceof ApiError) throw e; throw new GmailError(502, 'network', 'Could not reach Gmail. Check your internet connection.'); }
  if (res.status === 401 && !retried) { await refresh(); return api(path, params, true); }
  if (res.ok) return res.json();
  const err = (await res.json().catch(() => ({}))).error || {};
  const reason = err.errors?.[0]?.reason || err.status || '';
  const msg = String(err.message || '');
  if (res.status === 401) { clearTokens(); throw new GmailError(401, 'reauth_required', 'Gmail sign-in expired. Please connect Gmail again.'); }
  if (res.status === 403 && /accessNotConfigured|SERVICE_DISABLED|has not been used|is disabled/i.test(reason + msg))
    throw new GmailError(403, 'api_not_enabled', 'The Gmail API is not enabled for your Google Cloud project. Enable it in APIs & Services > Library, wait a minute, then retry.');
  if (res.status === 403 && /insufficient|scope/i.test(reason + msg)) throw new GmailError(403, 'reauth_required', 'Gmail permission is missing. Please connect Gmail again.');
  if (res.status === 429 || (res.status === 403 && /rateLimit|quota/i.test(reason + msg))) throw new GmailError(429, 'rate_limited', 'Gmail is rate-limiting requests. Wait a minute and try again.');
  if (res.status >= 500) throw new GmailError(502, 'google_unavailable', 'Gmail is temporarily unavailable. Try again shortly.');
  throw new GmailError(res.status === 404 ? 404 : 502, 'gmail_error', 'Gmail returned an error: ' + msg.slice(0, 120));
}

export async function disconnect() {
  const t = loadTokens();
  clearTokens();
  if (t) { try { await http.fetch(REVOKE_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: t.refreshToken }) }); } catch { /* best effort */ } }
  return { disconnected: true, revokedAtGoogle: !!t };
}

// ---------- message reading ----------
const decodePart = (data) => Buffer.from(data, 'base64url').toString('utf8');

export function htmlToText(html) {
  return html
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/(p|div|tr|li)>/gi, '\n').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/[ \t\r\f]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
}

export function extractBody(payload) {
  const plain = [];
  const html = [];
  (function walk(p) {
    if (!p) return;
    if (p.mimeType === 'text/plain' && p.body?.data) plain.push(decodePart(p.body.data));
    else if (p.mimeType === 'text/html' && p.body?.data) html.push(decodePart(p.body.data));
    (p.parts || []).forEach(walk);
  })(payload);
  return (plain.join('\n') || htmlToText(html.join('\n'))).slice(0, 6000);
}

const header = (payload, name) => (payload?.headers || []).find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';
const isoFromMs = (ms) => { const d = new Date(Number(ms)); return isNaN(d) ? undefined : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export function candidateFromMessage(msg) {
  const subject = header(msg.payload, 'Subject');
  const body = extractBody(msg.payload);
  const parsed = parseAlert(`${subject}. ${body}`, { fallbackDate: isoFromMs(msg.internalDate) });
  if (!parsed.ok || !parsed.signals) return null;
  const rule = parsed.data.category;
  const ml = parsed.data.type === 'income' ? null : predictCategory({ merchant: parsed.data.merchant, description: parsed.data.merchant ? '' : subject });
  const key = refKeyOf(parsed.reference);
  const duplicate = hashExists('gmail:' + msg.id) ? 'This Gmail message was already imported.' : refExists(key) ? 'A transaction with this reference number was already imported.' : null;
  return {
    messageId: msg.id, subject: subject.slice(0, 140), from: header(msg.payload, 'From').slice(0, 100), receivedDate: isoFromMs(msg.internalDate),
    excerpt: body.replace(/\s+/g, ' ').slice(0, 200), reference: parsed.reference, accountLast4: parsed.accountLast4, dateDetected: parsed.dateDetected,
    duplicate, ruleCategory: rule, ml,
    transaction: { ...parsed.data, category: ml && !ml.lowConfidence ? ml.category : rule, notes: 'Imported from Gmail' + (parsed.reference ? ` · Ref ${parsed.reference}` : '') },
  };
}

export async function scan({ days = 30, senders = '', pageToken = '', maxResults = 20 } = {}) {
  const d = Math.min(365, Math.max(1, parseInt(days, 10) || 30));
  const max = Math.min(50, Math.max(1, parseInt(maxResults, 10) || 20));
  const list = String(senders).split(/[\s,]+/).filter((s) => /^[\w.@+-]{3,80}$/.test(s)).slice(0, 10);
  const q = `newer_than:${d}d (debited OR credited OR spent OR "payment of" OR transaction OR UPI OR withdrawn OR refund)` + (list.length ? ` from:(${list.join(' OR ')})` : '');
  const res = await api('/messages', { q, maxResults: max, pageToken: pageToken || undefined });
  const ids = (res.messages || []).map((m) => m.id);
  const candidates = [];
  let ignored = 0;
  for (let i = 0; i < ids.length; i += 5) {
    const msgs = await Promise.all(ids.slice(i, i + 5).map((id) => api('/messages/' + id, { format: 'full' }).catch((e) => (e.status === 404 ? null : Promise.reject(e)))));
    for (const m of msgs) { const c = m && candidateFromMessage(m); if (c) candidates.push(c); else ignored++; }
  }
  return {
    candidates, nextPageToken: res.nextPageToken || null,
    stats: { scanned: ids.length, transactionAlerts: candidates.length, ignored, duplicates: candidates.filter((c) => c.duplicate).length },
  };
}

export function importItems(items) {
  if (!Array.isArray(items) || !items.length) throw new ApiError(400, 'Select at least one email to import.');
  if (items.length > 100) throw new ApiError(400, 'Import at most 100 emails at a time.');
  const results = items.map((it) => {
    const id = it?.messageId;
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{6,64}$/.test(id)) return { messageId: id, status: 'invalid', errors: { messageId: 'Invalid message id' } };
    const { ok, data, errors } = checkTransaction(it.transaction);
    if (!ok) return { messageId: id, status: 'invalid', errors };
    const reference = typeof it.reference === 'string' && /^[A-Za-z0-9]{6,24}$/.test(it.reference) ? it.reference : null;
    const importHash = 'gmail:' + id;
    const key = refKeyOf(reference);
    if (hashExists(importHash) || refExists(key)) return { messageId: id, status: 'duplicate' };
    if (!data.notes) data.notes = 'Imported from Gmail' + (reference ? ` · Ref ${reference}` : '');
    const tx = createImported(data, { source: 'alert', importHash, refKey: key, channel: 'gmail' });
    return { messageId: id, status: 'imported', id: tx.id };
  });
  const count = (s) => results.filter((r) => r.status === s).length;
  return { imported: count('imported'), duplicates: count('duplicate'), invalid: count('invalid'), results };
}
