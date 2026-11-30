import { db } from '../database.js';
import { ApiError } from '../utils/errors.js';
import { checkBudget, checkTransaction } from '../utils/validate.js';
import { fromPaise } from '../utils/money.js';
import { SOURCES } from '../utils/constants.js';
import { create, listAll } from './transactionService.js';

export function exportAll() {
  const hashes = Object.fromEntries(db.prepare('SELECT id, import_hash FROM transactions WHERE import_hash IS NOT NULL').all().map((r) => [r.id, r.import_hash]));
  const budgets = db.prepare('SELECT * FROM budgets ORDER BY month, category').all();
  return {
    app: 'smartspend-ai', version: 1, exportedAt: new Date().toISOString(),
    transactions: listAll().map((t) => ({ ...t, importHash: hashes[t.id] || null })),
    budgets: budgets.map((b) => ({ category: b.category, month: b.month, limit: fromPaise(b.limit_paise), source: b.source })),
  };
}

// Validates everything first; only then replaces all data inside one DB transaction.
export function restore(payload) {
  if (!payload || payload.app !== 'smartspend-ai' || !Array.isArray(payload.transactions) || !Array.isArray(payload.budgets))
    throw new ApiError(400, 'This file is not a valid SmartSpend AI backup.');
  const problems = [];
  const txs = [];
  const hashes = new Set();
  payload.transactions.forEach((t, i) => {
    const r = checkTransaction(t);
    if (!r.ok) return problems.push(`Transaction #${i + 1}: ${Object.values(r.errors).join('; ')}`);
    let hash = typeof t.importHash === 'string' ? t.importHash : null;
    if (hash && hashes.has(hash)) hash = null;
    if (hash) hashes.add(hash);
    txs.push({ data: r.data, source: SOURCES.includes(t.source) ? t.source : 'manual', hash });
  });
  const buds = [];
  const keys = new Set();
  payload.budgets.forEach((b, i) => {
    const r = checkBudget(b);
    if (!r.ok) return problems.push(`Budget #${i + 1}: ${Object.values(r.errors).join('; ')}`);
    const k = r.data.category + r.data.month;
    if (keys.has(k)) return problems.push(`Budget #${i + 1}: duplicate category and month`);
    keys.add(k);
    buds.push({ data: r.data, source: b.source === 'demo' ? 'demo' : 'manual' });
  });
  if (problems.length) throw new ApiError(400, 'Backup validation failed. Nothing was changed.', problems.slice(0, 10));

  db.transaction(() => {
    db.exec("DELETE FROM transactions; DELETE FROM budgets; DELETE FROM sms_inbox WHERE status = 'imported';");
    for (const t of txs) create(t.data, { source: t.source, importHash: t.hash });
    const ins = db.prepare('INSERT INTO budgets (category, month, limit_paise, source) VALUES (?, ?, ?, ?)');
    for (const b of buds) ins.run(b.data.category, b.data.month, b.data.limitPaise, b.source);
  })();
  return { transactions: txs.length, budgets: buds.length };
}
