// Rule-based parser for pasted bank/UPI/card alerts. Runs only on text the user pastes.
import crypto from 'node:crypto';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from '../utils/constants.js';
import { pad, todayStr } from '../utils/dates.js';

const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const KEYWORDS = [
  ['Salary', /salary|payroll/], ['Freelance', /freelance|invoice|client payment/],
  ['Food', /zomato|swiggy|restaurant|cafe|domino|mcdonald|starbucks|kfc|bigbasket|blinkit|zepto|grocer/],
  ['Shopping', /amazon|flipkart|myntra|ajio|meesho|nykaa|mall/],
  ['Transport', /uber|\bola\b|rapido|petrol|fuel|metro|fastag/],
  ['Entertainment', /netflix|spotify|hotstar|bookmyshow|prime video|youtube/],
  ['Bills', /electricity|bses|airtel|jio|vodafone|recharge|broadband|\bbill\b|\bgas\b|\brent\b/],
  ['Healthcare', /pharmacy|apollo|hospital|clinic|1mg|medplus|medical/],
  ['Education', /udemy|coursera|school|college|tuition|\bfees?\b/],
  ['Travel', /makemytrip|irctc|indigo|goibibo|hotel|airline|oyo/],
];

export const normalizeText = (t) => t.replace(/\s+/g, ' ').trim().toLowerCase();
export const hashText = (t) => 'alert:' + crypto.createHash('sha256').update(normalizeText(t)).digest('hex');

export function guessCategory(text, type) {
  const allowed = type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const lower = text.toLowerCase();
  const hit = KEYWORDS.find(([cat, re]) => allowed.includes(cat) && re.test(lower));
  return hit ? hit[0] : 'Other';
}

function makeDate(y, m, d) {
  y = Number(y); m = Number(m); d = Number(d);
  if (y < 100) y += 2000;
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null;
}

export function parseDate(t) {
  let m;
  if ((m = t.match(/\b(\d{4})-(\d{2})-(\d{2})\b/))) return makeDate(m[1], m[2], m[3]);
  if ((m = t.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/))) return makeDate(m[3], m[2], m[1]);
  if ((m = t.match(/\b(\d{1,2})[\s-]([A-Za-z]{3})[a-z]*[\s,-]+(\d{2,4})\b/))) {
    const mo = MON.indexOf(m[2].toLowerCase()) + 1;
    if (mo) return makeDate(m[3], mo, m[1]);
  }
  return null;
}

function parseMerchant(t, type) {
  const vpa = t.match(/\bVPA\s+([\w.-]+)@/i);
  if (vpa) return vpa[1].replace(/[._-]+/g, ' ').trim();
  const end = "(?=\\s+on\\b|\\s+via\\b|\\s+ref\\b|\\s+using\\b|\\s+for\\b|\\s+towards\\b|\\s+is\\b|\\s+has\\b|[.,;]|$)";
  const cls = "([A-Za-z0-9&' -]{2,40}?)";
  const tries = [
    new RegExp('\\bmerchant\\s*[:-]\\s*' + cls + end, 'i'),
    new RegExp('\\b(?:to|at|@)\\s+(?!your\\b|account\\b|a/c\\b|card\\b|the\\b)' + cls + end, 'i'),
  ];
  if (type !== 'expense') tries.push(new RegExp('\\bfrom\\s+(?!your\\b|account\\b)' + cls + end, 'i'));
  for (const re of tries) {
    const m = t.match(re);
    if (m && m[1].trim()) return m[1].trim();
  }
  return /salary/i.test(t) ? 'Employer' : '';
}

const REF_RE = /\b(?:upi\s*ref(?:erence)?(?:\s*(?:no|number|id))?|ref(?:erence)?(?:\s*(?:no|number|id))?|rrn|utr|txn\s*(?:id|no|ref)?|transaction\s*(?:id|no|ref(?:erence)?)?|imps\s*ref)\.?\s*(?:is\s*)?[:#-]?\s*([A-Za-z0-9]{6,24})\b/gi;

// Bank reference number (must contain a digit, so words like "successful" are not mistaken for one)
export function parseReference(text) {
  for (const m of text.matchAll(REF_RE)) if (/\d/.test(m[1])) return m[1].toUpperCase();
  return null;
}

export function parseAccountLast4(text) {
  const m = text.match(/(?:a\/c|acct?|account|card)(?:\s*(?:no\.?|number))?\s*(?:ending(?:\s+with)?|[:-])?\s*[xX*]*(\d{4})\b/i);
  return m ? m[1] : null;
}

export function parseAlert(raw, { fallbackDate } = {}) {
  const text = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!text) return { ok: false, error: 'The message is empty.' };
  const a = text.match(/(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d+)?)/i);
  if (!a) return { ok: false, error: 'Could not find an amount such as "Rs. 450" or "INR 1,200" in this message. Check the text or add the transaction manually.' };
  const amount = parseFloat(a[1].replace(/,/g, ''));
  if (!(amount > 0)) return { ok: false, error: 'The amount in this message is not greater than zero.' };

  const debit = /\b(debited|spent|paid|payment of|withdrawn|purchase|sent)\b/i.test(text);
  const credit = /\b(credited|received|deposited|salary)\b/i.test(text);
  let type = 'expense';
  if (/\b(refund(ed)?|reversal|reversed)\b/i.test(text)) type = 'refund';
  else if (credit && !debit) type = 'income';

  const merchant = parseMerchant(text, type);
  const category = guessCategory(text + ' ' + merchant, type);
  const paymentMethod = /\bupi\b/i.test(text) ? 'UPI' : /credit card/i.test(text) ? 'Credit Card' : /\bcard\b/i.test(text) ? 'Debit Card' : /net ?banking|neft|imps|rtgs/i.test(text) ? 'Net Banking' : 'Other';
  const found = parseDate(text);
  const signals = debit || credit || type === 'refund'; // does it contain a real debit/credit/refund verb?
  const label = { income: 'Credit', expense: 'Payment', refund: 'Refund' }[type];
  return {
    ok: true,
    importHash: hashText(text),
    data: { type, amount, merchant, description: merchant ? `${label} — ${merchant}` : `${label} from alert`, category, paymentMethod, date: found || fallbackDate || todayStr(), notes: 'Imported from pasted alert (demo)' },
    dateDetected: !!found,
    reference: parseReference(text),
    accountLast4: parseAccountLast4(text),
    signals,
  };
}
