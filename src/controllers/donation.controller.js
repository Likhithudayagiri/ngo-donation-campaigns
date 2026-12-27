const path = require('node:path');
const crypto = require('node:crypto');
const Campaign = require('../models/campaign.model');
const Donation = require('../models/donation.model');
const Receipt = require('../models/receipt.model');
const Ngo = require('../models/ngo.model');
const env = require('../config/env');
const AppError = require('../utils/AppError');
const { sendSuccess } = require('../utils/response');
const { generateReceiptFile } = require('../utils/receiptFile');
const { streamDonationsToWritable, streamMaskCsvFile } = require('../utils/csvStream');

async function createDonation(req, res, next) {
  try {
    const { campaignId, amount, paymentMethod = 'upi', message = '' } = req.body;

    const campaign = await Campaign.findById(campaignId).populate('ngo');
    if (!campaign) {
      return next(new AppError(404, 'Campaign not found'));
    }

    if (!campaign.ngo || !campaign.ngo.isVerified) {
      return next(new AppError(403, 'Cannot donate to a campaign of an unverified NGO'));
    }

    if (campaign.status !== 'active') {
      return next(new AppError(400, `Cannot donate to a campaign with status '${campaign.status}'`));
    }

    const donation = await Donation.create({
      campaign: campaign._id,
      donor: req.user.id,
      amount,
      paymentMethod,
      message: message.trim(),
      status: 'completed',
    });

    await Campaign.findByIdAndUpdate(campaign._id, { $inc: { raisedAmount: amount } });

    const receiptNumber = `RCPT-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const issuedAt = new Date();

    const { filePath } = await generateReceiptFile({
      receiptNumber,
      issuedAt: issuedAt.toISOString(),
      donorName: req.user.name,
      donorEmail: req.user.email,
      ngoName: campaign.ngo.name,
      ngoRegistrationNumber: campaign.ngo.registrationNumber,
      campaignTitle: campaign.title,
      amount,
      paymentMethod,
      donationId: donation._id.toString(),
      notes: message.trim(),
    });

    const receipt = await Receipt.create({
      donation: donation._id,
      donor: req.user.id,
      campaign: campaign._id,
      receiptNumber,
      filePath,
      issuedBy: req.user.id,
      notes: message.trim(),
      issuedAt,
    });

    const populatedDonation = await Donation.findById(donation._id)
      .populate('campaign', 'title cause city targetAmount raisedAmount')
      .populate('donor', 'name email');

    return sendSuccess(res, 201, 'Donation recorded and receipt generated', {
      donation: populatedDonation,
      receipt,
    });
  } catch (err) {
    return next(err);
  }
}

async function getAllDonations(req, res, next) {
  try {
    let filter = {};

    if (req.user.role === 'donor') {
      filter = { donor: req.user.id };
    } else if (req.user.role === 'ngo_coordinator') {
      const myNgos = await Ngo.find({ coordinator: req.user.id }).select('_id');
      const ngoIds = myNgos.map((n) => n._id);
      const myCampaigns = await Campaign.find({ ngo: { $in: ngoIds } }).select('_id');
      filter = { campaign: { $in: myCampaigns.map((c) => c._id) } };
    }

    const donations = await Donation.find(filter)
      .populate('campaign', 'title cause city')
      .populate('donor', 'name email')
      .sort({ donatedAt: -1, createdAt: -1 });

    return sendSuccess(res, 200, 'Donations retrieved successfully', donations);
  } catch (err) {
    return next(err);
  }
}

async function getDonationsByCampaign(req, res, next) {
  try {
    const campaign = await Campaign.findById(req.params.campaignId).populate('ngo');
    if (!campaign) {
      return next(new AppError(404, 'Campaign not found'));
    }

    if (req.user.role === 'ngo_coordinator' && campaign.ngo.coordinator.toString() !== req.user.id) {
      return next(new AppError(403, 'You can only view donations for your own NGO campaigns'));
    }

    const donations = await Donation.find({ campaign: campaign._id })
      .populate('donor', 'name email')
      .populate('campaign', 'title cause targetAmount raisedAmount')
      .sort({ donatedAt: -1 });

    return sendSuccess(res, 200, 'Campaign donations retrieved successfully', donations);
  } catch (err) {
    return next(err);
  }
}

async function getDonationById(req, res, next) {
  try {
    const donation = await Donation.findById(req.params.id)
      .populate({
        path: 'campaign',
        select: 'title ngo',
        populate: { path: 'ngo', select: 'name coordinator' },
      })
      .populate('donor', 'name email');

    if (!donation) {
      return next(new AppError(404, 'Donation not found'));
    }

    if (req.user.role === 'donor' && donation.donor._id.toString() !== req.user.id) {
      return next(new AppError(403, 'You can only view your own donations'));
    }
    if (
      req.user.role === 'ngo_coordinator' &&
      donation.campaign.ngo.coordinator.toString() !== req.user.id
    ) {
      return next(new AppError(403, 'You can only view donations for your own NGO campaigns'));
    }

    return sendSuccess(res, 200, 'Donation retrieved successfully', donation);
  } catch (err) {
    return next(err);
  }
}

async function updateDonation(req, res, next) {
  try {
    const existing = await Donation.findById(req.params.id);
    if (!existing) {
      return next(new AppError(404, 'Donation not found'));
    }

    if (req.user.role !== 'admin' && existing.donor.toString() !== req.user.id) {
      return next(new AppError(403, 'You can only update your own donations'));
    }

    const prevStatus = existing.status;
    if (req.body.message !== undefined) existing.message = req.body.message.trim();
    if (req.body.status !== undefined) existing.status = req.body.status;
    await existing.save();

    if (prevStatus === 'completed' && existing.status === 'cancelled') {
      await Campaign.findByIdAndUpdate(existing.campaign, { $inc: { raisedAmount: -existing.amount } });
    } else if (prevStatus !== 'completed' && existing.status === 'completed') {
      await Campaign.findByIdAndUpdate(existing.campaign, { $inc: { raisedAmount: existing.amount } });
    }

    return sendSuccess(res, 200, 'Donation updated successfully', existing);
  } catch (err) {
    return next(err);
  }
}

async function deleteDonation(req, res, next) {
  try {
    const existing = await Donation.findById(req.params.id);
    if (!existing) {
      return next(new AppError(404, 'Donation not found'));
    }

    if (existing.status === 'completed') {
      await Campaign.findByIdAndUpdate(existing.campaign, { $inc: { raisedAmount: -existing.amount } });
    }

    await existing.deleteOne();
    return sendSuccess(res, 204, 'Donation deleted');
  } catch (err) {
    return next(err);
  }
}

async function exportCampaignDonationsCsv(req, res, next) {
  try {
    const campaign = await Campaign.findById(req.params.id).populate('ngo');
    if (!campaign) {
      return next(new AppError(404, 'Campaign not found'));
    }

    if (req.user.role === 'ngo_coordinator' && campaign.ngo.coordinator.toString() !== req.user.id) {
      return next(new AppError(403, 'You can only export donations for your own NGO campaigns'));
    }

    const fetchBatch = async (limit, offset) => {
      const docs = await Donation.find({ campaign: campaign._id })
        .populate('donor', 'name email')
        .sort({ _id: 1 })
        .skip(offset)
        .limit(limit)
        .lean();

      return docs.map((doc) => ({
        id: doc._id.toString(),
        campaign_id: doc.campaign.toString(),
        donor_name: doc.donor ? doc.donor.name : 'Donor',
        donor_email: doc.donor ? doc.donor.email : '',
        amount: doc.amount,
        payment_method: doc.paymentMethod,
        status: doc.status,
        donated_at: doc.donatedAt ? new Date(doc.donatedAt).toISOString() : '',
      }));
    };

    const badRowsPath = path.join(env.exportsDir, `campaign_${campaign._id}_bad_rows.json`);

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="campaign_${campaign._id}_donations_masked.csv"`
    );

    await streamDonationsToWritable(fetchBatch, res, badRowsPath);
    return undefined;
  } catch (err) {
    return next(err);
  }
}

