const express = require('express');
const { requestLogger } = require('./middleware/logger.middleware');
const { errorHandler, notFoundHandler } = require('./middleware/error.middleware');
const { sendSuccess } = require('./utils/response');

const authRoutes = require('./routes/auth.routes');
const ngoRoutes = require('./routes/ngo.routes');
const campaignRoutes = require('./routes/campaign.routes');
const donationRoutes = require('./routes/donation.routes');
const campaignUpdateRoutes = require('./routes/campaignUpdate.routes');
const receiptRoutes = require('./routes/receipt.routes');

const app = express();

app.use(express.json({ limit: '1mb' }));
app.use(requestLogger);

app.get('/health', (_req, res) => {
  sendSuccess(res, 200, 'NGO Donation Campaigns API (MongoDB Phase 2) is running', {
    status: 'ok',
    database: 'mongodb',
  });
});

app.use('/auth', authRoutes);
app.use('/ngos', ngoRoutes);
app.use('/campaigns', campaignRoutes);
app.use('/donations', donationRoutes);
app.use('/campaign-updates', campaignUpdateRoutes);
app.use('/receipts', receiptRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
