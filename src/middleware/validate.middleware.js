const mongoose = require('mongoose');
const AppError = require('../utils/AppError');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROLES = ['admin', 'ngo_coordinator', 'donor'];
const CAMPAIGN_STATUSES = ['draft', 'active', 'completed', 'closed'];
const PAYMENT_METHODS = ['upi', 'card', 'netbanking', 'bank_transfer'];
const DONATION_STATUSES = ['pledged', 'completed', 'cancelled'];
const VERIFICATION_STATUSES = ['verified', 'rejected'];
const SORT_FIELDS = ['target', 'targetAmount', 'raisedAmount', 'endDate', 'createdAt'];
const SORT_ORDERS = ['asc', 'desc'];

function isNonEmptyString(val, minLen = 1) {
  return typeof val === 'string' && val.trim().length >= minLen;
}

function isValidDateString(val) {
  if (typeof val !== 'string' || !val.trim()) return false;
  return !Number.isNaN(Date.parse(val));
}

function validateObjectIdParam(paramName = 'id') {
  return (req, _res, next) => {
    const raw = req.params[paramName];
    if (!mongoose.isValidObjectId(raw)) {
      return next(new AppError(400, `Parameter '${paramName}' must be a valid MongoDB ObjectId`));
    }
    return next();
  };
}

function validateRegister(req, _res, next) {
  const { name, email, password, role } = req.body || {};
  const errors = [];

  if (!isNonEmptyString(name, 2)) errors.push('name must be at least 2 characters');
  if (!isNonEmptyString(email) || !EMAIL_REGEX.test(email.trim())) errors.push('valid email is required');
  if (!isNonEmptyString(password, 6)) errors.push('password must be at least 6 characters');
  if (role !== undefined && !ROLES.includes(role)) {
    errors.push(`role must be one of: ${ROLES.join(', ')}`);
  }

  if (errors.length > 0) return next(new AppError(400, 'Validation failed', errors));
  return next();
}

function validateLogin(req, _res, next) {
  const { email, password } = req.body || {};
  const errors = [];

  if (!isNonEmptyString(email) || !EMAIL_REGEX.test(email.trim())) errors.push('valid email is required');
  if (!isNonEmptyString(password, 1)) errors.push('password is required');

  if (errors.length > 0) return next(new AppError(400, 'Validation failed', errors));
  return next();
}

function validateCreateNgo(req, _res, next) {
  const { name, registrationNumber, email, city, description } = req.body || {};
  const errors = [];

  if (!isNonEmptyString(name, 2)) errors.push('name must be at least 2 characters');
  if (!isNonEmptyString(registrationNumber, 3)) errors.push('registrationNumber must be at least 3 characters');
  if (!isNonEmptyString(email) || !EMAIL_REGEX.test(email.trim())) errors.push('valid email is required');
  if (!isNonEmptyString(city, 2)) errors.push('city must be at least 2 characters');
  if (!isNonEmptyString(description, 5)) errors.push('description must be at least 5 characters');

  if (errors.length > 0) return next(new AppError(400, 'Validation failed', errors));
  return next();
}

function validateUpdateNgo(req, _res, next) {
  const body = req.body || {};
  const errors = [];
  const allowed = ['name', 'email', 'city', 'description'];
  const keys = Object.keys(body).filter((k) => allowed.includes(k));

  if (keys.length === 0) {
    errors.push('At least one updatable field (name, email, city, description) is required');
  }
  if (body.name !== undefined && !isNonEmptyString(body.name, 2)) errors.push('name must be at least 2 characters');
  if (body.email !== undefined && (!isNonEmptyString(body.email) || !EMAIL_REGEX.test(body.email.trim()))) {
    errors.push('email must be valid');
  }
  if (body.city !== undefined && !isNonEmptyString(body.city, 2)) errors.push('city must be at least 2 characters');
  if (body.description !== undefined && !isNonEmptyString(body.description, 5)) {
    errors.push('description must be at least 5 characters');
  }

  if (errors.length > 0) return next(new AppError(400, 'Validation failed', errors));
  return next();
}

function validateVerifyNgo(req, _res, next) {
  const { verificationStatus } = req.body || {};
  if (!VERIFICATION_STATUSES.includes(verificationStatus)) {
    return next(
      new AppError(400, 'Validation failed', [
        `verificationStatus must be one of: ${VERIFICATION_STATUSES.join(', ')}`,
      ])
    );
  }
  return next();
}

