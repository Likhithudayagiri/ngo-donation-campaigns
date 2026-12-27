const crypto = require('node:crypto');
const { getDb } = require('../config/db');
const AppError = require('../utils/AppError');
const { sendSuccess } = require('../utils/response');
const { generateReceiptFile, readReceiptFile, deleteReceiptFile } = require('../utils/receiptFile');

async function createReceipt(req, res, next) {
  try {
    const db = getDb();
    const { donationId, notes = '' } = req.body;

    const donation = db
      .prepare(
        `SELECT d.*, u.name AS donor_name, c.title AS campaign_title,
                n.name AS ngo_name, n.registration_number AS ngo_registration_number, n.coordinator_id
         FROM donations d
         INNER JOIN users u ON d.donor_id = u.id
         INNER JOIN campaigns c ON d.campaign_id = c.id
         INNER JOIN ngos n ON c.ngo_id = n.id
         WHERE d.id = ?`
      )
      .get(Number(donationId));

    if (!donation) {
      return next(new AppError(404, 'Donation not found'));
    }

    if (req.user.role === 'donor' && donation.donor_id !== req.user.id) {
      return next(new AppError(403, 'You can only generate receipts for your own donations'));
    }
    if (req.user.role === 'ngo_coordinator' && donation.coordinator_id !== req.user.id) {
      return next(new AppError(403, 'You can only generate receipts for your own NGO campaigns'));
    }

    const existingReceipt = db
      .prepare('SELECT id FROM receipts WHERE donation_id = ?')
      .get(Number(donationId));
    if (existingReceipt) {
      return next(new AppError(409, 'A receipt already exists for this donation'));
    }

    const receiptNumber = `RCPT-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const issuedAt = new Date().toISOString();

    const { filePath } = await generateReceiptFile({
      receiptNumber,
      issuedAt,
      donorName: donation.donor_name,
      donorEmail: donation.donor_email,
      ngoName: donation.ngo_name,
      ngoRegistrationNumber: donation.ngo_registration_number,
      campaignTitle: donation.campaign_title,
      amount: donation.amount,
      paymentMethod: donation.payment_method,
      donationId: donation.id,
      notes: notes.trim(),
    });

    const result = db
      .prepare(
        `INSERT INTO receipts (donation_id, donor_id, campaign_id, receipt_number, file_path, issued_by, notes, issued_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        donation.id,
        donation.donor_id,
        donation.campaign_id,
        receiptNumber,
        filePath,
        req.user.id,
        notes.trim(),
        issuedAt
      );

    const receipt = db.prepare('SELECT * FROM receipts WHERE id = ?').get(Number(result.lastInsertRowid));
    return sendSuccess(res, 201, 'Receipt generated and text file written', receipt);
  } catch (err) {
    return next(err);
  }
}

function getAllReceipts(req, res, next) {
  try {
    const db = getDb();
    let receipts;

    if (req.user.role === 'admin') {
      receipts = db
        .prepare(
          `SELECT r.*, d.amount, d.payment_method, c.title AS campaign_title, u.name AS donor_name
           FROM receipts r
           INNER JOIN donations d ON r.donation_id = d.id
           INNER JOIN campaigns c ON r.campaign_id = c.id
           INNER JOIN users u ON r.donor_id = u.id
           ORDER BY r.issued_at DESC, r.id DESC`
        )
        .all();
    } else if (req.user.role === 'ngo_coordinator') {
      receipts = db
        .prepare(
          `SELECT r.*, d.amount, d.payment_method, c.title AS campaign_title, u.name AS donor_name
           FROM receipts r
           INNER JOIN donations d ON r.donation_id = d.id
           INNER JOIN campaigns c ON r.campaign_id = c.id
           INNER JOIN ngos n ON c.ngo_id = n.id
           INNER JOIN users u ON r.donor_id = u.id
           WHERE n.coordinator_id = ?
           ORDER BY r.issued_at DESC, r.id DESC`
        )
        .all(req.user.id);
    } else {
      receipts = db
        .prepare(
          `SELECT r.*, d.amount, d.payment_method, c.title AS campaign_title, u.name AS donor_name
           FROM receipts r
           INNER JOIN donations d ON r.donation_id = d.id
           INNER JOIN campaigns c ON r.campaign_id = c.id
           INNER JOIN users u ON r.donor_id = u.id
           WHERE r.donor_id = ?
           ORDER BY r.issued_at DESC, r.id DESC`
        )
        .all(req.user.id);
    }

    return sendSuccess(res, 200, 'Receipts retrieved successfully', receipts);
  } catch (err) {
    return next(err);
  }
}

