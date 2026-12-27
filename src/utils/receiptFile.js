const fs = require('node:fs/promises');
const path = require('node:path');
const env = require('../config/env');
const AppError = require('./AppError');

function formatReceiptText({
  receiptNumber,
  issuedAt,
  donorName,
  donorEmail,
  ngoName,
  ngoRegistrationNumber,
  campaignTitle,
  amount,
  paymentMethod,
  donationId,
  notes,
}) {
  return [
    '============================================================',
    '                 NGO DONATION OFFICIAL RECEIPT              ',
    '============================================================',
    `Receipt Number       : ${receiptNumber}`,
    `Issued At (UTC)      : ${issuedAt}`,
    `Donation ID          : ${donationId}`,
    '------------------------------------------------------------',
    `Donor Name           : ${donorName}`,
    `Donor Email          : ${donorEmail}`,
    `NGO Name             : ${ngoName}`,
    `NGO Registration No. : ${ngoRegistrationNumber}`,
    `Campaign             : ${campaignTitle}`,
    '------------------------------------------------------------',
    `Amount Donated       : INR ${Number(amount).toFixed(2)}`,
    `Payment Method       : ${paymentMethod}`,
    `Notes                : ${notes || 'Thank you for your generous contribution.'}`,
    '============================================================',
    '',
  ].join('\n');
}

async function generateReceiptFile(receiptData, receiptsDir = env.receiptsDir) {
  await fs.mkdir(receiptsDir, { recursive: true });
  const safeName = String(receiptData.receiptNumber).replace(/[^a-zA-Z0-9_-]/g, '_');
  const filePath = path.join(receiptsDir, `${safeName}.txt`);
  const content = formatReceiptText(receiptData);
  await fs.writeFile(filePath, content, 'utf8');
  return { filePath, content };
}

async function readReceiptFile(filePath) {
  try {
    return await fs.readFile(filePath, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw new AppError(404, 'Receipt text file not found on disk');
    }
    throw err;
  }
}

async function deleteReceiptFile(filePath) {
  try {
    await fs.unlink(filePath);
  } catch (err) {
    if (err.code !== 'ENOENT') {
      throw err;
    }
  }
}

module.exports = {
  formatReceiptText,
  generateReceiptFile,
  readReceiptFile,
  deleteReceiptFile,
};
