import { db } from '../database.js';
import { fromPaise } from '../utils/money.js';
import { ApiError } from '../utils/errors.js';
import { monthRange } from '../utils/dates.js';
import { categorySpend } from './transactionService.js';

const round1 = (n) => Math.round(n * 10) / 10;

function decorate(b, spentPaise) {
  const pct = (spentPaise / b.limit_paise) * 100;
  return {
    id: b.id, category: b.category, month: b.month, source: b.source,
    limit: fromPaise(b.limit_paise), spent: fromPaise(spentPaise), remaining: fromPaise(b.limit_paise - spentPaise),
    percentUsed: round1(pct), status: pct > 100 ? 'over' : pct >= 80 ? 'warning' : 'ok',
  };
}

export function list(month) {
  const spend = categorySpend(...monthRange(month));
  return db.prepare('SELECT * FROM budgets WHERE month = ? ORDER BY category').all(month).map((b) => decorate(b, spend[b.category] || 0));
}

export function history() {
  const cache = {};
  return db.prepare('SELECT * FROM budgets ORDER BY month DESC, category').all().map((b) => {
    cache[b.month] ??= categorySpend(...monthRange(b.month));
    return decorate(b, cache[b.month][b.category] || 0);
  });
}

function getRow(id) {
  const b = db.prepare('SELECT * FROM budgets WHERE id = ?').get(id);
  if (!b) return null;
  return decorate(b, categorySpend(...monthRange(b.month))[b.category] || 0);
}

export function create(d, source = 'manual') {
  const exists = db.prepare('SELECT 1 FROM budgets WHERE category = ? AND month = ?').get(d.category, d.month);
  if (exists) throw new ApiError(409, `A ${d.category} budget already exists for ${d.month}. Edit it instead.`);
  const info = db.prepare('INSERT INTO budgets (category, month, limit_paise, source) VALUES (?, ?, ?, ?)').run(d.category, d.month, d.limitPaise, source);
  return getRow(info.lastInsertRowid);
}

export function update(id, d) {
  const clash = db.prepare('SELECT id FROM budgets WHERE category = ? AND month = ? AND id != ?').get(d.category, d.month, id);
  if (clash) throw new ApiError(409, `A ${d.category} budget already exists for ${d.month}.`);
  const info = db
    .prepare("UPDATE budgets SET category=?, month=?, limit_paise=?, source='manual', updated_at=datetime('now') WHERE id=?")
    .run(d.category, d.month, d.limitPaise, id);
  return info.changes ? getRow(id) : null;
}

export const remove = (id) => db.prepare('DELETE FROM budgets WHERE id = ?').run(id).changes > 0;
