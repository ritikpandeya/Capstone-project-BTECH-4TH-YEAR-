import { api } from '../api.js';
import useLoad from '../utils/useLoad.js';
import Async from '../components/Async.jsx';
import EmptyState from '../components/EmptyState.jsx';
import Icon from '../components/Icon.jsx';
import { monthLabel } from '../utils/format.js';

const ICON = { good: 'check', warning: 'alert', critical: 'alert', info: 'info' };

export default function Insights({ go }) {
  const state = useLoad(() => api.insights(), []);
  return (
    <Async state={state}>
      {(d) => (
        <>
          <div className="card hero">
            <span className="tag" style={{ background: 'rgba(255,255,255,.2)', color: '#fff' }}><Icon name="sparkles" size={13} />Rule-based insights · local analysis</span>
            <p style={{ marginTop: 10, opacity: .92, position: 'relative', zIndex: 1 }}>{d.disclaimer}</p>
            <p className="small" style={{ opacity: .8, position: 'relative', zIndex: 1 }}>Category prediction is a separate trained ML model — see <button className="link" style={{ color: '#fff' }} onClick={() => go('ml')}>ML Model</button>.</p>
          </div>
          {!d.sufficientData ? (
            <div className="card"><EmptyState icon="brain" title="Not enough data yet" text={d.message}><button className="btn" onClick={() => go('editor')}><Icon name="plus" size={16} />Add transaction</button></EmptyState></div>
          ) : (
            <>
              <p className="muted">Analysis for <b style={{ color: 'var(--ink)' }}>{monthLabel(d.month)}</b></p>
              <div className="grid two">
                {d.insights.map((i) => (
                  <div key={i.id} className={`card insight ${i.severity}`}>
                    <div className="row-between" style={{ marginTop: 0 }}><b style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Icon name={ICON[i.severity] || 'info'} size={17} />{i.title}</b><span className="tag" title="Rule that produced this insight">{i.rule}</span></div>
                    <p>{i.detail}</p>
                  </div>
                ))}
              </div>
            </>
          )}
          <details className="card"><summary>How these insights are calculated</summary>
            <ul>{d.rules.map((r) => <li key={r}>{r}</li>)}</ul>
          </details>
        </>
      )}
    </Async>
  );
}
