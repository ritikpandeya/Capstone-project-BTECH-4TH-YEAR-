import { useEffect, useState } from 'react';
import { api, download } from '../api.js';
import useLoad from '../utils/useLoad.js';
import Async from '../components/Async.jsx';
import EmptyState from '../components/EmptyState.jsx';
import Pagination from '../components/Pagination.jsx';
import { useToast } from '../components/Toast.jsx';
import { useConfirm } from '../components/ConfirmDialog.jsx';
import Icon from '../components/Icon.jsx';
import { fmtDate, inr, readFile } from '../utils/format.js';

const BLANK = { q: '', type: '', category: '', paymentMethod: '', from: '', to: '', sort: 'date_desc', page: 1 };

function CsvImport({ onDone }) {
  const toast = useToast();
  const [csv, setCsv] = useState('');
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);

  const pick = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setCsv(await readFile(file));
    setPreview(null);
  };
  const run = async (fn) => { setBusy(true); try { await fn(); } catch (e) { toast(e.message + (e.details ? ' ' + JSON.stringify(e.details) : ''), 'error'); } finally { setBusy(false); } };
  const doPreview = () => run(async () => setPreview(await api.importer.csvPreview(csv)));
  const doConfirm = () => run(async () => {
    const r = await api.importer.csvConfirm(csv);
    toast(`Imported ${r.inserted} row(s). Skipped ${r.duplicates} duplicate(s) and ${r.invalid} invalid row(s).`);
    setCsv(''); setPreview(null); onDone();
  });

  return (
    <section className="card">
      <div className="card-head"><h2>Import from CSV</h2></div>
      <p className="muted small">Columns: Date, Type, Category, Description, Merchant, Payment Method, Amount (INR), Notes. Dates may be YYYY-MM-DD or DD-MM-YYYY. Re-importing the same file never creates duplicates.</p>
      <div className="form-row"><input type="file" accept=".csv,text/csv" onChange={pick} aria-label="Choose CSV file" />
        <button className="btn" disabled={!csv || busy} onClick={doPreview}>Preview</button></div>
      {preview && (
        <>
          <p><b>{preview.summary.valid}</b> ready · <b>{preview.summary.duplicates}</b> duplicates · <b>{preview.summary.invalid}</b> invalid</p>
          <div className="table-wrap"><table>
            <thead><tr><th>Row</th><th>Date</th><th>Type</th><th>Description</th><th>Category</th><th className="r">Amount</th><th>Status</th></tr></thead>
            <tbody>{preview.rows.slice(0, 50).map((r) => (
              <tr key={r.rowNumber}><td>{r.rowNumber}</td><td>{r.display.date}</td><td>{r.display.type}</td><td>{r.display.description}</td><td>{r.display.category}{r.display.categorySource?.startsWith('ml') && <small className="muted">ML · {r.display.categorySource}</small>}</td><td className="r">{r.display.amount}</td>
                <td>{!r.valid ? <span className="tag red" title={Object.values(r.errors).join('; ')}>{Object.values(r.errors)[0]}</span> : r.duplicate ? <span className="tag amber">Duplicate</span> : <span className="tag green">Ready</span>}</td></tr>
            ))}</tbody>
          </table></div>
          {preview.rows.length > 50 && <p className="muted small">Showing the first 50 of {preview.rows.length} rows.</p>}
          <button className="btn" disabled={busy || preview.summary.valid === 0} onClick={doConfirm}>Import {preview.summary.valid} valid row(s)</button>
        </>
      )}
    </section>
  );
}

