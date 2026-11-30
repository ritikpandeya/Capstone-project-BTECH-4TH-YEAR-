import { Router } from 'express';
import { getInsights } from '../services/insightsService.js';

const r = Router();
r.get('/', (req, res) => res.json(getInsights(req.query.month)));
export default r;
