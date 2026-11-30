import { Router } from 'express';
import { exportAll, restore } from '../services/backupService.js';
import { clearAll, clearDemo, resetDemo } from '../services/seedService.js';
import { ApiError } from '../utils/errors.js';

const r = Router();
const needConfirm = (req) => {
  if (req.body?.confirm !== true) throw new ApiError(400, 'This action needs explicit confirmation ({"confirm": true}).');
};

r.get('/backup', (req, res) => {
  res.setHeader('Content-Disposition', 'attachment; filename="smartspend-backup.json"');
  res.json(exportAll());
});

r.post('/restore', (req, res) => {
  needConfirm(req);
  res.json({ restored: restore(req.body.backup) });
});

r.post('/demo/reset', (req, res) => { needConfirm(req); res.json({ seeded: resetDemo() }); });
r.post('/demo/clear', (req, res) => { needConfirm(req); res.json({ removed: clearDemo() }); });
r.post('/clear-all', (req, res) => { needConfirm(req); clearAll(); res.json({ success: true }); });

export default r;
