import { useEffect, useState } from 'react';
import { api } from '../api.js';
import useLoad from '../utils/useLoad.js';
import Spinner from '../components/Spinner.jsx';
import { useToast } from '../components/Toast.jsx';
import { today } from '../utils/format.js';
import { MlChip, sendFeedback, useMlPrediction } from '../components/MlSuggestion.jsx';

const BLANK = { type: 'expense', amount: '', description: '', merchant: '', category: 'Food', paymentMethod: 'UPI', date: today(), notes: '' };

export default function TransactionEditor({ id, go }) {
  const toast = useToast();
  const meta = useLoad(() => api.meta(), []);
  const [form, setForm] = useState(BLANK);
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(!!id);
  const [saving, setSaving] = useState(false);
  const prediction = useMlPrediction(form.description, form.merchant, form.type !== 'income');

  useEffect(() => {
    if (!id) return;
    api.transactions.get(id).then((t) => setForm({ ...t, amount: String(t.amount) })).catch((e) => { toast(e.message, 'error'); go('transactions'); }).finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (meta.loading || loading) return <Spinner />;
  if (meta.error) return <div className="card error-card"><p>{meta.error}</p><button className="btn" onClick={meta.reload}>Try again</button></div>;

  const cats = form.type === 'income' ? meta.data.incomeCategories : meta.data.expenseCategories;
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v, ...(k === 'type' && !(v === 'income' ? meta.data.incomeCategories : meta.data.expenseCategories).includes(f.category) ? { category: v === 'income' ? 'Salary' : 'Food' } : {}) }));

  const submit = async (e) => {
    e.preventDefault();
    const err = {};
    const amt = Number(form.amount);
    if (!form.amount || !Number.isFinite(amt) || amt <= 0) err.amount = 'Enter an amount greater than 0.';
    if (!form.description.trim()) err.description = 'Description is required.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date) || isNaN(new Date(form.date))) err.date = 'Enter a valid date.';
    setErrors(err);
    if (Object.keys(err).length) return;
    setSaving(true);
    try {
      const body = { type: form.type, amount: amt, description: form.description, merchant: form.merchant, category: form.category, paymentMethod: form.paymentMethod, date: form.date, notes: form.notes };
      if (id) await api.transactions.update(id, body); else await api.transactions.create(body);
      const corrected = form.type !== 'income' ? await sendFeedback({ description: form.description, merchant: form.merchant, prediction, finalCategory: form.category }) : false;
      toast(id ? 'Transaction updated.' : 'Transaction added.');
      if (corrected) toast('Thanks! Your category correction was saved to improve the ML model.');
      go('transactions');
    } catch (ex) {
      setErrors(ex.details || {});
      toast(ex.message, 'error');
    } finally { setSaving(false); }
  };

  const field = (k) => errors[k] && <span className="field-error" role="alert">{errors[k]}</span>;
  return (
    <form className="card form" onSubmit={submit} noValidate>
      <div className="card-head"><h2>{id ? 'Edit transaction' : 'New transaction'}</h2><div className="seg" role="group" aria-label="Type">{[['expense','Expense'],['income','Income'],['refund','Refund']].map(([v, l]) => <button type="button" key={v} className={form.type === v ? 'active' : ''} onClick={() => set('type', v)}>{l}</button>)}</div></div>
      <div className="form-grid">
        <label>Type
          <select value={form.type} onChange={(e) => set('type', e.target.value)}>
            <option value="expense">Expense</option><option value="income">Income</option><option value="refund">Refund (money back for a purchase)</option>
          </select>{field('type')}</label>
        <label>Amount (₹) *<input type="number" step="0.01" min="0.01" inputMode="decimal" value={form.amount} onChange={(e) => set('amount', e.target.value)} />{field('amount')}</label>
        <label className="full">Description *<input maxLength={120} value={form.description} onChange={(e) => set('description', e.target.value)} />{field('description')}</label>
        <label>Merchant<input maxLength={80} value={form.merchant} onChange={(e) => set('merchant', e.target.value)} />{field('merchant')}</label>
        <label>Category<select value={form.category} onChange={(e) => set('category', e.target.value)}>{cats.map((c) => <option key={c}>{c}</option>)}</select>{field('category')}
          <MlChip prediction={form.type !== 'income' ? prediction : null} current={form.category} onUse={(c) => set('category', c)} /></label>
        <label>Payment method<select value={form.paymentMethod} onChange={(e) => set('paymentMethod', e.target.value)}>{meta.data.paymentMethods.map((c) => <option key={c}>{c}</option>)}</select>{field('paymentMethod')}</label>
        <label>Date *<input type="date" value={form.date} onChange={(e) => set('date', e.target.value)} />{field('date')}</label>
        <label className="full">Notes<textarea rows={3} maxLength={300} value={form.notes} onChange={(e) => set('notes', e.target.value)} />{field('notes')}</label>
      </div>
      <div className="row-actions">
        <button className="btn" type="submit" disabled={saving}>{saving ? 'Saving…' : id ? 'Save changes' : 'Add transaction'}</button>
        <button className="btn ghost" type="button" onClick={() => go('transactions')}>Cancel</button>
      </div>
    </form>
  );
}
