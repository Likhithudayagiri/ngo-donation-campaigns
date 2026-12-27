const path = require('node:path');
const crypto = require('node:crypto');
const { getDb } = require('../config/db');
const env = require('../config/env');
const AppError = require('../utils/AppError');
const { sendSuccess } = require('../utils/response');
const { generateReceiptFile } = require('../utils/receiptFile');
const { streamDonationsToWritable, streamMaskCsvFile } = require('../utils/csvStream');

async function createDonation(req, res, next) {
  try {
    const db = getDb();
    const { campaignId, amount, paymentMethod = 'upi', message = '' } = req.body;

    const campaign = db
      .prepare(
        `SELECT c.*, n.name AS ngo_name, n.registration_number AS ngo_registration_number, n.is_verified AS ngo_is_verified
         FROM campaigns c
         INNER JOIN ngos n ON c.ngo_id = n.id
         WHERE c.id = ?`
      )
      .get(Number(campaignId));

    if (!campaign) {
      return next(new AppError(404, 'Campaign not found'));
    }

    if (campaign.ngo_is_verified !== 1) {
      return next(new AppError(403, 'Cannot donate to a campaign of an unverified NGO'));
    }

    if (campaign.status !== 'active') {
      return next(new AppError(400, `Cannot donate to a campaign with status '${campaign.status}'`));
    }

    const receiptNumber = `RCPT-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const issuedAt = new Date().toISOString();

    let donationId;
    let receiptId;

    db.exec('BEGIN');
    try {
      const donationResult = db
        .prepare(
          `INSERT INTO donations (campaign_id, donor_id, donor_email, amount, payment_method, message, status)
           VALUES (?, ?, ?, ?, ?, ?, 'completed')`
        )
        .run(Number(campaignId), req.user.id, req.user.email, amount, paymentMethod, message.trim());

      donationId = Number(donationResult.lastInsertRowid);

      db.prepare('UPDATE campaigns SET raised_amount = raised_amount + ? WHERE id = ?').run(
        amount,
        Number(campaignId)
      );

      const { filePath } = await generateReceiptFile({
        receiptNumber,
        issuedAt,
        donorName: req.user.name,
        donorEmail: req.user.email,
        ngoName: campaign.ngo_name,
        ngoRegistrationNumber: campaign.ngo_registration_number,
        campaignTitle: campaign.title,
        amount,
        paymentMethod,
        donationId,
        notes: message.trim(),
      });

      const receiptResult = db
        .prepare(
          `INSERT INTO receipts (donation_id, donor_id, campaign_id, receipt_number, file_path, issued_by, notes, issued_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          donationId,
          req.user.id,
          Number(campaignId),
          receiptNumber,
          filePath,
          req.user.id,
          message.trim(),
          issuedAt
        );

      receiptId = Number(receiptResult.lastInsertRowid);
      db.exec('COMMIT');
    } catch (txErr) {
      db.exec('ROLLBACK');
      throw txErr;
    }

    const donation = db.prepare('SELECT * FROM donations WHERE id = ?').get(donationId);
    const receipt = db.prepare('SELECT * FROM receipts WHERE id = ?').get(receiptId);

    return sendSuccess(res, 201, 'Donation recorded and receipt generated', {
      donation,
      receipt,
    });
  } catch (err) {
    return next(err);
  }
}

function getAllDonations(req, res, next) {
  try {
    const db = getDb();
    let rows;

    if (req.user.role === 'admin') {
      rows = db
        .prepare(
          `SELECT d.*, c.title AS campaign_title, u.name AS donor_name
           FROM donations d
           INNER JOIN campaigns c ON d.campaign_id = c.id
           INNER JOIN users u ON d.donor_id = u.id
           ORDER BY d.donated_at DESC, d.id DESC`
        )
        .all();
    } else if (req.user.role === 'ngo_coordinator') {
      rows = db
        .prepare(
          `SELECT d.*, c.title AS campaign_title, u.name AS donor_name
           FROM donations d
           INNER JOIN campaigns c ON d.campaign_id = c.id
           INNER JOIN ngos n ON c.ngo_id = n.id
           INNER JOIN users u ON d.donor_id = u.id
           WHERE n.coordinator_id = ?
           ORDER BY d.donated_at DESC, d.id DESC`
        )
        .all(req.user.id);
    } else {
      rows = db
        .prepare(
          `SELECT d.*, c.title AS campaign_title, u.name AS donor_name
           FROM donations d
           INNER JOIN campaigns c ON d.campaign_id = c.id
           INNER JOIN users u ON d.donor_id = u.id
           WHERE d.donor_id = ?
           ORDER BY d.donated_at DESC, d.id DESC`
        )
        .all(req.user.id);
    }

    return sendSuccess(res, 200, 'Donations retrieved successfully', rows);
  } catch (err) {
    return next(err);
  }
}

