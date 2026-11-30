import { useEffect, useState } from 'react';
import { api } from '../api.js';
import useLoad from '../utils/useLoad.js';
import Spinner from '../components/Spinner.jsx';
import EmptyState from '../components/EmptyState.jsx';
import Icon from '../components/Icon.jsx';
import { useToast } from '../components/Toast.jsx';
import { useConfirm } from '../components/ConfirmDialog.jsx';
import { isIOSDevice, isNative, platformLabel } from '../utils/platform.js';

export default function Devices({ go }) {
  const toast = useToast();
  const confirm = useConfirm();
  const devices = useLoad(() => api.sms.devices(), []);
  const [code, setCode] = useState(null);

  useEffect(() => { const t = setInterval(devices.reload, 10000); return () => clearInterval(t); }, []); // eslint-disable-line

  const makeCode = async () => { try { setCode(await api.sms.pairingCode()); } catch (e) { toast(e.message, 'error'); } };
  const revoke = async (d) => {
    if (!(await confirm({ title: 'Revoke this phone?', message: `${d.name} will no longer be able to send messages. You can pair it again later.`, confirmText: 'Revoke', danger: true }))) return;
    try { await api.sms.revokeDevice(d.id); toast('Device revoked.'); devices.reload(); } catch (e) { toast(e.message, 'error'); }
  };
  const active = (devices.data?.devices || []).filter((d) => !d.revoked);

  return (
    <>
      <div className="grid two">
        <section className="card">
          <div className="card-head"><h2>Pair an Android phone</h2><span className="tag violet">Consent-based</span></div>
          <p className="muted">The <b>SmartSpend SMS Companion</b> (source in <code>android-companion/</code>) reads SMS on your own phone, filters locally and uploads only bank/UPI transaction messages. You generate a one-time code here and enter it in the app.</p>
          <button className="btn" onClick={makeCode}><Icon name="link" size={16} />Generate pairing code</button>
          {code && (
            <div style={{ marginTop: 16 }}>
              <div className="code-big">{code.code}</div>
              <p className="muted small" style={{ marginTop: 10 }}>Valid for {code.expiresInMinutes} minutes, single use. In the app enter the code and this server address:{' '}
                {code.lanAddresses.length ? code.lanAddresses.map((a) => <code key={a} style={{ marginRight: 6 }}>http://{a}:{code.port}</code>) : <b>no network address found — connect to Wi-Fi</b>}</p>
              <p className="muted small">Phone and computer must share the same Wi-Fi and the backend must run with <code>HOST=0.0.0.0</code> (see README, “Phone SMS setup”).</p>
            </div>
          )}
        </section>

        <section className="card">
          <div className="card-head"><h2>Paired phones</h2><button className="btn ghost sm" onClick={devices.reload}><Icon name="refresh" size={14} />Refresh</button></div>
          {devices.loading && !devices.data ? <Spinner /> : devices.error ? <div className="alert red">{devices.error}</div> : active.length === 0 ? (
            <EmptyState icon="device" title="No phone paired yet" text="Generate a pairing code and enter it in the Android companion app." />
          ) : active.map((d) => (
            <div key={d.id} className="device">
              <div className="dico"><Icon name="device" size={22} /></div>
              <div className="grow"><b>{d.name}</b><small><span className={`dot ${d.lastSeenAt ? '' : 'off'}`} />{d.lastSeenAt ? `last seen ${d.lastSeenAt}` : 'never connected'} · paired {d.createdAt}</small></div>
              <button className="btn ghost sm" onClick={() => revoke(d)}>Revoke</button>
            </div>
          ))}
          {active.length > 0 && <div className="row-actions"><button className="btn ghost sm" onClick={() => go('sms')}>Open SMS Inbox</button></div>}
        </section>
      </div>

      <section className="card">
        <div className="card-head"><h2>Platform support</h2><span className="tag">You are on: {platformLabel}</span></div>
        <div className="platform-grid">
          <div className="platform">
            <h3><Icon name="device" size={18} />Android</h3>
            <span className="tag green">SMS import implemented</span>
            <p className="muted small" style={{ marginTop: 8 }}>Native companion app with SMS permission, pairing, consent and automatic sync. Works with this backend today.</p>
          </div>
          <div className="platform">
            <h3><Icon name="device" size={18} />iPhone / iPad</h3>
            <span className="tag amber">No SMS inbox access</span>
            <p className="muted small" style={{ marginTop: 8 }}>iOS does not let apps read the SMS inbox, so automatic SMS import is not available and is <b>not</b> implemented. Use Gmail import, CSV import or “Paste an alert” instead.</p>
          </div>
          <div className="platform">
            <h3><Icon name="mail" size={18} />Gmail (any device)</h3>
            <span className="tag blue">Needs your Google credentials</span>
            <p className="muted small" style={{ marginTop: 8 }}>Works on every platform once your own Google Cloud OAuth client is configured. <button className="link" onClick={() => go('gmail')}>Open Gmail</button></p>
          </div>
        </div>
        {isIOSDevice && <div className="alert amber"><Icon name="info" size={18} /><span>You appear to be on an Apple device. SMS auto-import cannot run here; pairing is for Android phones only.</span></div>}
        {isNative && <p className="muted small">Running inside the {platformLabel} shell. Make sure Settings → Server connection points at your backend.</p>}
      </section>
    </>
  );
}
