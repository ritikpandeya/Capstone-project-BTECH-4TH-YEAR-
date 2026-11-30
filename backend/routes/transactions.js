import { Router } from 'express';
import * as svc from '../services/transactionService.js';
import { toCsv } from '../services/csvService.js';
import { ApiError } from '../utils/errors.js';
import { parseId, validateTransaction } from '../utils/validate.js';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, PAYMENT_METHODS, TYPES } from '../utils/constants.js';

const r = Router();

r.get('/meta', (req, res) =>
  res.json({ types: TYPES, expenseCategories: EXPENSE_CATEGORIES, incomeCategories: INCOME_CATEGORIES, paymentMethods: PAYMENT_METHODS }));

r.get('/export', (req, res) => {
  const items = svc.listAll(req.query);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="smartspend-transactions.csv"');
  res.send('\ufeff' + toCsv(items));
});

r.get('/', (req, res) => res.json(svc.list(req.query)));

r.get('/:id', (req, res) => {
  const t = svc.getById(parseId(req.params.id));
  if (!t) throw new ApiError(404, 'Transaction not found');
  res.json(t);
});

r.post('/', (req, res) => res.status(201).json(svc.create(validateTransaction(req.body))));

r.put('/:id', (req, res) => {
  const t = svc.update(parseId(req.params.id), validateTransaction(req.body));
  if (!t) throw new ApiError(404, 'Transaction not found');
  res.json(t);
});

r.delete('/:id', (req, res) => {
  if (!svc.remove(parseId(req.params.id))) throw new ApiError(404, 'Transaction not found');
  res.json({ success: true });
});

export default r;
