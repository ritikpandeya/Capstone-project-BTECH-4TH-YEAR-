import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { joinText } from './features.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
export const SEED_PATH = path.join(dir, 'data', 'seed_training.tsv');
export const HOLDOUT_PATH = path.join(dir, 'data', 'holdout.tsv');

// TSV columns: category <TAB> merchant <TAB> description
export function loadTsv(file) {
  return fs.readFileSync(file, 'utf8').split(/\r?\n/).slice(1).filter(Boolean).map((line) => {
    const [label, merchant = '', description = ''] = line.split('\t');
    return { label, merchant, description, text: joinText(merchant, description) };
  });
}
