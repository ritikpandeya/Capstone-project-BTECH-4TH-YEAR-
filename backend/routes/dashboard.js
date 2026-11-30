import { Router } from 'express';
import { summary } from '../services/dashboardService.js';

const r = Router();
r.get('/summary', (req, res) => res.json(summary(req.query)));
export default r;
