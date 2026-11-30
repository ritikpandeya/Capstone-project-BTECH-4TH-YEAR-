import { useEffect, useState } from 'react';
import { api } from '../api.js';
import useLoad from '../utils/useLoad.js';
import Async from '../components/Async.jsx';
import { useToast } from '../components/Toast.jsx';
import { useConfirm } from '../components/ConfirmDialog.jsx';

const pct = (x) => (x === null || x === undefined ? '—' : (x * 100).toFixed(1) + '%');

function TryIt() {
  const [text, setText] = useState('');
  const [p, setP] = useState(null);
  useEffect(() => {
    if (!text.trim()) { setP(null); return; }
    let live = true;
    const t = setTimeout(() => api.ml.predict(text, '').then((r) => live && setP(r.prediction)).catch(() => live && setP(null)), 350);
    return () => { live = false; clearTimeout(t); };
  }, [text]);
  return (
    <section className="card">
      <div className="card-head"><h2>Try the model</h2></div>
      <label>Type a merchant or description<input value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Swiggy dinner, Uber ride, electricity bill" /></label>
      {p && (
        <div style={{ marginTop: 12 }}>
          {p.alternatives.map((a, i) => (
            <div key={a.category} className="prob"><span>{i === 0 ? <b>{a.category}</b> : a.category}</span><div className="bar"><i style={{ width: a.confidence * 100 + '%', background: i === 0 ? 'linear-gradient(90deg,#8b5cf6,#3b82f6)' : 'rgba(148,163,255,.3)' }} /></div><span>{Math.round(a.confidence * 100)}%</span></div>
          ))}
          {p.lowConfidence && <p className="alert amber">Low confidence: the model is unsure about this text.</p>}
        </div>
      )}
    </section>
  );
}

export default function MLModel() {
  const toast = useToast();
  const confirm = useConfirm();
  const state = useLoad(() => api.ml.status(), []);
  const [busy, setBusy] = useState(false);

  const retrain = async () => {
    if (!(await confirm({ title: 'Retrain the model?', message: 'The model is trained again from the synthetic seed data plus your saved category corrections and manually entered transactions. This takes a few seconds.', confirmText: 'Retrain' }))) return;
    setBusy(true);
    try { await api.ml.retrain(true); toast('Model retrained with your data.'); state.reload(); } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  const reset = async () => {
    if (!(await confirm({ title: 'Reset to the baseline model?', message: 'Your retrained model file is removed. Saved corrections are kept and can be used for retraining later.', confirmText: 'Reset', danger: true }))) return;
    try { await api.ml.reset(); toast('Baseline model restored.'); state.reload(); } catch (e) { toast(e.message, 'error'); }
  };

  return (
    <Async state={state}>
      {(s) => (
        <>
          <div className="card">
            <div className="card-head"><h2>Transaction category prediction</h2><span className="tag blue">Trained model · runs locally</span></div>
            <p className="muted">A text classifier trained on labeled transaction descriptions predicts the category when you add or import a transaction. It is a real trained model, separate from the rule-based Insights page. It runs entirely on this computer: no external AI service.</p>
            <div className="alert amber">{s.note}</div>
          </div>

          <div className="grid two">
            <section className="card">
              <h2>Model</h2>
              <div className="row-between"><span>Source</span><b>{s.loadedFrom}</b></div>
              <div className="row-between"><span>Algorithm</span><b style={{ textAlign: 'right', maxWidth: '70%' }}>{s.algorithm}</b></div>
              <div className="row-between"><span>Trained</span><b>{new Date(s.trainedAt).toLocaleString('en-IN')}</b></div>
              <div className="row-between"><span>Training examples</span><b>{s.trainingExamples}</b></div>
              <div className="row-between"><span>of which seed (synthetic)</span><b>{s.seedExamples}</b></div>
              <div className="row-between"><span>your corrections used</span><b>{s.feedbackExamplesUsed}</b></div>
              <div className="row-between"><span>your manual transactions used</span><b>{s.transactionExamplesUsed}</b></div>
              <div className="row-between"><span>Features</span><b>{s.featureCount}</b></div>
              <div className="row-actions">
                <button className="btn" disabled={busy} onClick={retrain}>{busy ? 'Training…' : 'Retrain with my data'}</button>
                <button className="btn ghost" disabled={busy} onClick={reset}>Reset to baseline</button>
              </div>
            </section>

            <section className="card">
              <h2>Learning from your corrections</h2>
              <div className="row-between"><span>Feedback saved</span><b>{s.feedback.total}</b></div>
              <div className="row-between"><span>of which corrections</span><b>{s.feedback.corrections}</b></div>
              <p className="muted small">When you change a predicted category before saving a transaction (manually, or from an imported email/SMS), your choice is stored as a labeled example. Click “Retrain with my data” to make the model learn from it. Predictions below {Math.round(s.lowConfidenceThreshold * 100)}% confidence are flagged for review.</p>
            </section>
          </div>

          <TryIt />

          {s.metrics && (
            <section className="card">
              <div className="card-head"><h2>Evaluation (read with care)</h2></div>
              <div className="grid kpis">
                <div className="card kpi"><div className="kpi-top">Hold-out accuracy</div><div className="kpi-value">{pct(s.metrics.holdoutAccuracy)}</div><div className="kpi-sub">{s.metrics.holdout.n} hand-written examples, mostly unseen merchants</div></div>
                <div className="card kpi"><div className="kpi-top">Hold-out macro-F1</div><div className="kpi-value">{pct(s.metrics.holdoutMacroF1)}</div><div className="kpi-sub">average F1 over categories</div></div>
                <div className="card kpi"><div className="kpi-top">Cross-validation accuracy</div><div className="kpi-value">{pct(s.metrics.cvAccuracy)}</div><div className="kpi-sub">on synthetic data: optimistic</div></div>
                <div className="card kpi"><div className="kpi-top">Confidence: right vs wrong</div><div className="kpi-value">{pct(s.metrics.holdout.meanConfidenceWhenCorrect)} / {pct(s.metrics.holdout.meanConfidenceWhenWrong)}</div><div className="kpi-sub">mean confidence on hold-out</div></div>
              </div>
              <p className="muted small">Cross-validation on synthetic data is high because the examples are generated from the same templates; it does not show real-world performance. The hold-out set is small and written by the developer, so treat it as a sanity check. Real accuracy has to be measured on your own labeled transactions.</p>
              <div className="table-wrap"><table>
                <thead><tr><th>Category</th><th className="r">Precision</th><th className="r">Recall</th><th className="r">F1</th><th className="r">Examples</th></tr></thead>
                <tbody>{s.metrics.holdout.perClass.map((c) => <tr key={c.label}><td>{c.label}</td><td className="r">{pct(c.precision)}</td><td className="r">{pct(c.recall)}</td><td className="r">{pct(c.f1)}</td><td className="r">{c.support}</td></tr>)}</tbody>
              </table></div>
            </section>
          )}
        </>
      )}
    </Async>
  );
}
