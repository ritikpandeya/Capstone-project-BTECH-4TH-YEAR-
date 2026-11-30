import { Router } from 'express';
import * as ml from '../services/mlService.js';
import { ApiError } from '../utils/errors.js';

const r = Router();

r.get('/status', (req, res) => res.json(ml.status()));

r.post('/predict', (req, res) => {
  const { description = '', merchant = '' } = req.body || {};
  if (typeof description !== 'string' || typeof merchant !== 'string') throw new ApiError(400, 'description and merchant must be text.');
  res.json({ prediction: ml.predictCategory({ description, merchant }), model: 'softmax-regression-tfidf' });
});

// Called when the user saves a transaction after seeing a prediction (accepted or corrected)
r.post('/feedback', (req, res) => {
  ml.saveFeedback(req.body || {});
  res.status(201).json({ saved: true });
});

r.post('/retrain', (req, res) => res.json(ml.retrain({ includeTransactions: req.body?.includeTransactions !== false })));
r.post('/reset', (req, res) => res.json(ml.resetToBaseline()));

export default r;