function validateCreateCampaign(req, _res, next) {
  const { ngoId, title, description, cause, city, targetAmount, startDate, endDate, status } = req.body || {};
  const errors = [];

  if (!mongoose.isValidObjectId(ngoId)) errors.push('ngoId must be a valid ObjectId');
  if (!isNonEmptyString(title, 3)) errors.push('title must be at least 3 characters');
  if (!isNonEmptyString(description, 5)) errors.push('description must be at least 5 characters');
  if (!isNonEmptyString(cause, 2)) errors.push('cause must be at least 2 characters');
  if (!isNonEmptyString(city, 2)) errors.push('city must be at least 2 characters');
  if (typeof targetAmount !== 'number' || !Number.isFinite(targetAmount) || targetAmount <= 0) {
    errors.push('targetAmount must be a positive number');
  }
  if (!isValidDateString(startDate)) errors.push('valid startDate (ISO date) is required');
  if (!isValidDateString(endDate)) errors.push('valid endDate (ISO date) is required');
  if (isValidDateString(startDate) && isValidDateString(endDate) && Date.parse(endDate) <= Date.parse(startDate)) {
    errors.push('endDate must be after startDate');
  }
  if (status !== undefined && !CAMPAIGN_STATUSES.includes(status)) {
    errors.push(`status must be one of: ${CAMPAIGN_STATUSES.join(', ')}`);
  }

  if (errors.length > 0) return next(new AppError(400, 'Validation failed', errors));
  return next();
}

function validateUpdateCampaign(req, _res, next) {
  const body = req.body || {};
  const errors = [];
  const allowed = ['title', 'description', 'cause', 'city', 'targetAmount', 'startDate', 'endDate', 'status'];
  const keys = Object.keys(body).filter((k) => allowed.includes(k));

  if (keys.length === 0) {
    errors.push('At least one updatable campaign field is required');
  }
  if (body.title !== undefined && !isNonEmptyString(body.title, 3)) errors.push('title must be at least 3 characters');
  if (body.description !== undefined && !isNonEmptyString(body.description, 5)) {
    errors.push('description must be at least 5 characters');
  }
  if (body.cause !== undefined && !isNonEmptyString(body.cause, 2)) errors.push('cause must be at least 2 characters');
  if (body.city !== undefined && !isNonEmptyString(body.city, 2)) errors.push('city must be at least 2 characters');
  if (
    body.targetAmount !== undefined &&
    (typeof body.targetAmount !== 'number' || !Number.isFinite(body.targetAmount) || body.targetAmount <= 0)
  ) {
    errors.push('targetAmount must be a positive number');
  }
  if (body.startDate !== undefined && !isValidDateString(body.startDate)) errors.push('startDate must be valid');
  if (body.endDate !== undefined && !isValidDateString(body.endDate)) errors.push('endDate must be valid');
  if (body.status !== undefined && !CAMPAIGN_STATUSES.includes(body.status)) {
    errors.push(`status must be one of: ${CAMPAIGN_STATUSES.join(', ')}`);
  }

  if (errors.length > 0) return next(new AppError(400, 'Validation failed', errors));
  return next();
}

function validateCampaignStatus(req, _res, next) {
  const { status } = req.body || {};
  if (!CAMPAIGN_STATUSES.includes(status)) {
    return next(new AppError(400, 'Validation failed', [`status must be one of: ${CAMPAIGN_STATUSES.join(', ')}`]));
  }
  return next();
}

function validateCampaignQuery(req, _res, next) {
  const { minPercentFunded, maxPercentFunded, sortBy, order, page, limit } = req.query;
  const errors = [];

  if (minPercentFunded !== undefined) {
    const min = Number(minPercentFunded);
    if (!Number.isFinite(min) || min < 0) errors.push('minPercentFunded must be a non-negative number');
  }
  if (maxPercentFunded !== undefined) {
    const max = Number(maxPercentFunded);
    if (!Number.isFinite(max) || max < 0) errors.push('maxPercentFunded must be a non-negative number');
  }
  if (
    minPercentFunded !== undefined &&
    maxPercentFunded !== undefined &&
    Number(minPercentFunded) > Number(maxPercentFunded)
  ) {
    errors.push('minPercentFunded cannot exceed maxPercentFunded');
  }
  if (sortBy !== undefined && !SORT_FIELDS.includes(sortBy)) {
    errors.push(`sortBy must be one of: ${SORT_FIELDS.join(', ')}`);
  }
  if (order !== undefined && !SORT_ORDERS.includes(order.toLowerCase())) {
    errors.push(`order must be one of: ${SORT_ORDERS.join(', ')}`);
  }
  if (page !== undefined) {
    const p = Number(page);
    if (!Number.isInteger(p) || p < 1) errors.push('page must be a positive integer');
  }
  if (limit !== undefined) {
    const l = Number(limit);
    if (!Number.isInteger(l) || l < 1 || l > 100) errors.push('limit must be an integer between 1 and 100');
  }

  if (errors.length > 0) return next(new AppError(400, 'Invalid query parameters', errors));
  return next();
}

