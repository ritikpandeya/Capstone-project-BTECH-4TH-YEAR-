// Server-side wrapper around the ML category classifier: loading, predicting, feedback, retraining.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from '../database.js';
import { ApiError } from '../utils/errors.js';
import { EXPENSE_CATEGORIES } from '../utils/constants.js';
import { deserialize, predict, serialize } from '../ml/classifier.js';
import { joinText, normalize } from '../ml/features.js';
import { NOTE, loadSeed, summarize, trainAndEvaluate } from '../ml/pipeline.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
const BASELINE = path.resolve(dir, '../ml/baseline_model.json');
const USER_MODEL = path.resolve(dir, '..', process.env.ML_MODEL_PATH || 'data/ml_model.json');
export const LOW_CONFIDENCE = 0.5;
const FEEDBACK_WEIGHT = 3; // each user correction counts 3x so a few corrections visibly matter

let model = null;

export function loadModel() {
  if (model) return model;
  for (const [file, label] of [[USER_MODEL, 'retrained on your data'], [BASELINE, 'baseline (synthetic seed data)']]) {
    try {
      if (fs.existsSync(file)) { model = deserialize(fs.readFileSync(file, 'utf8')); model.meta.loadedFrom = label; return model; }
    } catch { console.warn('ML model file could not be read, ignoring:', path.basename(file)); }
  }
  model = trainAndEvaluate(loadSeed(), { source: 'synthetic seed data only' }, { cv: false });
  model.meta.loadedFrom = 'trained at startup (no model file found)';
  return model;
}

export function predictCategory({ description = '', merchant = '' } = {}) {
  const text = joinText(String(merchant).slice(0, 200), String(description).slice(0, 200));
  if (!normalize(text)) return null;
  const p = predict(loadModel(), text);
  const r3 = (x) => Math.round(x * 1000) / 1000;
  return {
    category: p.category, confidence: r3(p.confidence),
    alternatives: p.alternatives.map((a) => ({ category: a.category, confidence: r3(a.confidence) })),
    lowConfidence: p.confidence < LOW_CONFIDENCE || !p.knownTokens,
    knownWords: p.knownTokens,
  };
}

export function saveFeedback({ description = '', merchant = '', predictedCategory = null, predictedConfidence = null, finalCategory }) {
  if (!EXPENSE_CATEGORIES.includes(finalCategory)) throw new ApiError(400, `finalCategory must be one of: ${EXPENSE_CATEGORIES.join(', ')}`);
  const d = String(description).trim().slice(0, 200), m = String(merchant).trim().slice(0, 200);
  if (!normalize(joinText(m, d))) throw new ApiError(400, 'Provide a description or merchant.');
  db.prepare('INSERT INTO ml_feedback (merchant, description, predicted_category, predicted_confidence, final_category, was_correction) VALUES (?, ?, ?, ?, ?, ?)')
    .run(m, d, predictedCategory, predictedConfidence, finalCategory, predictedCategory && predictedCategory !== finalCategory ? 1 : 0);
}

const feedbackRows = () => db.prepare('SELECT merchant, description, final_category AS label FROM ml_feedback').all();
const userTransactionRows = () =>
  db.prepare("SELECT merchant, description, category AS label FROM transactions WHERE source = 'manual' AND type != 'income'").all();

export function retrain({ includeTransactions = true } = {}) {
  const seed = loadSeed();
  const fb = feedbackRows();
  const tx = includeTransactions ? userTransactionRows() : [];
  const seen = new Set();
  const user = [];
  for (const r of [...fb.map((x) => ({ ...x, w: FEEDBACK_WEIGHT })), ...tx.map((x) => ({ ...x, w: 1 }))]) {
    const text = joinText(r.merchant, r.description);
    const key = text.toLowerCase() + '|' + r.label;
    if (!EXPENSE_CATEGORIES.includes(r.label) || !normalize(text) || seen.has(key)) continue;
    seen.add(key);
    for (let i = 0; i < r.w; i++) user.push({ text, label: r.label });
  }
  const examples = [...seed, ...user];
  model = trainAndEvaluate(examples, {
    source: 'synthetic seed data + your feedback', seedExamples: seed.length, feedbackExamples: fb.length, transactionExamples: tx.length, retrained: true,
  });
  model.meta.loadedFrom = 'retrained on your data';
  fs.mkdirSync(path.dirname(USER_MODEL), { recursive: true });
  fs.writeFileSync(USER_MODEL, serialize(model));
  return status();
}

export function resetToBaseline() {
  if (fs.existsSync(USER_MODEL)) fs.unlinkSync(USER_MODEL);
  model = null;
  return status();
}

export function status() {
  const m = loadModel();
  const counts = db.prepare('SELECT COUNT(*) AS total, COALESCE(SUM(was_correction),0) AS corrections FROM ml_feedback').get();
  const meta = m.meta;
  return {
    trained: true, loadedFrom: meta.loadedFrom, algorithm: meta.algorithm, trainedAt: meta.trainedAt, labels: m.labels,
    trainingExamples: meta.trainingExamples, featureCount: m.features.length, seedExamples: meta.seedExamples ?? meta.trainingExamples,
    feedbackExamplesUsed: meta.feedbackExamples ?? 0, transactionExamplesUsed: meta.transactionExamples ?? 0,
    feedback: { total: counts.total, corrections: counts.corrections },
    lowConfidenceThreshold: LOW_CONFIDENCE,
    metrics: meta.metrics ? {
      ...summarize(m),
      holdout: { n: meta.metrics.holdout.n, accuracy: meta.metrics.holdout.accuracy, macroF1: meta.metrics.holdout.macroF1, perClass: meta.metrics.holdout.perClass, meanConfidenceWhenCorrect: meta.metrics.holdout.meanConfidenceWhenCorrect, meanConfidenceWhenWrong: meta.metrics.holdout.meanConfidenceWhenWrong },
    } : null,
    note: NOTE,
  };
}
