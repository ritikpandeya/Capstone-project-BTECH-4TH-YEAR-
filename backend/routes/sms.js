import os from 'node:os';
import { Router } from 'express';
import * as sms from '../services/smsService.js';

const r = Router();

// ---- Called by the Android companion app ----
r.post('/pair', (req, res) => res.status(201).json(sms.pairDevice(req.body || {}, req.ip)));
r.get('/ping', (req, res) => { const d = sms.authDevice(req.headers.authorization); res.json({ ok: true, device: d.name }); });
r.post('/ingest', (req, res) => res.json(sms.ingest(sms.authDevice(req.headers.authorization), req.body?.messages)));

// ---- Called by the web app (localhost only, see server.js) ----
r.post('/pairing-code', (req, res) => {
  const lan = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
  res.status(201).json({ ...sms.createPairingCode(), lanAddresses: lan, port: Number(process.env.PORT) || 4000 });
});
r.get('/devices', (req, res) => res.json({ devices: sms.listDevices() }));
r.delete('/devices/:id', (req, res) => { sms.revokeDevice(Number(req.params.id)); res.json({ success: true }); });
r.get('/inbox', (req, res) => res.json({ items: sms.listInbox(req.query.status) }));
r.post('/inbox/confirm', (req, res) => res.json(sms.confirmItems(req.body?.items)));
r.post('/inbox/dismiss', (req, res) => res.json(sms.dismiss(req.body?.ids)));

export default r;
