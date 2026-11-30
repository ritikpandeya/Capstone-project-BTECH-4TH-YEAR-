import { db, getMeta, setMeta } from '../database.js';
import { addMonths, currentMonth, pad, todayStr } from '../utils/dates.js';
import { toPaise } from '../utils/money.js';
import { create } from './transactionService.js';

// [monthOffset, day, type, description, merchant, category, amount, paymentMethod]
const DEMO = [
  [0, 1, 'income', 'Monthly salary', 'Acme Corp', 'Salary', 85000, 'Net Banking'],
  [0, 2, 'expense', 'House rent', 'Landlord', 'Bills', 18000, 'Net Banking'],
  [0, 3, 'expense', 'Groceries', 'BigBasket', 'Food', 2650, 'UPI'],
  [0, 5, 'expense', 'Cab to office', 'Uber', 'Transport', 420, 'UPI'],
  [0, 8, 'expense', 'Dinner', 'Zomato', 'Food', 780, 'UPI'],
  [0, 10, 'expense', 'Headphones', 'Amazon', 'Shopping', 3499, 'Credit Card'],
  [0, 11, 'refund', 'Headphones case returned', 'Amazon', 'Shopping', 499, 'Credit Card'],
  [0, 12, 'expense', 'Streaming subscription', 'Netflix', 'Entertainment', 649, 'Credit Card'],
  [0, 15, 'expense', 'Electricity bill', 'BSES', 'Bills', 2150, 'Net Banking'],
  [0, 18, 'expense', 'Medicines', 'Apollo Pharmacy', 'Healthcare', 940, 'Cash'],
  [0, 20, 'income', 'Logo design project', 'Freelance client', 'Freelance', 12000, 'UPI'],
  [0, 22, 'expense', 'Lunch', 'Swiggy', 'Food', 560, 'UPI'],
  [0, 24, 'expense', 'Train tickets', 'IRCTC', 'Travel', 1850, 'Debit Card'],
  [-1, 1, 'income', 'Monthly salary', 'Acme Corp', 'Salary', 85000, 'Net Banking'],
  [-1, 2, 'expense', 'House rent', 'Landlord', 'Bills', 18000, 'Net Banking'],
  [-1, 6, 'expense', 'Groceries', 'BigBasket', 'Food', 3100, 'UPI'],
  [-1, 9, 'expense', 'Eating out', 'Zomato', 'Food', 1450, 'UPI'],
  [-1, 11, 'expense', 'Clothes', 'Myntra', 'Shopping', 1200, 'Credit Card'],
  [-1, 14, 'expense', 'Electricity bill', 'BSES', 'Bills', 1980, 'Net Banking'],
  [-1, 16, 'expense', 'Streaming subscription', 'Netflix', 'Entertainment', 649, 'Credit Card'],
  [-1, 19, 'expense', 'Online course', 'Udemy', 'Education', 799, 'Debit Card'],
  [-1, 22, 'expense', 'Cab rides', 'Ola', 'Transport', 380, 'UPI'],
  [-2, 1, 'income', 'Monthly salary', 'Acme Corp', 'Salary', 85000, 'Net Banking'],
  [-2, 2, 'expense', 'House rent', 'Landlord', 'Bills', 18000, 'Net Banking'],
  [-2, 7, 'expense', 'Groceries', 'BigBasket', 'Food', 2900, 'UPI'],
  [-2, 12, 'expense', 'Eating out', 'Swiggy', 'Food', 1100, 'UPI'],
  [-2, 15, 'expense', 'Shoes', 'Flipkart', 'Shopping', 2200, 'Credit Card'],
  [-2, 17, 'expense', 'Electricity bill', 'BSES', 'Bills', 2050, 'Net Banking'],
  [-2, 20, 'expense', 'Streaming subscription', 'Netflix', 'Entertainment', 649, 'Credit Card'],
  [-2, 23, 'expense', 'Metro and cabs', 'Uber', 'Transport', 520, 'UPI'],
];
const DEMO_BUDGETS = [['Food', 6000], ['Shopping', 4000], ['Entertainment', 1000], ['Transport', 1500]];

export function seedDemo() {
  const month = currentMonth();
  const dayNow = Number(todayStr().slice(8));
  return db.transaction(() => {
    DEMO.forEach(([off, day, type, description, merchant, category, amount, paymentMethod]) => {
      const m = addMonths(month, off);
      const d = off === 0 ? Math.min(day, dayNow) : day; // never put demo rows in the future
      create({ type, amountPaise: toPaise(amount), description, merchant, category, paymentMethod, date: `${m}-${pad(d)}`, notes: 'Sample data' }, { source: 'demo' });
    });
    const ins = db.prepare("INSERT OR IGNORE INTO budgets (category, month, limit_paise, source) VALUES (?, ?, ?, 'demo')");
    DEMO_BUDGETS.forEach(([c, l]) => ins.run(c, month, toPaise(l)));
    return { transactions: DEMO.length, budgets: DEMO_BUDGETS.length };
  })();
}

export function clearDemo() {
  return db.transaction(() => {
    const t = db.prepare("DELETE FROM transactions WHERE source = 'demo'").run().changes;
    const b = db.prepare("DELETE FROM budgets WHERE source = 'demo'").run().changes;
    return { transactions: t, budgets: b };
  })();
}

export function resetDemo() {
  return db.transaction(() => { clearDemo(); return seedDemo(); })();
}

export function clearAll() {
  db.exec('DELETE FROM transactions; DELETE FROM budgets; DELETE FROM sms_inbox;');
}

// Seeds only if this database has never been used. Never wipes existing data.
export function seedIfFirstRun() {
  if (getMeta('seeded')) return false;
  const n = db.prepare('SELECT COUNT(*) AS n FROM transactions').get().n;
  setMeta('seeded', '1');
  if (n === 0) { seedDemo(); return true; }
  return false;
}
