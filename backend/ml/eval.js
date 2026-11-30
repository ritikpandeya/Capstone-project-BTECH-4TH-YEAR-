// Prints a full evaluation report (cross-validation + hold-out) and saves it to ml/reports/latest-eval.json.   Usage: npm run ml:eval
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LABELS } from './classifier.js';
import { NOTE, loadSeed, trainAndEvaluate } from './pipeline.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
const seed = loadSeed();
const model = trainAndEvaluate(seed, { source: 'synthetic seed data only' });
const { holdout, crossValidation } = model.meta.metrics;
const pct = (x) => (x * 100).toFixed(1) + '%';

for (const [name, m] of [['5-fold cross-validation on synthetic seed data', crossValidation], ['Hand-written hold-out set (73 rows)', holdout]]) {
  console.log(`\n=== ${name} ===\nexamples ${m.n} | accuracy ${pct(m.accuracy)} | macro-F1 ${pct(m.macroF1)}`);
  console.log(`mean confidence when correct ${pct(m.meanConfidenceWhenCorrect)} | when wrong ${m.meanConfidenceWhenWrong === null ? 'n/a' : pct(m.meanConfidenceWhenWrong)}`);
  console.table(m.perClass.map((c) => ({ category: c.label, precision: pct(c.precision), recall: pct(c.recall), f1: pct(c.f1), support: c.support })));
}
console.log('\nConfusion matrix (hold-out; rows = true, columns = predicted), order:', LABELS.join(', '));
holdout.confusion.forEach((r, i) => console.log(LABELS[i].padEnd(14), r.join(' ')));
console.log('\nNOTE:', NOTE);

fs.writeFileSync(path.join(dir, 'reports', 'latest-eval.json'), JSON.stringify({ generatedAt: new Date().toISOString(), seedExamples: seed.length, metrics: model.meta.metrics, note: NOTE }, null, 2));
