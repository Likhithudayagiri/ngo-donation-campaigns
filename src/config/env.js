const path = require('node:path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

function loadEnv() {
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret || jwtSecret.trim().length < 8) {
    throw new Error('JWT_SECRET environment variable must be set (min 8 characters) in .env');
  }

  const mongodbUri = process.env.MONGODB_URI;
  if (!mongodbUri || !mongodbUri.trim()) {
    throw new Error('MONGODB_URI environment variable must be set in .env');
  }

  return {
    port: Number(process.env.PORT) || 5000,
    nodeEnv: process.env.NODE_ENV || 'development',
    jwtSecret,
    jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1d',
    mongodbUri: mongodbUri.trim(),
    logDir: path.resolve(process.cwd(), process.env.LOG_DIR || './logs'),
    receiptsDir: path.resolve(process.cwd(), process.env.RECEIPTS_DIR || './storage/receipts'),
    exportsDir: path.resolve(process.cwd(), process.env.EXPORTS_DIR || './storage/exports'),
  };
}

module.exports = loadEnv();
