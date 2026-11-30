import { Router } from 'express';
import { categories, monthly } from '../services/reportService.js';

const r = Router();
r.get('/monthly', (req, res) => res.json(monthly(req.query.months, req.query.endMonth || undefined)));
r.get('/categories', (req, res) => res.json(categories(req.query.from, req.query.to)));
export default r;