async function maskDonationsCsvFile(req, res, next) {
  try {
    const campaign = await Campaign.findById(req.params.id).populate('ngo');
    if (!campaign) {
      return next(new AppError(404, 'Campaign not found'));
    }

    if (req.user.role === 'ngo_coordinator' && campaign.ngo.coordinator.toString() !== req.user.id) {
      return next(new AppError(403, 'You can only process CSV exports for your own NGO campaigns'));
    }

    const dataDir = path.resolve(process.cwd(), 'data');
    const relativeInput = (req.body && req.body.inputFile) || 'sample_donations.csv';
    const inputPath = path.resolve(dataDir, path.basename(relativeInput));
    const outputFileName = `campaign_${campaign._id}_masked_${path.basename(relativeInput)}`;
    const outputPath = path.join(env.exportsDir, outputFileName);
    const badRowsPath = path.join(env.exportsDir, `campaign_${campaign._id}_bad_rows.json`);

    const summary = await streamMaskCsvFile(inputPath, outputPath, badRowsPath);

    return sendSuccess(res, 200, 'CSV streamed and donor emails masked successfully', {
      campaignId: campaign._id,
      inputFile: path.relative(process.cwd(), inputPath).replace(/\\/g, '/'),
      outputFile: path.relative(process.cwd(), outputPath).replace(/\\/g, '/'),
      badRowsFile: path.relative(process.cwd(), badRowsPath).replace(/\\/g, '/'),
      ...summary,
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  createDonation,
  getAllDonations,
  getDonationsByCampaign,
  getDonationById,
  updateDonation,
  deleteDonation,
  exportCampaignDonationsCsv,
  maskDonationsCsvFile,
};
