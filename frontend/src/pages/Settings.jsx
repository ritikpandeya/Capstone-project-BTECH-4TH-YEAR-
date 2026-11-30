import { useState } from 'react';
import { api, BASE, defaultBase, download, setApiBase } from '../api.js';
import useLoad from '../utils/useLoad.js';
import Icon from '../components/Icon.jsx';
import { useToast } from '../components/Toast.jsx';
import { useConfirm } from '../components/ConfirmDialog.jsx';
import { readFile } from '../utils/format.js';
import { isNative, platformLabel } from '../utils/platform.js';

export default function Settings({ go }) {
  const toast = useToast();
  const confirm = useConfirm();
  const health = useLoad(() => api.health(), []);
  const [busy, setBusy] = useState(false);
  const [server, setServer] = useState(BASE);

  const act = async (fn, okMsg) => {
    setBusy(true);
    try { await fn(); toast(okMsg); } catch (e) { toast(e.message + (Array.isArray(e.details) ? ' — ' + e.details.join(' | ') : ''), 'error'); } finally { setBusy(false); }
  };
  const restore = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    let backup;
    try { backup = JSON.parse(await readFile(file)); } catch { return toast('That file is not valid JSON.', 'error'); }
    if (!(await confirm({ title: 'Restore backup?', message: 'This REPLACES all current transactions and budgets with the contents of the backup file.', confirmText: 'Replace my data', danger: true }))) return;
    act(() => api.data.restore(backup), 'Backup restored.');
  };
  const danger = (title, message, confirmText, fn, okMsg) => async () => { if (await confirm({ title, message, confirmText, danger: true })) act(fn, okMsg); };
  const saveServer = () => {
    const v = server.trim().replace(/\/$/, '');
    if (v && !/^https?:\/\/.+\/api$/.test(v)) return toast('Enter a full address ending in /api, e.g. http://192.168.1.20:4000/api', 'error');
    setApiBase(v === defaultBase ? '' : v);
    toast('Server address saved. Reloading…');
    setTimeout(() => location.reload(), 600);
  };

  return (
    <div className="grid two">
      <section className="card">
        <div className="card-head"><h2>Backend status</h2><span className="tag">{platformLabel}</span></div>
        <p>{health.loading ? 'Checking…' : health.error ? <span className="neg"><span className="dot off" style={{ background: 'var(--red)' }} />Offline — {health.error}</span> : <span className="pos"><span className="dot" />Connected · database {health.data.database}</span>}</p>
        <p className="muted small">Currency: Indian Rupees (₹), shown with Indian digit grouping.</p>
        <label style={{ marginTop: 14 }}>Server connection (API address)
          <input value={server} onChange={(e) => setServer(e.target.value)} placeholder={defaultBase} inputMode="url" autoCapitalize="none" autoCorrect="off" />
        </label>
        <div className="row-actions"><button className="btn ghost sm" onClick={saveServer}><Icon name="server" size={14} />Save address</button>{BASE !== defaultBase && <button className="btn ghost sm" onClick={() => { setApiBase(''); location.reload(); }}>Use default</button>}</div>
        {isNative && <p className="alert amber small"><Icon name="info" size={16} /><span>Inside the mobile app “localhost” is the phone itself. See README → “Capacitor” for how the backend must be exposed (the backend only accepts the dashboard API from the computer it runs on by default).</span></p>}
      </section>

      <section className="card">
        <div className="card-head"><h2>Export & backup</h2></div>
        <div className="row-actions" style={{ marginTop: 0 }}>
          <button className="btn ghost" onClick={() => download(api.transactions.exportUrl())}><Icon name="download" size={16} />Export CSV</button>
          <button className="btn ghost" onClick={() => download(api.data.backupUrl())}><Icon name="download" size={16} />JSON backup</button>
        </div>
        <label style={{ marginTop: 14 }}>Restore from JSON backup<input type="file" accept="application/json,.json" onChange={restore} disabled={busy} /></label>
        <p className="muted small">Backups are validated before anything is replaced; an invalid file changes nothing.</p>
      </section>

      <section className="card">
        <div className="card-head"><h2>Sample data</h2></div>
        <p className="muted">Demo rows are labelled “Demo”. Clearing them keeps everything you added yourself.</p>
        <div className="row-actions">
          <button className="btn ghost" disabled={busy} onClick={danger('Reset demo data?', 'Existing demo rows are removed and a fresh set is added. Your own data is kept.', 'Reset demo data', api.data.resetDemo, 'Demo data reset.')}>Reset demo data</button>
          <button className="btn ghost" disabled={busy} onClick={danger('Clear demo data?', 'All rows labelled “Demo” will be deleted. Your own data is kept.', 'Clear demo data', api.data.clearDemo, 'Demo data cleared.')}>Clear demo data</button>
        </div>
      </section>

      <section className="card" style={{ borderColor: 'rgba(248,113,113,.35)' }}>
        <div className="card-head"><h2>Danger zone</h2></div>
        <p className="muted">Permanently deletes every transaction and budget, including your own.</p>
        <button className="btn danger" disabled={busy} onClick={danger('Delete ALL data?', 'Every transaction and budget will be permanently deleted. This cannot be undone.', 'Delete everything', api.data.clearAll, 'All data cleared. Start fresh!')}><Icon name="trash" size={16} />Clear all data</button>
        <p className="muted small" style={{ marginTop: 12 }}>Tip: download a JSON backup first. <button className="link" onClick={() => go('dashboard')}>Back to dashboard</button></p>
      </section>
    </div>
  );
}