function getDonationsByCampaign(req, res, next) {
  try {
    const db = getDb();
    const campaignId = Number(req.params.campaignId);

    const campaign = db
      .prepare(
        `SELECT c.id, c.title, n.coordinator_id
         FROM campaigns c
         INNER JOIN ngos n ON c.ngo_id = n.id
         WHERE c.id = ?`
      )
      .get(campaignId);

    if (!campaign) {
      return next(new AppError(404, 'Campaign not found'));
    }

    if (req.user.role === 'ngo_coordinator' && campaign.coordinator_id !== req.user.id) {
      return next(new AppError(403, 'You can only view donations for your own NGO campaigns'));
    }

    const donations = db
      .prepare(
        `SELECT d.*, u.name AS donor_name, c.title AS campaign_title, n.name AS ngo_name
         FROM donations d
         INNER JOIN users u ON d.donor_id = u.id
         INNER JOIN campaigns c ON d.campaign_id = c.id
         INNER JOIN ngos n ON c.ngo_id = n.id
         WHERE d.campaign_id = ?
         ORDER BY d.donated_at DESC, d.id DESC`
      )
      .all(campaignId);

    return sendSuccess(res, 200, 'Campaign donations retrieved successfully', donations);
  } catch (err) {
    return next(err);
  }
}

function getDonationById(req, res, next) {
  try {
    const db = getDb();
    const donation = db
      .prepare(
        `SELECT d.*, c.title AS campaign_title, n.coordinator_id, u.name AS donor_name
         FROM donations d
         INNER JOIN campaigns c ON d.campaign_id = c.id
         INNER JOIN ngos n ON c.ngo_id = n.id
         INNER JOIN users u ON d.donor_id = u.id
         WHERE d.id = ?`
      )
      .get(Number(req.params.id));

    if (!donation) {
      return next(new AppError(404, 'Donation not found'));
    }

    if (req.user.role === 'donor' && donation.donor_id !== req.user.id) {
      return next(new AppError(403, 'You can only view your own donations'));
    }
    if (req.user.role === 'ngo_coordinator' && donation.coordinator_id !== req.user.id) {
      return next(new AppError(403, 'You can only view donations for your own NGO campaigns'));
    }

    return sendSuccess(res, 200, 'Donation retrieved successfully', donation);
  } catch (err) {
    return next(err);
  }
}

function updateDonation(req, res, next) {
  try {
    const db = getDb();
    const donationId = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM donations WHERE id = ?').get(donationId);

    if (!existing) {
      return next(new AppError(404, 'Donation not found'));
    }

    if (req.user.role !== 'admin' && existing.donor_id !== req.user.id) {
      return next(new AppError(403, 'You can only update your own donations'));
    }

    const nextMessage = req.body.message !== undefined ? req.body.message.trim() : existing.message;
    const nextStatus = req.body.status !== undefined ? req.body.status : existing.status;

    db.exec('BEGIN');
    try {
      db.prepare('UPDATE donations SET message = ?, status = ? WHERE id = ?').run(
        nextMessage,
        nextStatus,
        donationId
      );

      if (existing.status === 'completed' && nextStatus === 'cancelled') {
        db.prepare('UPDATE campaigns SET raised_amount = MAX(0, raised_amount - ?) WHERE id = ?').run(
          existing.amount,
          existing.campaign_id
        );
      } else if (existing.status !== 'completed' && nextStatus === 'completed') {
        db.prepare('UPDATE campaigns SET raised_amount = raised_amount + ? WHERE id = ?').run(
          existing.amount,
          existing.campaign_id
        );
      }
      db.exec('COMMIT');
    } catch (txErr) {
      db.exec('ROLLBACK');
      throw txErr;
    }

    const updated = db.prepare('SELECT * FROM donations WHERE id = ?').get(donationId);
    return sendSuccess(res, 200, 'Donation updated successfully', updated);
  } catch (err) {
    return next(err);
  }
}

