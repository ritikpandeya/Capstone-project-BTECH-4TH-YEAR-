import { Router } from 'express';
import { parseAlert, hashText } from '../services/alertParserService.js';
import { previewCsv } from '../services/csvService.js';
import { create, hashExists, insertMany } from '../services/transactionService.js';
import { createImported, refExists, refKeyOf } from '../services/refService.js';
import { predictCategory } from '../services/mlService.js';
import { ApiError } from '../utils/errors.js';
import { checkTransaction } from '../utils/validate.js';

const r = Router();

function alertText(body) {
  const text = body?.text;
  if (typeof text !== 'string' || !text.trim()) throw new ApiError(400, 'Paste an alert message first.');
  if (text.length > 2000) throw new ApiError(400, 'The message is too long (max 2000 characters).');
  return text;
}

// Step 1: parse only. Nothing is saved.
r.post('/alert/preview', (req, res) => {
  const p = parseAlert(alertText(req.body));
  if (!p.ok) throw new ApiError(422, p.error);
  // ML category prediction (kept separate from the keyword rule so the UI can show both)
  const ruleCategory = p.data.category;
  const ml = p.data.type === 'income' ? null : predictCategory({ merchant: p.data.merchant, description: p.data.merchant ? '' : text });
  if (ml && !ml.lowConfidence) p.data.category = ml.category;
  const duplicate = hashExists(p.importHash) || refExists(refKeyOf(p.reference));
  res.json({ ...p, ruleCategory, ml, duplicate });
});

// Step 2: save the (possibly corrected) values after the user confirms.
r.post('/alert/confirm', (req, res) => {
  const text = alertText(req.body);
  const hash = hashText(text);
  const ref = typeof req.body.reference === 'string' && /^[A-Za-z0-9]{6,24}$/.test(req.body.reference) ? req.body.reference : null;
  if (hashExists(hash)) throw new ApiError(409, 'This alert message was already imported.');
  if (refExists(refKeyOf(ref))) throw new ApiError(409, 'A transaction with this reference number was already imported.');
  const { ok, data, errors } = checkTransaction(req.body.transaction);
  if (!ok) throw new ApiError(400, 'Validation failed', errors);
  res.status(201).json(createImported(data, { source: 'alert', importHash: hash, refKey: refKeyOf(ref), channel: 'manual-alert' }));
});

r.post('/csv/preview', (req, res) => res.json(previewCsv(req.body?.csv)));

// The server re-validates the CSV itself; it does not trust client-side previews.
r.post('/csv/confirm', (req, res) => {
  const { rows, summary } = previewCsv(req.body?.csv);
  const items = rows.filter((x) => x.valid && !x.duplicate).map((x) => ({ data: x.data, importHash: x.importHash }));
  const result = insertMany(items, 'csv');
  res.status(201).json({ ...result, invalid: summary.invalid, duplicates: summary.duplicates });
});

export default r;
