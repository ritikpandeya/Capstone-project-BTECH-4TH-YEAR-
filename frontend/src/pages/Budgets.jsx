import { useState } from 'react';
import { api } from '../api.js';
import useLoad from '../utils/useLoad.js';
import Async from '../components/Async.jsx';
import EmptyState from '../components/EmptyState.jsx';
import { useToast } from '../components/Toast.jsx';
import { useConfirm } from '../components/ConfirmDialog.jsx';
import Icon from '../components/Icon.jsx';
import { inr, monthLabel, thisMonth } from '../utils/format.js';

export default function Budgets() {
  const toast = useToast();
  const confirm = useConfirm();
  const [month, setMonth] = useState(thisMonth());
  const [form, setForm] = useState({ id: null, category: 'Food', limit: '' });
  const [err, setErr] = useState({});
  const meta = useLoad(() => api.meta(), []);
  const state = useLoad(() => api.budgets.list(month), [month]);
  const hist = useLoad(() => api.budgets.history(), []);
  const refresh = () => { state.reload(); hist.reload(); };

  const save = async (e) => {
    e.preventDefault();
    const limit = Number(form.limit);
    if (!form.limit || !Number.isFinite(limit) || limit <= 0) return setErr({ limit: 'Enter a limit greater than 0.' });
    setErr({});
    try {
      const body = { category: form.category, month, limit };
      if (form.id) await api.budgets.update(form.id, body); else await api.budgets.create(body);
      toast('Budget saved.');
      setForm({ id: null, category: form.category, limit: '' });
      refresh();
    } catch (ex) { setErr(ex.details || {}); toast(ex.message, 'error'); }
  };
  const remove = async (b) => {
    if (!(await confirm({ title: 'Delete budget?', message: `The ${b.category} budget for ${monthLabel(b.month)} will be removed. Your transactions are not affected.`, confirmText: 'Delete', danger: true }))) return;
    try { await api.budgets.remove(b.id); toast('Budget deleted.'); refresh(); } catch (ex) { toast(ex.message, 'error'); }
  };

  return (
    <>
      <section className="card">
        <div className="toolbar"><label>Month <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></label></div>
        <form className="form-row" onSubmit={save} noValidate>
          <label>Category<select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{meta.data?.expenseCategories.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label>Monthly limit (₹)<input type="number" min="1" step="1" value={form.limit} onChange={(e) => setForm({ ...form, limit: e.target.value })} />{err.limit && <span className="field-error" role="alert">{err.limit}</span>}</label>
          <button className="btn" type="submit">{form.id ? 'Update budget' : 'Add budget'}</button>
          {form.id && <button className="btn ghost" type="button" onClick={() => setForm({ id: null, category: 'Food', limit: '' })}>Cancel</button>}
        </form>
      </section>

      <Async state={state}>
        {(d) => d.budgets.length === 0 ? (
          <EmptyState icon="target" title={`No budgets for ${monthLabel(month)}`} text="Pick a category and limit above to start tracking." />
        ) : (
          <div className="grid two">
            {d.budgets.map((b) => (
              <div key={b.id} className="card">
                <div className="row-between"><h2 style={{ margin: 0 }}>{b.category}</h2><span className={`tag ${b.status === 'over' ? 'red' : b.status === 'warning' ? 'amber' : 'green'}`}>{b.percentUsed}% used</span></div>
                <div className={`bar ${b.status}`}><i style={{ width: Math.min(100, b.percentUsed) + '%' }} /></div>
                <div className="row-between"><span>Spent</span><b>{inr(b.spent)}</b></div>
                <div className="row-between"><span>Limit</span><b>{inr(b.limit)}</b></div>
                <div className="row-between"><span>{b.remaining < 0 ? 'Over by' : 'Remaining'}</span><b className={b.remaining < 0 ? 'neg' : 'pos'}>{inr(Math.abs(b.remaining))}</b></div>
                {b.status === 'over' && <p className="alert red">Over budget: spending has exceeded this limit.</p>}
                {b.status === 'warning' && <p className="alert amber">Warning: you have used 80% or more of this budget.</p>}
                <div className="row-actions"><button className="btn ghost sm" onClick={() => setForm({ id: b.id, category: b.category, limit: String(b.limit) })}><Icon name="edit" size={14} />Edit</button><button className="btn ghost sm" onClick={() => remove(b)}><Icon name="trash" size={14} />Delete</button></div>
              </div>
            ))}
          </div>
        )}
      </Async>

      <section className="card">
        <div className="card-head"><h2>Budget history</h2></div>
        <Async state={hist}>
          {(h) => h.budgets.length === 0 ? <p className="muted">No budgets yet.</p> : (
            <div className="table-wrap"><table>
              <thead><tr><th>Month</th><th>Category</th><th className="r">Limit</th><th className="r">Spent</th><th className="r">Used</th><th>Status</th></tr></thead>
              <tbody>{h.budgets.map((b) => (
                <tr key={b.id}><td>{monthLabel(b.month)}</td><td>{b.category}</td><td className="r">{inr(b.limit)}</td><td className="r">{inr(b.spent)}</td><td className="r">{b.percentUsed}%</td>
                  <td><span className={`tag ${b.status === 'over' ? 'red' : b.status === 'warning' ? 'amber' : 'green'}`}>{b.status === 'over' ? 'Over' : b.status === 'warning' ? 'Near limit' : 'On track'}</span></td></tr>
              ))}</tbody>
            </table></div>
          )}
        </Async>
      </section>
    </>
  );
}
