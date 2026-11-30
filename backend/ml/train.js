// Trains the baseline model from the seed data and writes ml/baseline_model.json.   Usage: npm run ml:train
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serialize } from './classifier.js';
import { loadSeed, summarize, trainAndEvaluate } from './pipeline.js';

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), 'baseline_model.json');
const seed = loadSeed();
const model = trainAndEvaluate(seed, { source: 'synthetic seed data only', seedExamples: seed.length, feedbackExamples: 0 });
fs.writeFileSync(out, serialize(model));
console.log(`Trained on ${seed.length} examples, ${model.features.length} features -> ${out}`);
console.log(summarize(model));
