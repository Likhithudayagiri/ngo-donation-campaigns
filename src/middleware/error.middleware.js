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
  } else if (err.name === 'ValidationError') {
    statusCode = 400;
    message = 'Schema validation failed';
    errors = Object.values(err.errors).map((e) => e.message);
  } else if (err.name === 'CastError') {
    statusCode = 400;
    message = `Invalid ${err.path}: ${err.value}`;
  } else if (err.code === 11000) {
    statusCode = 409;
    const dupFields = Object.keys(err.keyPattern || {});
    message = dupFields.length
      ? `Duplicate value for unique field(s): ${dupFields.join(', ')}`
      : 'A record with the provided unique value already exists';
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