function validateCreateDonation(req, _res, next) {
  const { campaignId, amount, paymentMethod, message } = req.body || {};
  const errors = [];

  if (!mongoose.isValidObjectId(campaignId)) errors.push('campaignId must be a valid ObjectId');
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
    errors.push('amount must be a positive number');
  }
  if (paymentMethod !== undefined && !PAYMENT_METHODS.includes(paymentMethod)) {
    errors.push(`paymentMethod must be one of: ${PAYMENT_METHODS.join(', ')}`);
  }
  if (message !== undefined && typeof message !== 'string') {
    errors.push('message must be a string');
  }

  if (errors.length > 0) return next(new AppError(400, 'Validation failed', errors));
  return next();
}

function validateUpdateDonation(req, _res, next) {
  const { message, status } = req.body || {};
  const errors = [];

  if (message === undefined && status === undefined) {
    errors.push('At least one of message or status is required');
  }
  if (message !== undefined && typeof message !== 'string') {
    errors.push('message must be a string');
  }
  if (status !== undefined && !DONATION_STATUSES.includes(status)) {
    errors.push(`status must be one of: ${DONATION_STATUSES.join(', ')}`);
  }

  if (errors.length > 0) return next(new AppError(400, 'Validation failed', errors));
  return next();
}

function validateCreateCampaignUpdate(req, _res, next) {
  const { campaignId, title, content, milestonePercent } = req.body || {};
  const errors = [];

  if (!mongoose.isValidObjectId(campaignId)) errors.push('campaignId must be a valid ObjectId');
  if (!isNonEmptyString(title, 3)) errors.push('title must be at least 3 characters');
  if (!isNonEmptyString(content, 5)) errors.push('content must be at least 5 characters');
  if (
    milestonePercent !== undefined &&
    (typeof milestonePercent !== 'number' || milestonePercent < 0 || milestonePercent > 100)
  ) {
    errors.push('milestonePercent must be a number between 0 and 100');
  }

  if (errors.length > 0) return next(new AppError(400, 'Validation failed', errors));
  return next();
}

function validateUpdateCampaignUpdate(req, _res, next) {
  const { title, content, milestonePercent } = req.body || {};
  const errors = [];

  if (title === undefined && content === undefined && milestonePercent === undefined) {
    errors.push('At least one field (title, content, milestonePercent) is required');
  }
  if (title !== undefined && !isNonEmptyString(title, 3)) errors.push('title must be at least 3 characters');
  if (content !== undefined && !isNonEmptyString(content, 5)) errors.push('content must be at least 5 characters');
  if (
    milestonePercent !== undefined &&
    (typeof milestonePercent !== 'number' || milestonePercent < 0 || milestonePercent > 100)
  ) {
    errors.push('milestonePercent must be a number between 0 and 100');
  }

  if (errors.length > 0) return next(new AppError(400, 'Validation failed', errors));
  return next();
}

function validateCreateReceipt(req, _res, next) {
  const { donationId, notes } = req.body || {};
  const errors = [];

  if (!mongoose.isValidObjectId(donationId)) errors.push('donationId must be a valid ObjectId');
  if (notes !== undefined && typeof notes !== 'string') errors.push('notes must be a string');

  if (errors.length > 0) return next(new AppError(400, 'Validation failed', errors));
  return next();
}

function validateUpdateReceipt(req, _res, next) {
  const { notes } = req.body || {};
  if (typeof notes !== 'string') {
    return next(new AppError(400, 'Validation failed', ['notes must be a string']));
  }
  return next();
}

function validateMaskCsvRequest(req, _res, next) {
  const { inputFile } = req.body || {};
  if (inputFile !== undefined && (!isNonEmptyString(inputFile, 1) || inputFile.includes('..'))) {
    return next(new AppError(400, 'Validation failed', ['inputFile must be a valid relative filename without ..']));
  }
  return next();
}

module.exports = {
  validateObjectIdParam,
  validateRegister,
  validateLogin,
  validateCreateNgo,
  validateUpdateNgo,
  validateVerifyNgo,
  validateCreateCampaign,
  validateUpdateCampaign,
  validateCampaignStatus,
  validateCampaignQuery,
  validateCreateDonation,
  validateUpdateDonation,
  validateCreateCampaignUpdate,
  validateUpdateCampaignUpdate,
  validateCreateReceipt,
  validateUpdateReceipt,
  validateMaskCsvRequest,
};