function deleteDonation(req, res, next) {
  try {
    const db = getDb();
    const donationId = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM donations WHERE id = ?').get(donationId);

    if (!existing) {
      return next(new AppError(404, 'Donation not found'));
    }

    db.exec('BEGIN');
    try {
      if (existing.status === 'completed') {
        db.prepare('UPDATE campaigns SET raised_amount = MAX(0, raised_amount - ?) WHERE id = ?').run(
          existing.amount,
          existing.campaign_id
        );
      }
      db.prepare('DELETE FROM donations WHERE id = ?').run(donationId);
      db.exec('COMMIT');
    } catch (txErr) {
      db.exec('ROLLBACK');
      throw txErr;
    }

    return sendSuccess(res, 204, 'Donation deleted');
  } catch (err) {
    return next(err);
  }
}

async function exportCampaignDonationsCsv(req, res, next) {
  try {
    const db = getDb();
    const campaignId = Number(req.params.id);

    const campaign = db
      .prepare(
        `SELECT c.id, c.title, n.coordinator_id
         FROM campaigns c
         INNER JOIN ngos n ON c.ngo_id = n.id
         WHERE c.id = ?`
      )
      .get(campaignId);

    if (!campaign) {
      return next(new AppError(404, 'Campaign not found'));
    }

    if (req.user.role === 'ngo_coordinator' && campaign.coordinator_id !== req.user.id) {
      return next(new AppError(403, 'You can only export donations for your own NGO campaigns'));
    }

    const batchStmt = db.prepare(
      `SELECT d.id, d.campaign_id, u.name AS donor_name, d.donor_email, d.amount, d.payment_method, d.status, d.donated_at
       FROM donations d
       LEFT JOIN users u ON d.donor_id = u.id
       WHERE d.campaign_id = ?
       ORDER BY d.id ASC
       LIMIT ? OFFSET ?`
    );

    const fetchBatch = async (limit, offset) => batchStmt.all(campaignId, limit, offset);
    const badRowsPath = path.join(env.exportsDir, `campaign_${campaignId}_bad_rows.json`);

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="campaign_${campaignId}_donations_masked.csv"`);

    await streamDonationsToWritable(fetchBatch, res, badRowsPath);
    return undefined;
  } catch (err) {
    return next(err);
  }
}

async function maskDonationsCsvFile(req, res, next) {
  try {
    const db = getDb();
    const campaignId = Number(req.params.id);

    const campaign = db
      .prepare(
        `SELECT c.id, n.coordinator_id
         FROM campaigns c
         INNER JOIN ngos n ON c.ngo_id = n.id
         WHERE c.id = ?`
      )
      .get(campaignId);

    if (!campaign) {
      return next(new AppError(404, 'Campaign not found'));
    }

    if (req.user.role === 'ngo_coordinator' && campaign.coordinator_id !== req.user.id) {
      return next(new AppError(403, 'You can only process CSV exports for your own NGO campaigns'));
    }

    const dataDir = path.resolve(process.cwd(), 'data');
    const relativeInput = (req.body && req.body.inputFile) || 'sample_donations.csv';
    const inputPath = path.resolve(dataDir, path.basename(relativeInput));
    const outputFileName = `campaign_${campaignId}_masked_${path.basename(relativeInput)}`;
    const outputPath = path.join(env.exportsDir, outputFileName);
    const badRowsPath = path.join(env.exportsDir, `campaign_${campaignId}_bad_rows.json`);

    const summary = await streamMaskCsvFile(inputPath, outputPath, badRowsPath);

    return sendSuccess(res, 200, 'CSV streamed and donor emails masked successfully', {
      campaignId,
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