function getReceiptById(req, res, next) {
  try {
    const db = getDb();
    const receipt = db
      .prepare(
        `SELECT r.*, d.amount, d.payment_method, d.donor_email,
                c.title AS campaign_title, n.name AS ngo_name, n.registration_number AS ngo_registration_number,
                n.coordinator_id, u.name AS donor_name
         FROM receipts r
         INNER JOIN donations d ON r.donation_id = d.id
         INNER JOIN campaigns c ON r.campaign_id = c.id
         INNER JOIN ngos n ON c.ngo_id = n.id
         INNER JOIN users u ON r.donor_id = u.id
         WHERE r.id = ?`
      )
      .get(Number(req.params.id));

    if (!receipt) {
      return next(new AppError(404, 'Receipt not found'));
    }

    if (req.user.role === 'donor' && receipt.donor_id !== req.user.id) {
      return next(new AppError(403, 'You can only view your own receipts'));
    }
    if (req.user.role === 'ngo_coordinator' && receipt.coordinator_id !== req.user.id) {
      return next(new AppError(403, 'You can only view receipts for your own NGO campaigns'));
    }

    return sendSuccess(res, 200, 'Receipt retrieved successfully', receipt);
  } catch (err) {
    return next(err);
  }
}

async function getReceiptFile(req, res, next) {
  try {
    const db = getDb();
    const receipt = db
      .prepare(
        `SELECT r.*, n.coordinator_id
         FROM receipts r
         INNER JOIN campaigns c ON r.campaign_id = c.id
         INNER JOIN ngos n ON c.ngo_id = n.id
         WHERE r.id = ?`
      )
      .get(Number(req.params.id));

    if (!receipt) {
      return next(new AppError(404, 'Receipt not found'));
    }

    if (req.user.role === 'donor' && receipt.donor_id !== req.user.id) {
      return next(new AppError(403, 'You can only access your own receipt files'));
    }
    if (req.user.role === 'ngo_coordinator' && receipt.coordinator_id !== req.user.id) {
      return next(new AppError(403, 'You can only access receipt files for your own NGO campaigns'));
    }

    const content = await readReceiptFile(receipt.file_path);

    if (req.query.download === 'true') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${receipt.receipt_number}.txt"`);
      return res.status(200).send(content);
    }

    return sendSuccess(res, 200, 'Receipt text file read successfully', {
      receiptNumber: receipt.receipt_number,
      filePath: receipt.file_path,
      content,
    });
  } catch (err) {
    return next(err);
  }
}

async function updateReceipt(req, res, next) {
  try {
    const db = getDb();
    const receiptId = Number(req.params.id);

    const receipt = db
      .prepare(
        `SELECT r.*, d.amount, d.payment_method, d.donor_email,
                c.title AS campaign_title, n.name AS ngo_name, n.registration_number AS ngo_registration_number,
                n.coordinator_id, u.name AS donor_name
         FROM receipts r
         INNER JOIN donations d ON r.donation_id = d.id
         INNER JOIN campaigns c ON r.campaign_id = c.id
         INNER JOIN ngos n ON c.ngo_id = n.id
         INNER JOIN users u ON r.donor_id = u.id
         WHERE r.id = ?`
      )
      .get(receiptId);

    if (!receipt) {
      return next(new AppError(404, 'Receipt not found'));
    }

    if (req.user.role === 'ngo_coordinator' && receipt.coordinator_id !== req.user.id) {
      return next(new AppError(403, 'You can only update receipts for your own NGO campaigns'));
    }

    const nextNotes = req.body.notes.trim();
    const { filePath } = await generateReceiptFile({
      receiptNumber: receipt.receipt_number,
      issuedAt: receipt.issued_at,
      donorName: receipt.donor_name,
      donorEmail: receipt.donor_email,
      ngoName: receipt.ngo_name,
      ngoRegistrationNumber: receipt.ngo_registration_number,
      campaignTitle: receipt.campaign_title,
      amount: receipt.amount,
      paymentMethod: receipt.payment_method,
      donationId: receipt.donation_id,
      notes: nextNotes,
    });

    db.prepare('UPDATE receipts SET notes = ?, file_path = ? WHERE id = ?').run(
      nextNotes,
      filePath,
      receiptId
    );

    const updated = db.prepare('SELECT * FROM receipts WHERE id = ?').get(receiptId);
    return sendSuccess(res, 200, 'Receipt and text file updated successfully', updated);
  } catch (err) {
    return next(err);
  }
}

async function deleteReceipt(req, res, next) {
  try {
    const db = getDb();
    const receiptId = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM receipts WHERE id = ?').get(receiptId);

    if (!existing) {
      return next(new AppError(404, 'Receipt not found'));
    }

    db.prepare('DELETE FROM receipts WHERE id = ?').run(receiptId);
    await deleteReceiptFile(existing.file_path);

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
