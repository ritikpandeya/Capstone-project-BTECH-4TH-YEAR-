import { Router } from 'express';
import * as gmail from '../services/gmailService.js';

const r = Router();

r.get('/status', (req, res) => res.json(gmail.status()));
r.get('/auth-url', (req, res) => res.json(gmail.startAuth()));

// Google redirects the browser here. The one-time code is never logged and never shown to the frontend.
r.get('/callback', async (req, res) => {
  const base = gmail.config().frontendUrl;
  try {
    await gmail.handleCallback({ code: req.query.code, state: req.query.state, error: req.query.error });
    res.redirect(`${base}/?gmail=connected#gmail`);
  } catch (e) {
    res.redirect(`${base}/?gmail=error&reason=${encodeURIComponent(e.details?.code || 'error')}#gmail`);
  }
});

r.post('/disconnect', async (req, res) => res.json(await gmail.disconnect()));
r.post('/scan', async (req, res) => res.json(await gmail.scan(req.body || {})));
r.post('/import', (req, res) => res.status(201).json(gmail.importItems(req.body?.items)));

export default r;
