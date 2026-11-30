import { db } from '../database.js';
import { fromPaise } from '../utils/money.js';
import { ApiError } from '../utils/errors.js';
import { addMonths, currentMonth, daysInMonth, isValidMonth, monthRange, todayStr } from '../utils/dates.js';
import { categorySpend, totals } from './transactionService.js';
import * as budgets from './budgetService.js';

const inr = (paise) => '₹' + fromPaise(paise).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const DISCRETIONARY = ['Food', 'Shopping', 'Entertainment', 'Travel'];

export const RULES = [
  'R1 Highest spending category: the category with the largest net spend in the month.',
  'R2 Category increase: a category up ≥25% and ≥₹500 versus the previous month (needs previous-month data).',
  'R3 Overall spending change versus the previous month (needs previous-month data).',
  'R4 Savings rate: (income − net expenses) ÷ income; 20% or more is rated healthy (needs income).',
  'R5 Averages: daily average for the month and monthly average across all months with expenses.',
  'R6 Budget risk: any budget at 80% or more of its limit, or over 100%.',
  'R7 Recommendations: 10% reduction of the largest discretionary category, and the cut needed to reach a 20% savings rate.',
];

export function getInsights(month) {
  const expenseCount = db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE type = 'expense'").get().n;
  const base = {
    method: 'rule-based',
    disclaimer: 'These insights come from fixed rules applied to your saved transactions. No generative AI model is used and nothing is predicted.',
    rules: RULES,
  };
  if (expenseCount < 5) {
    return { ...base, month: month || currentMonth(), sufficientData: false, insights: [], message: 'Add at least 5 expense transactions to unlock insights.' };
  }
  // Default: current month, or the latest month that has expenses
  if (!month) {
    const latest = db.prepare("SELECT MAX(substr(date,1,7)) AS m FROM transactions WHERE type = 'expense'").get().m;
    month = totals(...monthRange(currentMonth())).expense > 0 ? currentMonth() : latest;
  }
  if (!isValidMonth(month)) throw new ApiError(400, 'month must be YYYY-MM');

  const [s, e] = monthRange(month);
  const cur = totals(s, e);
  const prev = totals(...monthRange(addMonths(month, -1)));
  const catCur = categorySpend(s, e);
  const catPrev = categorySpend(...monthRange(addMonths(month, -1)));
  const out = [];
  const add = (id, severity, title, detail, rule) => out.push({ id, severity, title, detail, rule });

  const top = Object.entries(catCur).sort((a, b) => b[1] - a[1])[0];
  if (top) add('top-category', 'info', `Highest spending: ${top[0]}`, `You spent ${inr(top[1])} on ${top[0]} in ${month}, ${Math.round((top[1] / cur.expense) * 100)}% of your spending.`, 'R1');

  if (prev.expense > 0) {
    let any = false;
    for (const [cat, amt] of Object.entries(catCur)) {
      const p = catPrev[cat] || 0;
      if (p > 0 && amt > p * 1.25 && amt - p >= 50000) {
        any = true;
        add(`increase-${cat}`, 'warning', `${cat} spending is up ${Math.round((amt / p - 1) * 100)}%`, `${inr(amt)} in ${month} compared with ${inr(p)} the month before.`, 'R2');
      }
    }
    if (!any) add('no-increase', 'good', 'No unusual category increases', 'No category rose by 25% (and ₹500) or more versus the previous month.', 'R2');
    const ch = ((cur.expense - prev.expense) / prev.expense) * 100;
    add('overall-change', ch > 10 ? 'warning' : 'info', `Spending ${ch >= 0 ? 'rose' : 'fell'} ${Math.abs(Math.round(ch))}% versus last month`, `${inr(cur.expense)} in ${month} compared with ${inr(prev.expense)}.`, 'R3');
  } else {
    add('no-comparison', 'info', 'No previous month to compare', 'Comparison insights appear once the previous month also has transactions.', 'R2/R3');
  }

  const savings = cur.income - cur.expense;
  if (cur.income > 0) {
    const rate = (savings / cur.income) * 100;
    add('savings-rate', rate >= 20 ? 'good' : rate >= 0 ? 'warning' : 'critical', `Savings rate: ${rate.toFixed(1)}%`,
      `You saved ${inr(savings)} of ${inr(cur.income)} income in ${month}.${rate < 20 ? ' A common target is 20% or more.' : ''}`, 'R4');
    if (rate < 20) add('reach-20', 'warning', 'Reaching a 20% savings rate', `Cutting about ${inr(0.2 * cur.income - savings)} of monthly spending (or earning more) would reach 20%.`, 'R7');
  } else {
    add('no-income', 'warning', 'No income recorded this month', 'Add income transactions so your savings rate can be calculated.', 'R4');
  }

  const elapsed = month === currentMonth() ? Number(todayStr().slice(8)) : daysInMonth(month);
  const monthsWithSpend = db.prepare("SELECT COUNT(DISTINCT substr(date,1,7)) AS n, COALESCE(SUM(CASE type WHEN 'expense' THEN amount_paise WHEN 'refund' THEN -amount_paise ELSE 0 END),0) AS t FROM transactions WHERE type != 'income'").get();
  add('averages', 'info', 'Spending averages', `About ${inr(cur.expense / elapsed)} per day in ${month}, and ${inr(monthsWithSpend.t / Math.max(1, monthsWithSpend.n))} per month across ${monthsWithSpend.n} month(s) of data.`, 'R5');

  for (const b of budgets.list(month).filter((x) => x.status !== 'ok')) {
    add(`budget-${b.category}`, b.status === 'over' ? 'critical' : 'warning', `${b.category} budget ${b.status === 'over' ? 'exceeded' : 'at ' + Math.round(b.percentUsed) + '%'}`,
      `₹${b.spent.toLocaleString('en-IN')} spent against a ₹${b.limit.toLocaleString('en-IN')} limit.`, 'R6');
  }

  const disc = DISCRETIONARY.map((c) => [c, catCur[c] || 0]).sort((a, b) => b[1] - a[1])[0];
  if (disc && disc[1] > 0) add('trim-discretionary', 'good', `Idea: trim ${disc[0]} by 10%`, `That would free up about ${inr(disc[1] * 0.1)} per month. A ${disc[0]} budget can help you track it.`, 'R7');

  return { ...base, month, sufficientData: true, insights: out };
}
