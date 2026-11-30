// Text -> feature counts for the category classifier. Pure JavaScript, no dependencies.
const STOP = new Set(['upi', 'pos', 'ref', 'txn', 'to', 'the', 'of', 'at', 'a', 'and', 'for', 'in', 'on', 'via', 'ltd', 'pvt']);

export function normalize(text) {
  return String(text || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
}

export function tokenize(text) {
  return normalize(text).split(' ').filter((w) => w.length >= 2 && !STOP.has(w) && !/^\d+$/.test(w));
}

// Features: words, word bigrams, and character 3-5 grams inside words (helps with typos and merchant variants).
export function featurize(text) {
  const words = tokenize(text);
  const f = new Map();
  const add = (k) => f.set(k, (f.get(k) || 0) + 1);
  words.forEach((w, i) => {
    add('w:' + w);
    if (i > 0) add('b:' + words[i - 1] + '_' + w);
    if (w.length >= 3) {
      const p = `<${w}>`;
      for (let n = 3; n <= 5; n++) for (let j = 0; j + n <= p.length; j++) add('c:' + p.slice(j, j + n));
    }
  });
  return f;
}

export const joinText = (merchant, description) => [merchant, description].filter(Boolean).join(' ');
