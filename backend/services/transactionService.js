import { db } from '../database.js';
import { fromPaise } from '../utils/money.js';
import { ApiError } from '../utils/errors.js';
import { isValidDate } from '../utils/dates.js';
import { TYPES } from '../utils/constants.js';

// Net spending: refunds reduce expenses; income is never mixed into spending.
export const SIGNED_EXPENSE = `CASE type WHEN 'expense' THEN amount_paise WHEN 'refund' THEN -amount_paise ELSE 0 END`;

export const toApi = (r) => ({
  id: r.id, type: r.type, amount: fromPaise(r.amount_paise), description: r.description,
  merchant: r.merchant, category: r.category, paymentMethod: r.payment_method, date: r.date,
  notes: r.notes, source: r.source, createdAt: r.created_at,
});

const SORTS = {
  date_desc: 'date DESC, id DESC', date_asc: 'date ASC, id ASC',
  amount_desc: 'amount_paise DESC, id DESC', amount_asc: 'amount_paise ASC, id ASC',
};

function buildWhere(f = {}) {
  const w = [];
  const p = [];
  if (f.q && String(f.q).trim()) {
    const q = `%${String(f.q).trim()}%`;
    w.push('(merchant LIKE ? OR description LIKE ?)');
    p.push(q, q);
  }
  if (TYPES.includes(f.type)) { w.push('type = ?'); p.push(f.type); }
  if (f.category) { w.push('category = ?'); p.push(f.category); }
  if (f.paymentMethod) { w.push('payment_method = ?'); p.push(f.paymentMethod); }
  if (f.source) { w.push('source = ?'); p.push(f.source); }
  for (const [key, op] of [['from', '>='], ['to', '<=']]) {
    if (f[key]) {
      if (!isValidDate(f[key])) throw new ApiError(400, `"${key}" must be a valid YYYY-MM-DD date`);
      w.push(`date ${op} ?`);
      p.push(f[key]);
    }
  }
  return { where: w.length ? 'WHERE ' + w.join(' AND ') : '', params: p };
}

export function list(f = {}) {
  const { where, params } = buildWhere(f);
  const page = Math.max(1, parseInt(f.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(f.pageSize, 10) || 10));
  const total = db.prepare(`SELECT COUNT(*) AS n FROM transactions ${where}`).get(...params).n;
  const rows = db
    .prepare(`SELECT * FROM transactions ${where} ORDER BY ${SORTS[f.sort] || SORTS.date_desc} LIMIT ? OFFSET ?`)
    .all(...params, pageSize, (page - 1) * pageSize);
  return { items: rows.map(toApi), total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}

export function listAll(f = {}) {
  const { where, params } = buildWhere(f);
  return db.prepare(`SELECT * FROM transactions ${where} ORDER BY date DESC, id DESC`).all(...params).map(toApi);
}

export function getById(id) {
  const r = db.prepare('SELECT * FROM transactions WHERE id = ?').get(id);
  return r ? toApi(r) : null;
}

export function create(d, { source = 'manual', importHash = null } = {}) {
  const info = db
    .prepare(`INSERT INTO transactions (type, amount_paise, description, merchant, category, payment_method, date, notes, source, import_hash)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(d.type, d.amountPaise, d.description, d.merchant, d.category, d.paymentMethod, d.date, d.notes, source, importHash);
  return getById(info.lastInsertRowid);
}

export function update(id, d) {
  const info = db
    .prepare(`UPDATE transactions SET type=?, amount_paise=?, description=?, merchant=?, category=?, payment_method=?, date=?, notes=?,
              source = CASE WHEN source = 'demo' THEN 'manual' ELSE source END, updated_at = datetime('now') WHERE id = ?`)
    .run(d.type, d.amountPaise, d.description, d.merchant, d.category, d.paymentMethod, d.date, d.notes, id);
  return info.changes ? getById(id) : null;
}

export const remove = (id) => db.prepare('DELETE FROM transactions WHERE id = ?').run(id).changes > 0;

export const hashExists = (hash) => !!db.prepare('SELECT 1 FROM transactions WHERE import_hash = ?').get(hash);

// Inserts many rows atomically; rows whose importHash already exists are skipped.
export function insertMany(items, source) {
  const run = db.transaction((arr) => {
    let inserted = 0;
    let skipped = 0;
    for (const it of arr) {
      if (it.importHash && hashExists(it.importHash)) { skipped++; continue; }
      create(it.data, { source, importHash: it.importHash });
      inserted++;
    }
    return { inserted, skipped };
  });
  return run(items);
}

// ---- Aggregates shared by dashboard, budgets, reports and insights ([start, endExclusive)) ----
export function totals(start, end) {
  const r = db
    .prepare(`SELECT COALESCE(SUM(CASE WHEN type='income' THEN amount_paise END),0) AS income,
                     COALESCE(SUM(${SIGNED_EXPENSE}),0) AS expense, COUNT(*) AS count
              FROM transactions WHERE date >= ? AND date < ?`)
    .get(start, end);
  return { income: r.income, expense: r.expense, count: r.count };
}

export function categorySpend(start, end) {
  const rows = db
    .prepare(`SELECT category, SUM(${SIGNED_EXPENSE}) AS s FROM transactions WHERE date >= ? AND date < ? GROUP BY category`)
    .all(start, end);
  const out = {};
  for (const r of rows) if (r.s > 0) out[r.category] = r.s;
  return out;
}
