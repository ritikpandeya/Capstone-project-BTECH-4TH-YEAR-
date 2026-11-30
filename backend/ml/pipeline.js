// Shared training + evaluation pipeline used by the CLI scripts and by the server's "Retrain" button.
import { LABELS, predict, trainModel } from './classifier.js';
import { computeMetrics, crossValidate } from './evaluate.js';
import { HOLDOUT_PATH, SEED_PATH, loadTsv } from './dataset.js';

export const NOTE =
  'The seed training data is SYNTHETIC (generated from merchant and phrase lists). Scores on it, and on the small hand-written hold-out set, ' +
  'show that the pipeline works; they do NOT prove accuracy on real bank transactions. Accuracy on real data must be measured with your own labeled transactions.';

export const loadSeed = () => loadTsv(SEED_PATH);
export const loadHoldout = () => loadTsv(HOLDOUT_PATH);

// examples: [{text,label}]. extra describes where the examples came from.
export function trainAndEvaluate(examples, extra = {}, { cv = true } = {}) {
  const model = trainModel(examples);
  const holdout = loadHoldout();
  const metrics = {
    holdout: computeMetrics(holdout, model),
    crossValidation: cv ? crossValidate(examples, { k: 5 }) : null,
  };
  model.meta = {
    algorithm: 'Multinomial logistic regression (softmax) on TF-IDF word, bigram and character n-gram features',
    trainedAt: new Date().toISOString(),
    trainingExamples: examples.length,
    featureCount: model.features.length,
    labels: LABELS,
    ...extra,
    metrics,
    note: NOTE,
  };
  return model;
}

export const summarize = (m) => ({
  holdoutAccuracy: m.meta.metrics.holdout.accuracy,
  holdoutMacroF1: m.meta.metrics.holdout.macroF1,
  cvAccuracy: m.meta.metrics.crossValidation?.accuracy ?? null,
  cvMacroF1: m.meta.metrics.crossValidation?.macroF1 ?? null,
});

export { predict };
