export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const notFoundHandler = (req, res) =>
  res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` });

// Centralized error handler: every error leaves the API as JSON { error, details? }
export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  if (err instanceof ApiError) return res.status(err.status).json({ error: err.message, details: err.details });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body is not valid JSON' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request body is too large' });
  if (err.code && String(err.code).startsWith('SQLITE_CONSTRAINT'))
    return res.status(409).json({ error: 'This record conflicts with existing data (duplicate or invalid value).' });
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
}