export default function Transactions({ go }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [f, setF] = useState(BLANK);
  const [q, setQ] = useState('');
  const [showCsv, setShowCsv] = useState(false);
  const meta = useLoad(() => api.meta(), []);

  // Debounce the search box so we don't call the API on every keystroke
  useEffect(() => { const t = setTimeout(() => setF((x) => ({ ...x, q, page: 1 })), 300); return () => clearTimeout(t); }, [q]);
  const state = useLoad(() => api.transactions.list({ ...f, pageSize: 10 }), [JSON.stringify(f)]);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v, page: 1 }));
  const cats = meta.data ? [...new Set([...meta.data.expenseCategories, ...meta.data.incomeCategories])] : [];

  const remove = async (t) => {
    if (!(await confirm({ title: 'Delete transaction?', message: `“${t.description}” (${inr(t.amount)}) will be permanently deleted.`, confirmText: 'Delete', danger: true }))) return;
    try { await api.transactions.remove(t.id); toast('Transaction deleted.'); state.reload(); } catch (e) { toast(e.message, 'error'); }
  };
  const { page, ...filtersOnly } = f; // eslint-disable-line no-unused-vars

  return (
    <>
      <section className="card">
        <div className="filters">
          <label>Search<span className="search"><Icon name="search" size={16} /><input placeholder="Merchant or description" value={q} onChange={(e) => setQ(e.target.value)} /></span></label>
          <label>Type<select value={f.type} onChange={(e) => set('type', e.target.value)}><option value="">All</option><option value="income">Income</option><option value="expense">Expense</option><option value="refund">Refund</option></select></label>
          <label>Category<select value={f.category} onChange={(e) => set('category', e.target.value)}><option value="">All</option>{cats.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label>Payment<select value={f.paymentMethod} onChange={(e) => set('paymentMethod', e.target.value)}><option value="">All</option>{meta.data?.paymentMethods.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label>From<input type="date" value={f.from} onChange={(e) => set('from', e.target.value)} /></label>
          <label>To<input type="date" value={f.to} onChange={(e) => set('to', e.target.value)} /></label>
          <label>Sort<select value={f.sort} onChange={(e) => set('sort', e.target.value)}><option value="date_desc">Date (newest)</option><option value="date_asc">Date (oldest)</option><option value="amount_desc">Amount (high)</option><option value="amount_asc">Amount (low)</option></select></label>
        </div>
        <div className="row-actions">
          <button className="btn" onClick={() => go('editor')}><Icon name="plus" size={16} />Add transaction</button>
          <button className="btn ghost" onClick={() => download(api.transactions.exportUrl({ ...filtersOnly, sort: undefined }))}><Icon name="download" size={16} />Export CSV</button>
          <button className="btn ghost" onClick={() => setShowCsv((s) => !s)}><Icon name="upload" size={16} />{showCsv ? 'Hide CSV import' : 'Import CSV'}</button>
          <button className="btn ghost" onClick={() => { setQ(''); setF(BLANK); }}>Clear filters</button>
        </div>
      </section>

      {showCsv && <CsvImport onDone={state.reload} />}

      <section className="card">
        <Async state={state}>
          {(d) => d.items.length === 0 ? (
            <EmptyState icon="search" title="No transactions found" text="Try different filters, or add a new transaction."><button className="btn" onClick={() => go('editor')}>Add transaction</button></EmptyState>
          ) : (
            <>
              <div className="table-wrap"><table className="stack-sm">
                <thead><tr><th>Date</th><th>Description</th><th>Category</th><th>Payment</th><th className="r">Amount</th><th className="r">Actions</th></tr></thead>
                <tbody>{d.items.map((t) => (
                  <tr key={t.id}>
                    <td data-label="Date">{fmtDate(t.date)}</td>
                    <td data-label="Description"><b>{t.description}</b><small>{t.merchant}{t.notes ? ' · ' + t.notes : ''}</small></td>
                    <td data-label="Category"><span className="tag violet">{t.category}</span>{t.source === 'demo' && <span className="tag amber">Demo</span>}</td>
                    <td data-label="Payment">{t.paymentMethod}</td>
                    <td data-label="Amount" className={`r num ${t.type === 'expense' ? '' : 'pos'}`}><b>{t.type === 'expense' ? '-' : '+'}{inr(t.amount)}</b>{t.type === 'refund' && <small>Refund</small>}</td>
                    <td className="r" data-label=""><button className="btn ghost sm icon-only" onClick={() => go('editor', t.id)} aria-label={`Edit ${t.description}`}><Icon name="edit" size={15} /></button> <button className="btn ghost sm icon-only" onClick={() => remove(t)} aria-label={`Delete ${t.description}`}><Icon name="trash" size={15} /></button></td>
                  </tr>
                ))}</tbody>
              </table></div>
              <Pagination page={d.page} totalPages={d.totalPages} total={d.total} onPage={(p) => setF((x) => ({ ...x, page: p }))} />
            </>
          )}
        </Async>
      </section>
    </>
  );
}
