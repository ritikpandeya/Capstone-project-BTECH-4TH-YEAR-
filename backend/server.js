// Express entry point. Run with: npm run dev   (or: npm start)
import 'dotenv/config';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express from 'express';
import cors from 'cors';

import { db } from './database.js';
import { seedIfFirstRun } from './services/seedService.js';
import transactionsRouter from './routes/transactions.js';
import budgetsRouter from './routes/budgets.js';
import dashboardRouter from './routes/dashboard.js';
import reportsRouter from './routes/reports.js';
import insightsRouter from './routes/insights.js';
import importerRouter from './routes/importer.js';
import dataRouter from './routes/data.js';
import mlRouter from './routes/ml.js';
import gmailRouter from './routes/gmail.js';
import smsRouter from './routes/sms.js';
import { loadModel } from './services/mlService.js';
import { notFoundHandler, errorHandler } from './utils/errors.js';

export const app = express();

const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173,http://127.0.0.1:5173')
  .split(',').map((s) => s.trim()).filter(Boolean);

app.use(cors({ origin: allowedOrigins }));

// When HOST=0.0.0.0 (needed only for the Android SMS companion), requests from other devices may reach ONLY the
// phone endpoints. Every other route stays localhost-only. Requests via a proxy/tunnel (X-Forwarded-For) count as remote.
const REMOTE_OK = ['/api/health', '/api/sms/pair', '/api/sms/ping', '/api/sms/ingest'];
const isLoopback = (a = '') => a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
app.use((req, res, next) => {
  const remote = !isLoopback(req.socket.remoteAddress) || !!req.headers['x-forwarded-for'] || !!req.headers.forwarded;
  if (remote && !REMOTE_OK.includes(req.path)) return res.status(403).json({ error: 'This endpoint is only available from the computer running SmartSpend.' });
  next();
});
app.use(express.json({ limit: '5mb' }));

app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    if (process.env.NODE_ENV !== 'test') console.log(`${req.method} ${req.path} ${res.statusCode} ${Date.now() - start}ms`); // path only: never log query strings (OAuth codes)
  });
  next();
});

app.get('/api/health', (req, res) => {
  try {
    db.prepare('SELECT 1').get();
    res.json({ status: 'ok', service: 'smartspend-backend', database: 'connected', time: new Date().toISOString() });
  } catch {
    res.status(503).json({ status: 'error', database: 'unavailable' });
  }
});

app.use('/api/transactions', transactionsRouter);
app.use('/api/budgets', budgetsRouter);
app.use('/api/dashboard', dashboardRouter);
app.use('/api/reports', reportsRouter);
app.use('/api/insights', insightsRouter);
app.use('/api/import', importerRouter);
app.use('/api/data', dataRouter);
app.use('/api/ml', mlRouter);
app.use('/api/gmail', gmailRouter);
app.use('/api/sms', smsRouter);

app.use(notFoundHandler);
app.use(errorHandler);

export function startServer(port = Number(process.env.PORT) || 4000, host = process.env.HOST || '127.0.0.1') {
  if (process.env.AUTO_SEED !== 'false') seedIfFirstRun();
  const ml = loadModel();

  const server = app.listen(port, host, () => {
    console.log(`SmartSpend API running at http://localhost:${server.address().port} (listening on ${host})`);
    console.log(`ML category model: ${ml.meta.loadedFrom}, ${ml.meta.trainingExamples} training examples`);
    if (host !== '127.0.0.1' && host !== 'localhost') console.log('NOTE: HOST allows other devices to connect. Only the phone SMS endpoints are reachable remotely.');
  });
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${port} is already in use. Stop the other program or change PORT in backend/.env.`);
      process.exit(1);
    }
    throw err;
  });
  const shutdown = () => server.close(() => { db.close(); process.exit(0); });
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  return server;
}

// Start listening only when run directly (not when imported by tests)
const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) startServer();
