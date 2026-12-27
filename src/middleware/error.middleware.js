const AppError = require('../utils/AppError');
const { sendError } = require('../utils/response');
const { logErrorToFile } = require('./logger.middleware');

async function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  let statusCode = err.statusCode || 500;
  let message = err.message || 'Internal server error';
  let errors = err.errors || null;

  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    statusCode = 400;
    message = 'Malformed JSON in request body';
  } else if (err.code === 'ERR_SQLITE_ERROR' || String(err.message || '').includes('SQLITE_CONSTRAINT')) {
    const msg = String(err.message || '');
    if (msg.includes('UNIQUE')) {
      statusCode = 409;
      message = 'A record with the provided unique field already exists';
    } else if (msg.includes('FOREIGN KEY')) {
      statusCode = 400;
      message = 'Invalid foreign key reference';
    } else if (msg.includes('CHECK') || msg.includes('NOT NULL')) {
      statusCode = 400;
      message = 'Database constraint validation failed';
    }
  } else if (!(err instanceof AppError) && statusCode === 500) {
    message = 'Internal server error';
  }

  const normalizedErr = Object.assign(new Error(message), {
    statusCode,
    stack: err.stack,
  });
  await logErrorToFile(normalizedErr, req);

  return sendError(res, statusCode, message, errors);
}

function notFoundHandler(req, _res, next) {
  next(new AppError(404, `Route not found: ${req.method} ${req.originalUrl}`));
}

module.exports = {
  errorHandler,
  notFoundHandler,
};
