import { db } from '../database.js';
import { fromPaise } from '../utils/money.js';
import { ApiError } from '../utils/errors.js';
import { addDays, addMonths, currentMonth, daysInMonth, isValidDate, isValidMonth, lastMonths, monthRange } from '../utils/dates.js';
import { SIGNED_EXPENSE, categorySpend, list, totals } from './transactionService.js';
import { monthlySeries } from './reportService.js';
import * as budgets from './budgetService.js';

const round1 = (n) => Math.round(n * 10) / 10;

// Transparent scoring (documented in README): max 100 points
export function healthScore({ income, expense, prevExpense, budgetList, txCount }) {
  const rate = income > 0 ? (income - expense) / income : null;
  const savingsPts = rate === null ? 0 : Math.max(0, Math.min(1, rate / 0.2)) * 40;
  const budgetPts = budgetList.length ? (30 * budgetList.filter((b) => b.percentUsed <= 100).length) / budgetList.length : 15;
  const trendPts = prevExpense > 0 ? (expense <= prevExpense ? 15 : Math.max(0, 15 - (expense / prevExpense - 1) * 30)) : 10;
  const trackPts = Math.min(1, txCount / 8) * 15;
  const components = [
    { name: 'Savings rate', points: round1(savingsPts), max: 40, rule: 'Full 40 points at a 20% savings rate; scaled down below that; 0 when there is no income this month.' },
    { name: 'Budget discipline', points: round1(budgetPts), max: 30, rule: '30 × (budgets within limit ÷ total budgets). 15 neutral points if no budgets exist.' },
    { name: 'Spending trend', points: round1(trendPts), max: 15, rule: '15 if spending is at or below last month; reduced as spending rises; 10 neutral points without last-month data.' },
    { name: 'Tracking activity', points: round1(trackPts), max: 15, rule: '15 × min(1, transactions this month ÷ 8).' },
  ];
  const score = Math.round(components.reduce((a, c) => a + c.points, 0));
  const label = score >= 75 ? 'Excellent' : score >= 55 ? 'Good' : score >= 35 ? 'Fair' : 'Needs attention';
  return { score, label, components };
}

export function summary({ month, from, to } = {}) {
  month = month || currentMonth();
  if (!isValidMonth(month)) throw new ApiError(400, 'month must be YYYY-MM');
  const [s, e] = monthRange(month);
  const [ps, pe] = monthRange(addMonths(month, -1));
  from = from || s;
  to = to || addDays(e, -1);
  if (!isValidDate(from) || !isValidDate(to)) throw new ApiError(400, 'from and to must be valid YYYY-MM-DD dates');
  if (from > to) throw new ApiError(400, '"from" must not be after "to"');

  const cur = totals(s, e);
  const prev = totals(ps, pe);
  const all = totals('0000-01-01', '9999-12-31');
  const savings = cur.income - cur.expense;
  const budgetList = budgets.list(month);

  const categories = Object.entries(categorySpend(s, e))
    .sort((a, b) => b[1] - a[1])
    .map(([category, amount]) => ({ category, amount: fromPaise(amount), percent: cur.expense > 0 ? round1((amount / cur.expense) * 100) : 0 }));

  const payRows = db
    .prepare(`SELECT payment_method AS method, SUM(${SIGNED_EXPENSE}) AS s FROM transactions WHERE date >= ? AND date < ? GROUP BY payment_method HAVING s > 0 ORDER BY s DESC`)
    .all(s, e);
  const paymentMethods = payRows.map((r) => ({ method: r.method, amount: fromPaise(r.s), percent: cur.expense > 0 ? round1((r.s / cur.expense) * 100) : 0 }));

  const rangeEnd = addDays(to, 1);
  const rng = totals(from, rangeEnd);
  const demoCount = db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE source = 'demo'").get().n;

  return {
    month, hasData: all.count > 0, demoCount,
    totals: {
      income: fromPaise(cur.income), expenses: fromPaise(cur.expense), savings: fromPaise(savings),
      savingsRate: cur.income > 0 ? round1((savings / cur.income) * 100) : null,
      balance: fromPaise(all.income - all.expense), transactionCount: cur.count,
    },
    comparison: prev.expense > 0
      ? { previousMonth: addMonths(month, -1), previousExpenses: fromPaise(prev.expense), changePercent: round1(((cur.expense - prev.expense) / prev.expense) * 100) }
      : null,
    categories,
    trend: monthlySeries(lastMonths(month, 6)),
    paymentMethods,
    recent: list({ pageSize: 6 }).items,
    budgets: budgetList,
    health: healthScore({ income: cur.income, expense: cur.expense, prevExpense: prev.expense, budgetList, txCount: cur.count }),
    range: { from, to, income: fromPaise(rng.income), expenses: fromPaise(rng.expense), net: fromPaise(rng.income - rng.expense), count: rng.count },
    daysInMonth: daysInMonth(month),
  };
}
