const fs = require('node:fs/promises');
const path = require('node:path');
const env = require('../config/env');

function requestLogger(req, res, next) {
  const start = Date.now();
  res.on('finish', () => {
    const durationMs = Date.now() - start;
    const timestamp = new Date().toISOString();
    const userTag = req.user ? `user=${req.user.id}(${req.user.role})` : 'user=anonymous';
    console.log(`[${timestamp}] ${req.method} ${req.originalUrl} ${res.statusCode} ${durationMs}ms ${userTag}`);
  });
  next();
}

async function logErrorToFile(err, req) {
  try {
    await fs.mkdir(env.logDir, { recursive: true });
    const logPath = path.join(env.logDir, 'error.log');
    const entry = [
      `[${new Date().toISOString()}]`,
      `${req.method} ${req.originalUrl}`,
      `status=${err.statusCode || 500}`,
      `message=${err.message}`,
      err.stack ? `stack=${err.stack.replace(/\s+/g, ' ')}` : '',
      '\n',
    ].join(' | ');
    await fs.appendFile(logPath, entry, 'utf8');
  } catch (logErr) {
    console.error('Failed to write error log:', logErr.message);
  }
}

module.exports = {
  requestLogger,
  logErrorToFile,
};
