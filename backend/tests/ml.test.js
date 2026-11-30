import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.DB_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.ML_MODEL_PATH = path.join(os.tmpdir(), `smartspend-test-model-${process.pid}.json`);
const ml = await import('../services/mlService.js');
const { trainModel, serialize, predictProbs, deserialize } = await import('../ml/classifier.js');
const { loadSeed, loadHoldout } = await import('../ml/pipeline.js');
const { computeMetrics } = await import('../ml/evaluate.js');
const { previewCsv } = await import('../services/csvService.js');
const { db } = await import('../database.js');

test('baseline model loads from file and reports honest metadata', () => {
  const s = ml.status();
  assert.match(s.loadedFrom, /baseline/);
  assert.ok(s.trainingExamples > 1000);
  assert.match(s.note, /SYNTHETIC/);
});

test('predicts obvious categories', () => {
  const cases = [
    [{ merchant: 'Zomato', description: 'dinner order' }, 'Food'], [{ merchant: 'Uber', description: 'cab ride' }, 'Transport'],
    [{ merchant: 'Netflix', description: 'subscription' }, 'Entertainment'], [{ description: 'electricity bill' }, 'Bills'],
    [{ merchant: 'Apollo Pharmacy', description: 'medicines' }, 'Healthcare'], [{ merchant: 'Udemy', description: 'online course' }, 'Education'],
    [{ merchant: 'Amazon', description: 'online order' }, 'Shopping'], [{ merchant: 'IRCTC', description: 'train ticket' }, 'Travel'],
  ];
  for (const [input, expected] of cases) {
    const p = ml.predictCategory(input);
    assert.equal(p.category, expected, JSON.stringify(input));
    assert.ok(p.confidence > 0 && p.confidence <= 1);
    assert.equal(p.alternatives.length, 3);
    assert.ok(p.alternatives[0].confidence >= p.alternatives[1].confidence);
  }
});

test('probabilities sum to 1; unknown text is flagged low confidence', () => {
  const { probs } = predictProbs(ml.loadModel(), 'zomato dinner');
  assert.ok(Math.abs(probs.reduce((a, b) => a + b, 0) - 1) < 1e-9);
  assert.equal(ml.predictCategory({ description: 'qzxv' }).lowConfidence, true);
  assert.equal(ml.predictCategory({ description: '   ' }), null);
});

test('training is reproducible: same data and seed give an identical model', () => {
  const seed = loadSeed().slice(0, 400);
  assert.equal(serialize(trainModel(seed)), serialize(trainModel(seed)));
});

test('serialization round-trip keeps predictions', () => {
  const m = deserialize(serialize(ml.loadModel()));
  assert.equal(predictProbs(m, 'swiggy lunch').probs.length, 9);
});

test('hold-out evaluation runs and beats chance by a wide margin (not a real-world accuracy claim)', () => {
  const m = computeMetrics(loadHoldout(), ml.loadModel());
  assert.equal(m.n, 72);
  assert.ok(m.accuracy > 0.6, `hold-out accuracy was ${m.accuracy}`); // chance is ~11%
  assert.ok(m.meanConfidenceWhenCorrect > m.meanConfidenceWhenWrong);
});

test('user feedback is stored and changes the retrained model', () => {
  const before = ml.predictCategory({ merchant: 'Zyphora Mart' });
  assert.notEqual(before.category, 'Education');
  assert.throws(() => ml.saveFeedback({ merchant: 'X', finalCategory: 'Nope' }), /finalCategory/);
  for (let i = 0; i < 4; i++) ml.saveFeedback({ merchant: 'Zyphora Mart', description: 'books', predictedCategory: before.category, predictedConfidence: before.confidence, finalCategory: 'Education' });
  assert.equal(ml.status().feedback.corrections, 4);
  const s = ml.retrain({ includeTransactions: false });
  assert.equal(s.feedbackExamplesUsed, 4);
  assert.match(s.loadedFrom, /retrained/);
  assert.equal(ml.predictCategory({ merchant: 'Zyphora Mart' }).category, 'Education');
  assert.ok(fs.existsSync(process.env.ML_MODEL_PATH));
  assert.match(ml.resetToBaseline().loadedFrom, /baseline/);
  assert.ok(!fs.existsSync(process.env.ML_MODEL_PATH));
});

test('CSV rows without a category get an ML suggestion; rows with a category keep it', () => {
  const csv = 'Date,Type,Category,Description,Merchant,Payment Method,Amount (INR),Notes\n2026-01-05,expense,,Dinner,Zomato,UPI,350,\n2026-01-06,expense,Shopping,Gift,Someone,UPI,100,\n';
  const { rows } = previewCsv(csv);
  assert.equal(rows[0].data.category, 'Food');
  assert.match(rows[0].display.categorySource, /^ml/);
  assert.equal(rows[1].data.category, 'Shopping');
  assert.equal(rows[1].display.categorySource, 'file');
  db.close;
});
