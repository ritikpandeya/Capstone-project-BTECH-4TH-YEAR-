import { Router } from 'express';
import * as svc from '../services/budgetService.js';
import { ApiError } from '../utils/errors.js';
import { currentMonth, isValidMonth } from '../utils/dates.js';
import { parseId, validateBudget } from '../utils/validate.js';

const r = Router();

r.get('/', (req, res) => {
  const month = req.query.month || currentMonth();
  if (!isValidMonth(month)) throw new ApiError(400, 'month must be YYYY-MM');
  res.json({ month, budgets: svc.list(month) });
});

r.get('/history', (req, res) => res.json({ budgets: svc.history() }));

r.post('/', (req, res) => res.status(201).json(svc.create(validateBudget(req.body))));

r.put('/:id', (req, res) => {
  const b = svc.update(parseId(req.params.id), validateBudget(req.body));
  if (!b) throw new ApiError(404, 'Budget not found');
  res.json(b);
});

r.delete('/:id', (req, res) => {
  if (!svc.remove(parseId(req.params.id))) throw new ApiError(404, 'Budget not found');
  res.json({ success: true });
});

export default r;
