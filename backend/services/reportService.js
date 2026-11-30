import { db } from '../database.js';
import { fromPaise } from '../utils/money.js';
import { ApiError } from '../utils/errors.js';
import { addDays, addMonths, currentMonth, isValidDate, isValidMonth, lastMonths, monthRange } from '../utils/dates.js';
import { SIGNED_EXPENSE } from './transactionService.js';

// Income / net expense / savings for each month in `months` (array of 'YYYY-MM')
export function monthlySeries(months) {
  const start = `${months[0]}-01`;
  const end = `${addMonths(months[months.length - 1], 1)}-01`;
  const rows = db
    .prepare(`SELECT substr(date,1,7) AS m, COALESCE(SUM(CASE WHEN type='income' THEN amount_paise END),0) AS i,
                     COALESCE(SUM(${SIGNED_EXPENSE}),0) AS e, COUNT(*) AS n
              FROM transactions WHERE date >= ? AND date < ? GROUP BY m`)
    .all(start, end);
  const map = Object.fromEntries(rows.map((r) => [r.m, r]));
  return months.map((m) => {
    const r = map[m] || { i: 0, e: 0, n: 0 };
    return { month: m, income: fromPaise(r.i), expense: fromPaise(r.e), savings: fromPaise(r.i - r.e), count: r.n };
  });
}

export function monthly(count = 12, endMonth = currentMonth()) {
  if (!isValidMonth(endMonth)) throw new ApiError(400, 'month must be YYYY-MM');
  const n = Math.min(24, Math.max(1, parseInt(count, 10) || 12));
  return { months: monthlySeries(lastMonths(endMonth, n)) };
}

export function categories(from, to) {
  const month = currentMonth();
  from = from || `${month}-01`;
  to = to || addDays(monthRange(month)[1], -1);
  if (!isValidDate(from) || !isValidDate(to)) throw new ApiError(400, 'from and to must be valid YYYY-MM-DD dates');
  if (from > to) throw new ApiError(400, '"from" must not be after "to"');
  const rows = db
    .prepare(`SELECT category, SUM(${SIGNED_EXPENSE}) AS s, COUNT(*) AS n FROM transactions
              WHERE date >= ? AND date <= ? AND type != 'income' GROUP BY category HAVING s > 0 ORDER BY s DESC`)
    .all(from, to);
  const total = rows.reduce((a, r) => a + r.s, 0);
  return {
    from, to, total: fromPaise(total),
    categories: rows.map((r) => ({ category: r.category, amount: fromPaise(r.s), count: r.n, percent: Math.round((r.s / total) * 1000) / 10 })),
  };
}
