// Evaluation helpers: stratified k-fold cross-validation, accuracy, per-class precision/recall/F1, confusion matrix.
import { LABELS, predict, trainModel } from './classifier.js';

export function computeMetrics(rows, model, labels = LABELS, lookup = null) {
  const K = labels.length;
  const conf = Array.from({ length: K }, () => new Array(K).fill(0));
  let correct = 0, cc = 0, cw = 0, nc = 0, nw = 0;
  for (const r of rows) {
    const p = lookup ? lookup.get(r) : predict(model, r.text);
    const t = labels.indexOf(r.label), q = labels.indexOf(p.category);
    conf[t][q]++;
    if (t === q) { correct++; cc += p.confidence; nc++; } else { cw += p.confidence; nw++; }
  }
  const perClass = labels.map((label, k) => {
    const tp = conf[k][k];
    const fp = conf.reduce((a, row, i) => a + (i === k ? 0 : row[k]), 0);
    const fn = conf[k].reduce((a, v, i) => a + (i === k ? 0 : v), 0);
    const precision = tp + fp ? tp / (tp + fp) : 0, recall = tp + fn ? tp / (tp + fn) : 0;
    return { label, precision, recall, f1: precision + recall ? (2 * precision * recall) / (precision + recall) : 0, support: tp + fn };
  });
  const present = perClass.filter((c) => c.support > 0);
  return {
    n: rows.length, accuracy: rows.length ? correct / rows.length : 0,
    macroF1: present.length ? present.reduce((a, c) => a + c.f1, 0) / present.length : 0,
    perClass, labels, confusion: conf,
    meanConfidenceWhenCorrect: nc ? cc / nc : null, meanConfidenceWhenWrong: nw ? cw / nw : null,
  };
}

function shuffle(a, seed) {
  let s = seed >>> 0;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export function crossValidate(rows, { k = 5, seed = 7, ...opts } = {}) {
  const byLabel = {};
  rows.forEach((r) => (byLabel[r.label] ||= []).push(r));
  const folds = Array.from({ length: k }, () => []);
  Object.values(byLabel).forEach((list) => shuffle([...list], seed).forEach((r, i) => folds[i % k].push(r)));
  const heldOut = [];
  const preds = [];
  folds.forEach((test, i) => {
    const train = folds.flatMap((f, j) => (j === i ? [] : f));
    const model = trainModel(train, opts);
    test.forEach((r) => preds.push({ r, p: predict(model, r.text) }));
    heldOut.push(...test);
  });
  const lookup = new Map(preds.map((x) => [x.r, x.p]));
  return computeMetrics(heldOut, null, LABELS, lookup);
}
