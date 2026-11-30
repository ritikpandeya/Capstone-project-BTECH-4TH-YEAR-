import { Router } from 'express';
import { login } from '../services/authService.js';

const r = Router();

r.post('/login', (req, res) => {
  const { username, password } = req.body || {};

  if (typeof username !== 'string' || typeof password !== 'string' ||
      !username || !password || username.length > 100 || password.length > 200) {
    return res.status(400).json({ error: 'Please enter a valid username and password.' });
  }

  const result = login(username, password, req.ip);

  if (!result.ok) {
    return res.status(result.status).json({ error: result.error });
  }

  res.json({ token: result.token, expiresIn: 43200 });
});

export default r;
