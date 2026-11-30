// SMS-only classification helpers. They wrap the shared alert parser WITHOUT changing it
// (the same parser is used by the Gmail and manual-paste imports).
//   1. Real OTP / verification messages are never treated as transactions.
//   2. A transaction alert that merely carries an OTP warning in its footer ("Never share OTP") is kept.
//   3. Alerts worded with "transferred" are understood (the shared parser has no such verb).
import { parseAlert } from './alertParserService.js';

const OTP_WORDS = '(?:otp|one[- ]?time[- ](?:password|pin)|verification code|passcode|security code|authentication code|auth code)';
// "123456 is your OTP ..."
const OTP_A = new RegExp('\\b\\d{4,8}\\b\\s+(?:is|are)\\s+(?:your|the|ur)\\s+(?:\\w+\\s+){0,2}?' + OTP_WORDS, 'i');
// "OTP: 123456", "OTP is 123456", "verification code 4821"
const OTP_B = new RegExp(OTP_WORDS + '\\s*(?:is|:|-|=)?\\s*\\d{4,8}\\b', 'i');
// "OTP for txn of Rs 1,200.00 at FLIPKART is 482913"
const OTP_C = new RegExp(OTP_WORDS + '\\s+(?:for|to)\\b(?:[^.\\n]|\\.(?=\\d)){0,120}?(?:\\bis\\b|:)\\s*\\d{4,8}\\b', 'i');
const OTP_ANY = new RegExp(OTP_WORDS, 'i');
// Wording that shows a transaction has ALREADY happened (an OTP request never says this)
const COMPLETED = /\b(?:debited|credited|spent|paid|withdrawn|received|deposited|transferred|reversed|refunded)\b|\bsent\s+(?:rs\.?|inr|\u20B9)|(?:rs\.?|inr|\u20B9)\s*[\d,]+(?:\.\d+)?\s+purchase\b|\bpurchase\s+(?:done|made|successful|completed)\b/i;

// True for messages whose purpose is to deliver or request an OTP/verification code.
export function isOtpMessage(body) {
  const t = String(body || '');
  if (OTP_A.test(t) || OTP_B.test(t) || OTP_C.test(t)) return true; // contains an actual code
  return OTP_ANY.test(t) && !COMPLETED.test(t); // mentions OTP and describes no completed transaction
}

// Direction of "transferred" wording: money coming IN to you, otherwise treated as money going OUT.
export function transferDirection(body) {
  if (/\btransferred\s+(?:in\s+)?to\s+(?:your|ur)\b/i.test(body)) return 'credit';
  if (/\btransferred\s+from\s+(?!your\b|ur\b|(?:a\/c|acct?|account|card)\b)/i.test(body)) return 'credit';
  return 'debit';
}

export const rewriteTransfer = (body) => body.replace(/\btransferred\b/i, transferDirection(body) === 'credit' ? 'credited' : 'debited');

// Returns { ok: true, parsed } for a real transaction alert, else { ok: false, reason }.
export function prepareSms(body, opts = {}) {
  if (isOtpMessage(body)) return { ok: false, reason: 'otp' };
  let parsed = parseAlert(body, opts);
  if (parsed.ok && !parsed.signals && /\btransferred\b/i.test(body)) parsed = parseAlert(rewriteTransfer(body), opts);
  if (!parsed.ok) return { ok: false, reason: 'unparseable' };
  if (!parsed.signals) return { ok: false, reason: 'no-transaction-wording' };
  return { ok: true, parsed };
}
