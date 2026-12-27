const crypto = require('node:crypto');
const Donation = require('../models/donation.model');
const Campaign = require('../models/campaign.model');
const Ngo = require('../models/ngo.model');
const Receipt = require('../models/receipt.model');
const AppError = require('../utils/AppError');
const { sendSuccess } = require('../utils/response');
const { generateReceiptFile, readReceiptFile, deleteReceiptFile } = require('../utils/receiptFile');

async function createReceipt(req, res, next) {
  try {
    const { donationId, notes = '' } = req.body;

    const donation = await Donation.findById(donationId)
      .populate('donor', 'name email')
      .populate({
        path: 'campaign',
        select: 'title ngo',
        populate: { path: 'ngo', select: 'name registrationNumber coordinator' },
      });

    if (!donation) {
      return next(new AppError(404, 'Donation not found'));
    }

    if (req.user.role === 'donor' && donation.donor._id.toString() !== req.user.id) {
      return next(new AppError(403, 'You can only generate receipts for your own donations'));
    }
    if (
      req.user.role === 'ngo_coordinator' &&
      donation.campaign.ngo.coordinator.toString() !== req.user.id
    ) {
      return next(new AppError(403, 'You can only generate receipts for your own NGO campaigns'));
    }

    const existingReceipt = await Receipt.findOne({ donation: donation._id });
    if (existingReceipt) {
      return next(new AppError(409, 'A receipt already exists for this donation'));
    }

    const receiptNumber = `RCPT-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const issuedAt = new Date();

    const { filePath } = await generateReceiptFile({
      receiptNumber,
      issuedAt: issuedAt.toISOString(),
      donorName: donation.donor.name,
      donorEmail: donation.donor.email,
      ngoName: donation.campaign.ngo.name,
      ngoRegistrationNumber: donation.campaign.ngo.registrationNumber,
      campaignTitle: donation.campaign.title,
      amount: donation.amount,
      paymentMethod: donation.paymentMethod,
      donationId: donation._id.toString(),
      notes: notes.trim(),
    });

    const receipt = await Receipt.create({
      donation: donation._id,
      donor: donation.donor._id,
      campaign: donation.campaign._id,
      receiptNumber,
      filePath,
      issuedBy: req.user.id,
      notes: notes.trim(),
      issuedAt,
    });

    return sendSuccess(res, 201, 'Receipt generated and text file written', receipt);
  } catch (err) {
    return next(err);
  }
}

async function getAllReceipts(req, res, next) {
  try {
    let filter = {};

    if (req.user.role === 'donor') {
      filter = { donor: req.user.id };
    } else if (req.user.role === 'ngo_coordinator') {
      const myNgos = await Ngo.find({ coordinator: req.user.id }).select('_id');
      const myCampaigns = await Campaign.find({ ngo: { $in: myNgos.map((n) => n._id) } }).select('_id');
      filter = { campaign: { $in: myCampaigns.map((c) => c._id) } };
    }

    const receipts = await Receipt.find(filter)
      .populate('donation', 'amount paymentMethod status')
      .populate('campaign', 'title')
      .populate('donor', 'name email')
      .sort({ issuedAt: -1 });

    return sendSuccess(res, 200, 'Receipts retrieved successfully', receipts);
  } catch (err) {
    return next(err);
  }
}

async function getReceiptById(req, res, next) {
  try {
    const receipt = await Receipt.findById(req.params.id)
      .populate('donation', 'amount paymentMethod status')
      .populate('donor', 'name email')
      .populate({
        path: 'campaign',
        select: 'title ngo',
        populate: { path: 'ngo', select: 'name registrationNumber coordinator' },
      });

    if (!receipt) {
      return next(new AppError(404, 'Receipt not found'));
    }

    if (req.user.role === 'donor' && receipt.donor._id.toString() !== req.user.id) {
      return next(new AppError(403, 'You can only view your own receipts'));
    }
    if (
      req.user.role === 'ngo_coordinator' &&
      receipt.campaign.ngo.coordinator.toString() !== req.user.id
    ) {
      return next(new AppError(403, 'You can only view receipts for your own NGO campaigns'));
    }

    return sendSuccess(res, 200, 'Receipt retrieved successfully', receipt);
  } catch (err) {
    return next(err);
  }
}

async function getReceiptFile(req, res, next) {
  try {
    const receipt = await Receipt.findById(req.params.id).populate({
      path: 'campaign',
      select: 'ngo',
      populate: { path: 'ngo', select: 'coordinator' },
    });

    if (!receipt) {
      return next(new AppError(404, 'Receipt not found'));
    }

    if (req.user.role === 'donor' && receipt.donor.toString() !== req.user.id) {
      return next(new AppError(403, 'You can only access your own receipt files'));
    }
    if (
      req.user.role === 'ngo_coordinator' &&
      receipt.campaign.ngo.coordinator.toString() !== req.user.id
    ) {
      return next(new AppError(403, 'You can only access receipt files for your own NGO campaigns'));
    }

    const content = await readReceiptFile(receipt.filePath);

    if (req.query.download === 'true') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${receipt.receiptNumber}.txt"`);
      return res.status(200).send(content);
    }

    return sendSuccess(res, 200, 'Receipt text file read successfully', {
      receiptNumber: receipt.receiptNumber,
      filePath: receipt.filePath,
      content,
    });
  } catch (err) {
    return next(err);
  }
}

async function updateReceipt(req, res, next) {
  try {
    const receipt = await Receipt.findById(req.params.id)
      .populate('donation', 'amount paymentMethod')
      .populate('donor', 'name email')
      .populate({
        path: 'campaign',
        select: 'title ngo',
        populate: { path: 'ngo', select: 'name registrationNumber coordinator' },
      });

    if (!receipt) {
      return next(new AppError(404, 'Receipt not found'));
    }

    if (
      req.user.role === 'ngo_coordinator' &&
      receipt.campaign.ngo.coordinator.toString() !== req.user.id
    ) {
      return next(new AppError(403, 'You can only update receipts for your own NGO campaigns'));
    }

    const nextNotes = req.body.notes.trim();
    const { filePath } = await generateReceiptFile({
      receiptNumber: receipt.receiptNumber,
      issuedAt: receipt.issuedAt.toISOString(),
      donorName: receipt.donor.name,
      donorEmail: receipt.donor.email,
      ngoName: receipt.campaign.ngo.name,
      ngoRegistrationNumber: receipt.campaign.ngo.registrationNumber,
      campaignTitle: receipt.campaign.title,
      amount: receipt.donation.amount,
      paymentMethod: receipt.donation.paymentMethod,
      donationId: receipt.donation._id.toString(),
      notes: nextNotes,
    });

    receipt.notes = nextNotes;
    receipt.filePath = filePath;
    await receipt.save();

    return sendSuccess(res, 200, 'Receipt and text file updated successfully', receipt);
  } catch (err) {
    return next(err);
  }
}

async function deleteReceipt(req, res, next) {
  try {
    const existing = await Receipt.findById(req.params.id);
    if (!existing) {
      return next(new AppError(404, 'Receipt not found'));
    }

    await existing.deleteOne();
    await deleteReceiptFile(existing.filePath);

    return sendSuccess(res, 204, 'Receipt deleted');
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  createReceipt,
  getAllReceipts,
  getReceiptById,
  getReceiptFile,
  updateReceipt,
  deleteReceipt,
};
