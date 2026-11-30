import crypto from 'node:crypto';
import { ApiError } from '../utils/errors.js';
import { checkTransaction } from '../utils/validate.js';
import { pad } from '../utils/dates.js';
import { fromPaise } from '../utils/money.js';
import { hashExists } from './transactionService.js';
import { predictCategory } from './mlService.js';

const guard = (v) => (/^[=+\-@\t\r]/.test(v) ? "'" + v : v); // CSV-injection guard for spreadsheet apps
const cell = (v) => '"' + guard(String(v ?? '')).replace(/"/g, '""') + '"';

export function toCsv(items) {
  const head = ['Date', 'Type', 'Category', 'Description', 'Merchant', 'Payment Method', 'Amount (INR)', 'Notes', 'Source'];
  const rows = items.map((t) => [t.date, t.type, t.category, t.description, t.merchant, t.paymentMethod, t.amount.toFixed(2), t.notes, t.source]);
  return [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
}

// Minimal RFC-4180 parser (quotes, escaped quotes, CRLF)
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let f = '';
  let q = false;
  const s = text.replace(/^\ufeff/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; }
      else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(f); f = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else f += c;
  }
  row.push(f);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows;
}

const HEADERS = {
  date: ['date'], type: ['type'], category: ['category'], description: ['description', 'details'],
  merchant: ['merchant', 'payee'], paymentMethod: ['paymentmethod', 'payment', 'paymentmode'],
  amount: ['amount(inr)', 'amount', 'amountinr', 'amount(₹)'], notes: ['notes', 'note'],
};

function normDate(v) {
  v = String(v || '').trim();
  const m = v.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  return m ? `${m[3]}-${pad(m[2])}-${pad(m[1])}` : v;
}
function normType(v) {
  const t = String(v || 'expense').trim().toLowerCase();
  return { debit: 'expense', dr: 'expense', credit: 'income', cr: 'income' }[t] || t;
}

export function previewCsv(text) {
  if (typeof text !== 'string' || !text.trim()) throw new ApiError(400, 'The CSV is empty.');
  const table = parseCsv(text);
  const header = table[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, ''));
  const idx = {};
  for (const [key, names] of Object.entries(HEADERS)) idx[key] = header.findIndex((h) => names.includes(h));
  const missing = ['date', 'amount', 'description'].filter((k) => idx[k] < 0);
  if (missing.length) throw new ApiError(400, `CSV header is missing required column(s): ${missing.join(', ')}. Expected: Date, Type, Category, Description, Merchant, Payment Method, Amount (INR), Notes.`);
  if (table.length - 1 > 2000) throw new ApiError(400, 'Too many rows (max 2000 per import).');

  const seen = {};
  const rows = table.slice(1).map((r, i) => {
    const get = (k) => (idx[k] >= 0 ? (r[idx[k]] ?? '').trim() : '');
    const type = normType(get('type'));
    let category = get('category');
    let categorySource = category ? 'file' : null;
    if (!category) { // no category in the file: let the ML model suggest one (income rows fall back to Other)
      const ml = type === 'income' ? null : predictCategory({ merchant: get('merchant'), description: get('description') });
      category = ml ? ml.category : 'Other';
      categorySource = ml ? `ml (${Math.round(ml.confidence * 100)}%)` : 'default';
    }
    const raw = {
      date: normDate(get('date')), type, category,
      description: get('description') || get('merchant'), merchant: get('merchant'),
      paymentMethod: get('paymentMethod') || 'Other',
      amount: get('amount').replace(/[₹,\s]|rs\.?/gi, ''), notes: get('notes'),
    };
    const { ok, data, errors } = checkTransaction(raw);
    let importHash = null;
    let duplicate = false;
    if (ok) {
      const key = [data.date, data.type, data.amountPaise, data.merchant.toLowerCase(), data.description.toLowerCase()].join('|');
      seen[key] = (seen[key] || 0) + 1; // identical rows in one file get #1, #2... so legit repeats are kept
      importHash = 'csv:' + crypto.createHash('sha256').update(key + '#' + seen[key]).digest('hex');
      duplicate = hashExists(importHash);
    }
    return {
      rowNumber: i + 2, valid: ok, duplicate, errors, importHash, data,
      display: { ...raw, amount: ok ? fromPaise(data.amountPaise) : raw.amount, categorySource },
    };
  });
  const summary = {
    total: rows.length, valid: rows.filter((r) => r.valid && !r.duplicate).length,
    invalid: rows.filter((r) => !r.valid).length, duplicates: rows.filter((r) => r.duplicate).length,
  };
  return { rows, summary };
}
