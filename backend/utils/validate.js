import { ApiError } from './errors.js';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, PAYMENT_METHODS, TYPES } from './constants.js';
import { isValidDate, isValidMonth } from './dates.js';
import { toPaise } from './money.js';

export function parseId(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw new ApiError(400, 'Invalid id');
  return id;
}

// Returns { ok, data, errors } without throwing (also used by CSV preview and restore)
export function checkTransaction(b = {}) {
  const e = {};
  const d = {};
  if (!TYPES.includes(b.type)) e.type = 'Type must be income, expense or refund';
  else d.type = b.type;

  const amt = typeof b.amount === 'string' ? Number(b.amount.trim()) : b.amount;
  if (typeof amt !== 'number' || !Number.isFinite(amt) || amt <= 0 || amt > 1e9) e.amount = 'Amount must be a number greater than 0';
  else {
    d.amountPaise = toPaise(amt);
    if (d.amountPaise < 1) e.amount = 'Amount must be at least ₹0.01';
  }

  const desc = String(b.description ?? '').trim();
  if (!desc) e.description = 'Description is required';
  else if (desc.length > 120) e.description = 'Description must be at most 120 characters';
  else d.description = desc;

  d.merchant = String(b.merchant ?? '').trim();
  if (d.merchant.length > 80) e.merchant = 'Merchant must be at most 80 characters';
  d.notes = String(b.notes ?? '').trim();
  if (d.notes.length > 300) e.notes = 'Notes must be at most 300 characters';

  const allowed = d.type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  if (!allowed.includes(b.category)) e.category = `Category must be one of: ${allowed.join(', ')}`;
  else d.category = b.category;

  d.paymentMethod = b.paymentMethod || 'Other';
  if (!PAYMENT_METHODS.includes(d.paymentMethod)) e.paymentMethod = 'Invalid payment method';

  if (!isValidDate(b.date)) e.date = 'Date must be a valid YYYY-MM-DD date (2000–2100)';
  else d.date = b.date;

  return { ok: Object.keys(e).length === 0, data: d, errors: e };
}

export function validateTransaction(body) {
  const r = checkTransaction(body || {});
  if (!r.ok) throw new ApiError(400, 'Validation failed', r.errors);
  return r.data;
}

export function checkBudget(b = {}) {
  const e = {};
  const d = {};
  if (!EXPENSE_CATEGORIES.includes(b.category)) e.category = `Category must be one of: ${EXPENSE_CATEGORIES.join(', ')}`;
  else d.category = b.category;
  if (!isValidMonth(b.month)) e.month = 'Month must be in YYYY-MM format';
  else d.month = b.month;
  const lim = typeof b.limit === 'string' ? Number(b.limit.trim()) : b.limit;
  if (typeof lim !== 'number' || !Number.isFinite(lim) || lim <= 0 || lim > 1e9) e.limit = 'Limit must be a number greater than 0';
  else d.limitPaise = toPaise(lim);
  return { ok: Object.keys(e).length === 0, data: d, errors: e };
}

export function validateBudget(body) {
  const r = checkBudget(body || {});
  if (!r.ok) throw new ApiError(400, 'Validation failed', r.errors);
  return r.data;
}
