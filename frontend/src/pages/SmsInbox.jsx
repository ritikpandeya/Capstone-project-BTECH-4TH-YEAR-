import { useEffect, useState } from 'react';
import { api } from '../api.js';
import useLoad from '../utils/useLoad.js';
import Spinner from '../components/Spinner.jsx';
import EmptyState from '../components/EmptyState.jsx';
import ManualAlertImport from '../components/ManualAlertImport.jsx';
import Icon from '../components/Icon.jsx';
import { useToast } from '../components/Toast.jsx';
import { sendFeedback } from '../components/MlSuggestion.jsx';
import { fmtDate, inr } from '../utils/format.js';

function Review() {
  const toast = useToast();
  const inbox = useLoad(() => api.sms.inbox(), []);
  const devices = useLoad(() => api.sms.devices(), []);
  const meta = useLoad(() => api.meta(), []);
  const [edits, setEdits] = useState({});
  const [sel, setSel] = useState({});
  const [busy, setBusy] = useState(false);

  // New messages from the phone appear without a manual refresh
  useEffect(() => { const t = setInterval(inbox.reload, 10000); return () => clearInterval(t); }, []); // eslint-disable-line

  const rows = (inbox.data?.items || []).map((i) => ({ ...i, transaction: { ...i.transaction, ...(edits[i.id] || {}) } }));
  const chosen = rows.filter((r) => sel[r.id]);
  const edit = (id, patch) => setEdits((e) => ({ ...e, [id]: { ...(e[id] || {}), ...patch } }));
  const paired = (devices.data?.devices || []).filter((d) => !d.revoked).length;

  const importSelected = async () => {
    setBusy(true);
    try {
      const r = await api.sms.confirm(chosen.map((c) => ({ id: c.id, transaction: c.transaction })));
      chosen.forEach((c) => { if (c.transaction.type !== 'income') sendFeedback({ description: c.transaction.description, merchant: c.transaction.merchant, prediction: c.ml, finalCategory: c.transaction.category }); });
      toast(`Imported ${r.imported}. Skipped ${r.duplicates} duplicate(s)${r.invalid ? ` and ${r.invalid} invalid` : ''}.`, r.invalid ? 'error' : 'success');
      setSel({}); inbox.reload();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  const dismiss = async () => {
    try { const r = await api.sms.dismiss(chosen.map((c) => c.id)); toast(`Dismissed ${r.dismissed} message(s).`); setSel({}); inbox.reload(); } catch (e) { toast(e.message, 'error'); }
  };
  const allOn = rows.length > 0 && rows.every((r) => sel[r.id]);

  return (
    <section className="card">
      <div className="card-head">
        <h2>Waiting for review {rows.length > 0 && <span className="tag violet">{rows.length}</span>}</h2>
        <div className="row-actions" style={{ margin: 0 }}>
          {rows.length > 0 && <button className="btn ghost sm" onClick={() => setSel(allOn ? {} : Object.fromEntries(rows.map((r) => [r.id, true])))}>{allOn ? 'Clear selection' : 'Select all'}</button>}
          <button className="btn ghost sm" onClick={inbox.reload}><Icon name="refresh" size={14} />Refresh</button>
        </div>
      </div>
      {inbox.error && <div className="alert red">{inbox.error}</div>}
      {inbox.loading && !inbox.data ? <Spinner /> : rows.length === 0 ? (
        <EmptyState icon="sms" title="No SMS waiting" text={paired ? 'Bank and UPI messages from your paired Android phone appear here a few seconds after they arrive.' : 'No phone is paired yet. Pair an Android phone on the Connected Devices screen to receive transaction SMS here.'} />
      ) : (
        <>
          {rows.map((r) => {
            const t = r.transaction;
            const cats = t.type === 'income' ? meta.data?.incomeCategories : meta.data?.expenseCategories;
            return (
              <div key={r.id} className={`sms-card ${sel[r.id] ? 'sel' : ''}`}>
                <input type="checkbox" aria-label="Select message" checked={!!sel[r.id]} onChange={(e) => setSel({ ...sel, [r.id]: e.target.checked })} style={{ marginTop: 4 }} />
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row-between" style={{ margin: 0 }}>
                    <b style={{ whiteSpace: 'normal' }}>{t.merchant || r.sender}</b>
                    <b className={`num ${t.type === 'expense' ? '' : 'pos'}`}>{t.type === 'expense' ? '-' : '+'}{inr(t.amount)}</b>
                  </div>
                  <small style={{ whiteSpace: 'normal' }}>{fmtDate(t.date)} · {r.sender}</small>
                  <p className="muted small" style={{ marginTop: 6 }}>{r.excerpt}</p>
                  <div className="sms-fields">
                    <select className="sel" aria-label="Type" value={t.type} onChange={(e) => edit(r.id, { type: e.target.value, category: e.target.value === 'income' ? 'Other' : t.category })}><option value="expense">Expense</option><option value="income">Income</option><option value="refund">Refund</option></select>
                    <select className="sel" aria-label="Category" value={t.category} onChange={(e) => edit(r.id, { category: e.target.value })}>{(cats || [t.category]).map((x) => <option key={x}>{x}</option>)}</select>
                    {r.ml && <span className="tag blue" title="Category suggested by the local ML model">ML · {r.ml.category} {Math.round(r.ml.confidence * 100)}%{r.ml.lowConfidence ? ' (low)' : ''}</span>}
                  </div>
                </div>
              </div>
            );
          })}
          <div className="row-actions">
            <button className="btn" disabled={busy || chosen.length === 0} onClick={importSelected}><Icon name="check" size={16} />Import {chosen.length} selected</button>
            <button className="btn ghost" disabled={chosen.length === 0} onClick={dismiss}>Dismiss selected</button>
          </div>
        </>
      )}
    </section>
  );
}

export default function SmsInbox({ go }) {
  const [tab, setTab] = useState('inbox');
  return (
    <>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'inbox'} className={`tab ${tab === 'inbox' ? 'active' : ''}`} onClick={() => setTab('inbox')}>Phone SMS inbox<small>automatic · Android companion</small></button>
        <button role="tab" aria-selected={tab === 'paste'} className={`tab ${tab === 'paste' ? 'active' : ''}`} onClick={() => setTab('paste')}>Paste an alert<small>manual · any phone, incl. iPhone</small></button>
      </div>
      {tab === 'inbox' && (
        <>
          <div className="alert blue"><Icon name="info" size={18} /><span>Only messages that look like bank/UPI transactions are uploaded by the Android companion app. Nothing becomes a transaction until you confirm it here. Manage phones and pairing on <button className="link" onClick={() => go('devices')}>Connected Devices</button>.</span></div>
          <Review />
        </>
      )}
      {tab === 'paste' && <ManualAlertImport go={go} />}
    </>
  );
}
