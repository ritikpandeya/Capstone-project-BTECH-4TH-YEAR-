// Multinomial logistic (softmax) regression on TF-IDF features, trained with seeded SGD.
// Deterministic: the same data + seed always produces the same model.
import { featurize } from './features.js';
import { EXPENSE_CATEGORIES } from '../utils/constants.js';

export const LABELS = EXPENSE_CATEGORIES;
export const FORMAT = 'smartspend-softmax-tfidf-v1';

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function vectorize(counts, index, idf) {
  const idx = [];
  const val = [];
  let norm = 0;
  for (const [feat, c] of counts) {
    const j = index.get(feat);
    if (j === undefined) continue;
    const v = (1 + Math.log(c)) * idf[j];
    idx.push(j); val.push(v); norm += v * v;
  }
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < val.length; i++) val[i] /= norm;
  return { idx, val };
}

function softmax(z) {
  const m = Math.max(...z);
  const e = z.map((x) => Math.exp(x - m));
  const s = e.reduce((a, b) => a + b, 0);
  return e.map((x) => x / s);
}

export function trainModel(examples, { epochs = 30, lr = 0.8, l2 = 1e-5, seed = 42, labels = LABELS } = {}) {
  const docs = examples.map((e) => ({ f: featurize(e.text), y: labels.indexOf(e.label) })).filter((d) => d.y >= 0 && d.f.size > 0);
  if (docs.length < 2) throw new Error('Not enough labeled examples to train.');
  const df = new Map();
  docs.forEach((d) => { for (const k of d.f.keys()) df.set(k, (df.get(k) || 0) + 1); });
  const features = [...df.keys()].sort();
  const index = new Map(features.map((k, i) => [k, i]));
  const N = docs.length;
  const idf = features.map((k) => Math.log((1 + N) / (1 + df.get(k))) + 1);
  const X = docs.map((d) => vectorize(d.f, index, idf));
  const K = labels.length;
  const V = features.length;
  const W = labels.map(() => new Float64Array(V));
  const b = new Float64Array(K);
  const rand = mulberry32(seed);
  const order = X.map((_, i) => i);

  for (let ep = 0; ep < epochs; ep++) {
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    const eta = lr / (1 + 0.05 * ep);
    for (const di of order) {
      const { idx, val } = X[di];
      const z = new Array(K);
      for (let k = 0; k < K; k++) { let s = b[k]; for (let t = 0; t < idx.length; t++) s += W[k][idx[t]] * val[t]; z[k] = s; }
      const p = softmax(z);
      for (let k = 0; k < K; k++) {
        const g = p[k] - (k === docs[di].y ? 1 : 0);
        if (Math.abs(g) < 1e-7) continue;
        for (let t = 0; t < idx.length; t++) W[k][idx[t]] -= eta * (g * val[t] + l2 * W[k][idx[t]]);
        b[k] -= eta * g;
      }
    }
  }
  return { format: FORMAT, labels, features, index, idf, W, b, meta: {} };
}

export function predictProbs(model, text) {
  const { idx, val } = vectorize(featurize(text), model.index, model.idf);
  const K = model.labels.length;
  const z = new Array(K);
  for (let k = 0; k < K; k++) { let s = model.b[k]; for (let t = 0; t < idx.length; t++) s += model.W[k][idx[t]] * val[t]; z[k] = s; }
  return { probs: softmax(z), known: idx.length > 0 };
}

export function predict(model, text) {
  const { probs, known } = predictProbs(model, text);
  const ranked = model.labels.map((label, i) => ({ category: label, confidence: probs[i] })).sort((a, b) => b.confidence - a.confidence);
  return { category: ranked[0].category, confidence: ranked[0].confidence, alternatives: ranked.slice(0, 3), knownTokens: known };
}

const r4 = (x) => Math.round(x * 1e4) / 1e4;
export function serialize(model) {
  return JSON.stringify({
    format: model.format, labels: model.labels, features: model.features, idf: model.idf.map(r4),
    weights: model.W.map((row) => Array.from(row, r4)), bias: Array.from(model.b, r4), meta: model.meta,
  });
}

export function deserialize(json) {
  const o = typeof json === 'string' ? JSON.parse(json) : json;
  if (o.format !== FORMAT || !Array.isArray(o.features) || !Array.isArray(o.weights)) throw new Error('Unsupported model file');
  return {
    format: o.format, labels: o.labels, features: o.features, index: new Map(o.features.map((k, i) => [k, i])),
    idf: o.idf, W: o.weights.map((r) => Float64Array.from(r)), b: Float64Array.from(o.bias), meta: o.meta || {},
  };
}
