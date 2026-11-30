import { useEffect, useState } from 'react';
import { api } from '../api.js';

// Asks the backend ML model for a category prediction (debounced while the user types)
export function useMlPrediction(description, merchant, enabled = true) {
  const [p, setP] = useState(null);
  useEffect(() => {
    if (!enabled || (!description.trim() && !merchant.trim())) { setP(null); return; }
    let live = true;
    const t = setTimeout(() => {
      api.ml.predict(description, merchant).then((r) => live && setP(r.prediction)).catch(() => live && setP(null));
    }, 450);
    return () => { live = false; clearTimeout(t); };
  }, [description, merchant, enabled]);
  return p;
}

export function MlChip({ prediction, current, onUse }) {
  if (!prediction) return null;
  const pct = Math.round(prediction.confidence * 100);
  return (
    <div className={`ml-chip ${prediction.lowConfidence ? 'low' : ''}`}>
      <span className="tag blue">ML prediction</span>
      <b>{prediction.category}</b> · {pct}% confidence
      {prediction.lowConfidence && <span className="muted"> — low confidence, please check</span>}
      {onUse && current !== prediction.category && <button type="button" className="btn ghost sm" onClick={() => onUse(prediction.category)}>Use this</button>}
      <small className="muted">Others: {prediction.alternatives.slice(1).map((a) => `${a.category} ${Math.round(a.confidence * 100)}%`).join(', ')}</small>
    </div>
  );
}

// Sends the user's final choice back so the model can learn from it later (fire-and-forget)
export function sendFeedback({ description, merchant, prediction, finalCategory }) {
  if (!prediction || !finalCategory) return Promise.resolve(false);
  return api.ml.feedback({ description, merchant, predictedCategory: prediction.category, predictedConfidence: prediction.confidence, finalCategory })
    .then(() => prediction.category !== finalCategory).catch(() => false);
}
