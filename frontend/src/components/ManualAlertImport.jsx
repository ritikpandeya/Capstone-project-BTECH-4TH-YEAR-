import { useState } from 'react';
import { api } from '../api.js';
import { useToast } from '../components/Toast.jsx';
import useLoad from '../utils/useLoad.js';
import { MlChip, sendFeedback } from './MlSuggestion.jsx';

const SAMPLES = [
  ['UPI debit', 'Rs. 450.00 debited from your account for UPI payment to Zomato on 26-10-2026.'],
  ['Card spend', 'INR 1200 spent on your card at AMAZON on 26 Oct 2026.'],
  ['Salary', 'Salary credited: Rs 35000.'],
  ['Refund', 'Refund of Rs 499 from Amazon has been credited to your card on 27-10-2026.'],
];

export default function ManualAlertImport({ go }) {
  const toast = useToast();
  const meta = useLoad(() => api.meta(), []);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [prev, setPrev] = useState(null);
  const [busy, setBusy] = useState(false);

  const parse = async () => {
    setError(''); setPrev(null); setBusy(true);
    try {
      const r = await api.importer.alertPreview(text);
      if (r.duplicate) setError('This exact message was already imported, so it will not be added again.');
      else setPrev({ ...r.data, amount: String(r.data.amount), dateDetected: r.dateDetected, ml: r.ml, ruleCategory: r.ruleCategory, reference: r.reference });
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const set = (k, v) => setPrev((p) => ({ ...p, [k]: v, ...(k === 'type' && !(v === 'income' ? meta.data.incomeCategories : meta.data.expenseCategories).includes(p.category) ? { category: 'Other' } : {}) }));

  const confirm = async () => {
    setBusy(true); setError('');
    try {
      const { ml, ruleCategory, dateDetected, reference, ...tx } = prev; // eslint-disable-line no-unused-vars
      await api.importer.alertConfirm(text, { ...tx, amount: Number(prev.amount) }, reference);
      if (tx.type !== 'income') sendFeedback({ description: tx.description, merchant: tx.merchant, prediction: ml, finalCategory: tx.category });
      toast('Imported and added to your dashboard.');
      setText(''); setPrev(null); go('transactions');
    } catch (e) { setError(e.message + (e.details ? ' ' + Object.values(e.details).join(' ') : '')); } finally { setBusy(false); }
  };
  const cats = prev && meta.data ? (prev.type === 'income' ? meta.data.incomeCategories : meta.data.expenseCategories) : [];

  return (
    <>
      <section className="card">
        <div className="card-head"><h2>Paste a bank alert</h2><span className="tag blue">Manual · works everywhere</span></div>
        <p className="muted">Paste a bank SMS, UPI alert, card alert or email you received. The backend reads the text with simple rules. This tab is <b>manual</b>: you copy the text yourself. For automatic reading use the Gmail or SMS Inbox screens. Nothing is saved until you confirm.</p>
        <label>Alert text<textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="Rs. 450.00 debited from your account for UPI payment to Zomato on 26-10-2026." /></label>
        <div className="row-actions">
          <button className="btn" disabled={!text.trim() || busy} onClick={parse}>{busy ? 'Working…' : 'Parse alert'}</button>
          {SAMPLES.map(([l, s]) => <button key={l} className="btn ghost sm" onClick={() => { setText(s); setError(''); setPrev(null); }}>Sample: {l}</button>)}
        </div>
        {error && <p className="alert red" role="alert">{error}</p>}
      </section>

      {prev && meta.data && (
        <section className="card">
          <div className="card-head"><h2>Review before saving</h2></div>
          {!prev.dateDetected && <p className="alert amber">No date found in the message, so today’s date was filled in. Please check it.</p>}
          <div className="form-grid">
            <label>Type<select value={prev.type} onChange={(e) => set('type', e.target.value)}><option value="expense">Expense</option><option value="income">Income</option><option value="refund">Refund</option></select></label>
            <label>Amount (₹)<input type="number" step="0.01" value={prev.amount} onChange={(e) => set('amount', e.target.value)} /></label>
            <label>Merchant<input value={prev.merchant} onChange={(e) => set('merchant', e.target.value)} /></label>
            <label>Description<input value={prev.description} onChange={(e) => set('description', e.target.value)} /></label>
            <label>Category<select value={prev.category} onChange={(e) => set('category', e.target.value)}>{cats.map((c) => <option key={c}>{c}</option>)}</select>
              <MlChip prediction={prev.ml} current={prev.category} onUse={(c) => set('category', c)} />
              {prev.ruleCategory && <small className="muted">Keyword rule suggested: {prev.ruleCategory}</small>}</label>
            <label>Payment method<select value={prev.paymentMethod} onChange={(e) => set('paymentMethod', e.target.value)}>{meta.data.paymentMethods.map((c) => <option key={c}>{c}</option>)}</select></label>
            <label>Date<input type="date" value={prev.date} onChange={(e) => set('date', e.target.value)} /></label>
          </div>
          <div className="row-actions"><button className="btn" disabled={busy} onClick={confirm}>Confirm and save</button><button className="btn ghost" onClick={() => setPrev(null)}>Cancel</button></div>
        </section>
      )}
    </>
  );
}
