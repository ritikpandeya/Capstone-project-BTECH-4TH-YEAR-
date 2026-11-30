import { useEffect, useState } from 'react';
import { api } from '../api.js';
import useLoad from '../utils/useLoad.js';
import Spinner from './Spinner.jsx';
import EmptyState from './EmptyState.jsx';
import { useToast } from './Toast.jsx';
import { useConfirm } from './ConfirmDialog.jsx';
import { sendFeedback } from './MlSuggestion.jsx';
import Icon from './Icon.jsx';
import { fmtDate, inr } from '../utils/format.js';

const REASONS = {
  access_denied: 'You declined access on the Google consent screen.',
  invalid_state: 'The sign-in session expired. Please click Connect Gmail again.',
  token_exchange_failed: 'Google rejected the sign-in. Check your client ID, secret and redirect URI.',
  scope_missing: 'The Gmail read permission was not ticked. Please try again.',
  no_refresh_token: 'Google did not return a refresh token. Remove SmartSpend at myaccount.google.com/permissions and connect again.',
};

export default function GmailImport() {
  const toast = useToast();
  const confirm = useConfirm();
  const status = useLoad(() => api.gmail.status(), []);
  const meta = useLoad(() => api.meta(), []);
  const [days, setDays] = useState(30);
  const [senders, setSenders] = useState('');
  const [items, setItems] = useState([]);
  const [next, setNext] = useState(null);
  const [stats, setStats] = useState(null);
  const [sel, setSel] = useState({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const [scanned, setScanned] = useState(false);

  // Result of the Google redirect (?gmail=connected / ?gmail=error&reason=...)
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    if (!q.has('gmail')) return;
    if (q.get('gmail') === 'connected') toast('Gmail connected. You can now scan your inbox.');
    else toast(REASONS[q.get('reason')] || 'Gmail sign-in failed. Please try again.', 'error');
    history.replaceState(null, '', location.pathname + location.hash);
    status.reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fail = (e) => {
    if (['reauth_required', 'not_connected'].includes(e.details?.code)) { setProblem(e.message); status.reload(); }
    else toast(e.message, 'error');
  };
  const connect = async () => {
    try { window.location.href = (await api.gmail.authUrl()).url; } catch (e) { toast(e.message, 'error'); }
  };
  const disconnect = async () => {
    if (!(await confirm({ title: 'Disconnect Gmail?', message: 'SmartSpend will revoke its access and delete the stored tokens. Transactions you already imported are kept.', confirmText: 'Disconnect', danger: true }))) return;
    try { await api.gmail.disconnect(); toast('Gmail disconnected.'); setItems([]); setStats(null); setNext(null); setScanned(false); status.reload(); } catch (e) { toast(e.message, 'error'); }
  };

  const scan = async (more = false) => {
    setBusy(true); setProblem(null);
    try {
      const r = await api.gmail.scan({ days, senders, pageToken: more ? next : undefined });
      setItems((cur) => { const base = more ? cur : []; const ids = new Set(base.map((x) => x.messageId)); return [...base, ...r.candidates.filter((c) => !ids.has(c.messageId))]; });
      setNext(r.nextPageToken);
      setStats((s) => (more && s ? { scanned: s.scanned + r.stats.scanned, transactionAlerts: s.transactionAlerts + r.stats.transactionAlerts, ignored: s.ignored + r.stats.ignored, duplicates: s.duplicates + r.stats.duplicates } : r.stats));
      if (!more) setSel(Object.fromEntries(r.candidates.filter((c) => !c.duplicate).map((c) => [c.messageId, true])));
      else setSel((s) => ({ ...s, ...Object.fromEntries(r.candidates.filter((c) => !c.duplicate).map((c) => [c.messageId, true])) }));
      setScanned(true);
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const edit = (id, patch) => setItems((cur) => cur.map((c) => (c.messageId === id ? { ...c, transaction: { ...c.transaction, ...patch } } : c)));
  const chosen = items.filter((c) => sel[c.messageId] && !c.duplicate);

  const importSelected = async () => {
    setBusy(true);
    try {
      const r = await api.gmail.import(chosen.map((c) => ({ messageId: c.messageId, reference: c.reference, transaction: c.transaction })));
      chosen.forEach((c) => { if (c.transaction.type !== 'income') sendFeedback({ description: c.transaction.description, merchant: c.transaction.merchant, prediction: c.ml, finalCategory: c.transaction.category }); });
      const done = new Set(r.results.filter((x) => x.status !== 'invalid').map((x) => x.messageId));
      setItems((cur) => cur.map((c) => (done.has(c.messageId) ? { ...c, duplicate: 'Imported' } : c)));
      toast(`Imported ${r.imported}. Skipped ${r.duplicates} duplicate(s)${r.invalid ? ` and ${r.invalid} invalid` : ''}.`, r.invalid ? 'error' : 'success');
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };

  if (status.loading && !status.data) return <Spinner />;
  const st = status.data;
  if (status.error) return <div className="card error-card"><p>{status.error}</p><button className="btn" onClick={status.reload}>Try again</button></div>;

  return (
    <>
      <section className="card">
        <div className="card-head"><h2>Gmail connection</h2><span className="tag blue"><Icon name="lock" size={12} />Gmail API · OAuth 2.0 · read-only</span></div>
        <p className="muted">SmartSpend asks Google for <b>read-only</b> access to your mailbox (<code>gmail.readonly</code>). It searches for bank/UPI alert emails, shows what it found, and saves nothing until you confirm. It never sends, deletes or changes email. Tokens are stored encrypted on this computer and you can disconnect at any time.</p>

        {!st.configured && (
          <div className="alert amber">
            <b>Gmail is not configured yet.</b> The backend has no Google credentials. Create a Google Cloud OAuth client and add <code>GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_SECRET</code> to <code>backend/.env</code>, then restart the backend. Step-by-step instructions are in the README (section “Gmail setup”). Authorized redirect URI to register: <code>{st.redirectUri}</code>
          </div>
        )}
        {problem && <div className="alert red" role="alert">{problem}</div>}

        {st.configured && !st.connected && <div className="row-actions"><button className="btn" onClick={connect}><Icon name="mail" size={16} />Connect Gmail</button></div>}
        {st.connected && (
          <div className="row-actions"><span className="tag green">Connected</span><b>{st.email}</b><button className="btn ghost sm" onClick={disconnect}>Disconnect</button></div>
        )}
      </section>

      {st.connected && (
        <section className="card">
          <div className="card-head"><h2>Scan for transaction alerts</h2></div>
          <div className="form-row">
            <label>Look back<select value={days} onChange={(e) => setDays(Number(e.target.value))}>{[7, 30, 90, 180, 365].map((d) => <option key={d} value={d}>{d} days</option>)}</select></label>
            <label>Only from these senders (optional)<input placeholder="alerts@yourbank.com, noreply@upi.com" value={senders} onChange={(e) => setSenders(e.target.value)} /></label>
            <button className="btn" disabled={busy} onClick={() => scan(false)}>{busy ? 'Scanning…' : 'Scan Gmail'}</button>
          </div>
          <p className="muted small">Tip: limiting to your bank’s sender address gives the cleanest results. Each scan reads up to 20 emails; use “Load more” for older ones.</p>
        </section>
      )}

      {busy && items.length === 0 && <Spinner label="Reading your recent emails…" />}
      {scanned && stats && (
        <section className="card">
          <p className="muted"><b>{stats.scanned}</b> emails checked · <b>{stats.transactionAlerts}</b> look like transaction alerts · <b>{stats.duplicates}</b> already imported · {stats.ignored} ignored (not transactions)</p>
          {items.length === 0 ? <EmptyState icon="inbox" title="No transaction alerts found" text="Try a longer look-back period, remove the sender filter, or check that your bank sends email alerts.">{next && <button className="btn" onClick={() => scan(true)}>Check older emails</button>}</EmptyState> : (
            <>
              <div className="table-wrap"><table>
                <thead><tr><th></th><th>Date</th><th>From / subject</th><th>Type</th><th>Category</th><th className="r">Amount</th><th>Ref</th></tr></thead>
                <tbody>{items.map((c) => {
                  const t = c.transaction;
                  const cats = t.type === 'income' ? meta.data?.incomeCategories : meta.data?.expenseCategories;
                  return (
                    <tr key={c.messageId} style={c.duplicate ? { opacity: 0.55 } : undefined}>
                      <td><input type="checkbox" style={{ width: 'auto' }} aria-label="Select" disabled={!!c.duplicate} checked={!!sel[c.messageId] && !c.duplicate} onChange={(e) => setSel({ ...sel, [c.messageId]: e.target.checked })} /></td>
                      <td>{fmtDate(t.date)}{!c.dateDetected && <small>email date</small>}</td>
                      <td><b>{t.merchant || '—'}</b><small>{c.subject} · {c.from}</small>{c.duplicate && <span className="tag amber">{c.duplicate === 'Imported' ? 'Imported' : 'Duplicate'}</span>}</td>
                      <td><select className="sel" disabled={!!c.duplicate} value={t.type} onChange={(e) => edit(c.messageId, { type: e.target.value, category: e.target.value === 'income' ? 'Other' : t.category })}><option value="expense">Expense</option><option value="income">Income</option><option value="refund">Refund</option></select></td>
                      <td><select className="sel" disabled={!!c.duplicate} value={t.category} onChange={(e) => edit(c.messageId, { category: e.target.value })}>{(cats || [t.category]).map((x) => <option key={x}>{x}</option>)}</select>
                        {c.ml && <small>ML · {c.ml.category} {Math.round(c.ml.confidence * 100)}%{c.ml.lowConfidence ? ' (low)' : ''}</small>}</td>
                      <td className="r"><b>{inr(t.amount)}</b></td>
                      <td>{c.reference || '—'}</td>
                    </tr>
                  );
                })}</tbody>
              </table></div>
              <div className="row-actions">
                <button className="btn" disabled={busy || chosen.length === 0} onClick={importSelected}>Import {chosen.length} selected</button>
                {next && <button className="btn ghost" disabled={busy} onClick={() => scan(true)}>Load more emails</button>}
              </div>
            </>
          )}
        </section>
      )}
    </>
  );
}
