const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const env = require('../config/env');
const { initDatabase, closeDatabase } = require('../config/db');
const { generateReceiptFile } = require('../utils/receiptFile');

async function seed() {
  const samplePath = path.resolve(process.cwd(), 'data', 'sample_receipt_input.json');
  const raw = await fs.readFile(samplePath, 'utf8');
  const seedData = JSON.parse(raw);

  const db = await initDatabase(env.sqliteDbPath);

  try {
    const userIdByEmail = new Map();

    for (const u of seedData.users) {
      const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(u.email.toLowerCase());
      if (existing) {
        userIdByEmail.set(u.email.toLowerCase(), existing.id);
      } else {
        const hash = await bcrypt.hash(u.password, 10);
        const res = db
          .prepare('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)')
          .run(u.name, u.email.toLowerCase(), hash, u.role);
        userIdByEmail.set(u.email.toLowerCase(), Number(res.lastInsertRowid));
      }
    }

    const adminId = userIdByEmail.get('admin@ngocampaigns.org');
    const coordinatorId = userIdByEmail.get('coordinator@greenhope.org');
    const ngoIdByReg = new Map();

    for (const n of seedData.ngos) {
      const existing = db.prepare('SELECT id FROM ngos WHERE registration_number = ?').get(n.registrationNumber);
      if (existing) {
        ngoIdByReg.set(n.registrationNumber, existing.id);
      } else {
        const res = db
          .prepare(
            `INSERT INTO ngos (name, registration_number, email, city, description, coordinator_id, is_verified, verification_status, verified_by, verified_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            n.name,
            n.registrationNumber,
            n.email,
            n.city,
            n.description,
            coordinatorId,
            n.verify ? 1 : 0,
            n.verify ? 'verified' : 'pending',
            n.verify ? adminId : null,
            n.verify ? new Date().toISOString() : null
          );
        ngoIdByReg.set(n.registrationNumber, Number(res.lastInsertRowid));
      }
    }

    const campaignIdByTitle = new Map();

    for (const c of seedData.campaigns) {
      const existing = db.prepare('SELECT id FROM campaigns WHERE title = ?').get(c.title);
      if (existing) {
        campaignIdByTitle.set(c.title, existing.id);
      } else {
        const ngoId = ngoIdByReg.get(c.ngoRegistrationNumber);
        const res = db
          .prepare(
            `INSERT INTO campaigns (ngo_id, created_by, title, description, cause, city, target_amount, start_date, end_date, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(ngoId, coordinatorId, c.title, c.description, c.cause, c.city, c.targetAmount, c.startDate, c.endDate, c.status);
        campaignIdByTitle.set(c.title, Number(res.lastInsertRowid));
      }
    }

    for (const d of seedData.donations) {
      const campaignId = campaignIdByTitle.get(d.campaignTitle);
      const donorId = userIdByEmail.get(d.donorEmail.toLowerCase());
      const existingDonation = db
        .prepare('SELECT id FROM donations WHERE campaign_id = ? AND donor_id = ? AND amount = ?')
        .get(campaignId, donorId, d.amount);

      if (!existingDonation) {
        const donationRes = db
          .prepare(
            `INSERT INTO donations (campaign_id, donor_id, donor_email, amount, payment_method, message, status)
             VALUES (?, ?, ?, ?, ?, ?, 'completed')`
          )
          .run(campaignId, donorId, d.donorEmail.toLowerCase(), d.amount, d.paymentMethod, d.message);

        const donationId = Number(donationRes.lastInsertRowid);
        db.prepare('UPDATE campaigns SET raised_amount = raised_amount + ? WHERE id = ?').run(d.amount, campaignId);

        const campaignRow = db
          .prepare(
            `SELECT c.title, n.name AS ngo_name, n.registration_number
             FROM campaigns c INNER JOIN ngos n ON c.ngo_id = n.id
             WHERE c.id = ?`
          )
          .get(campaignId);

        const donorRow = db.prepare('SELECT name, email FROM users WHERE id = ?').get(donorId);
        const receiptNumber = `RCPT-SEED-${donationId}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
        const issuedAt = new Date().toISOString();

        const { filePath } = await generateReceiptFile({
          receiptNumber,
          issuedAt,
          donorName: donorRow.name,
          donorEmail: donorRow.email,
          ngoName: campaignRow.ngo_name,
          ngoRegistrationNumber: campaignRow.registration_number,
          campaignTitle: campaignRow.title,
          amount: d.amount,
          paymentMethod: d.paymentMethod,
          donationId,
          notes: d.message,
        });

        db.prepare(
          `INSERT INTO receipts (donation_id, donor_id, campaign_id, receipt_number, file_path, issued_by, notes, issued_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(donationId, donorId, campaignId, receiptNumber, filePath, donorId, d.message, issuedAt);
      }
    }

    const firstCampaignId = campaignIdByTitle.get('Clean Drinking Water for 20 Schools');
    if (firstCampaignId) {
      const existingUpdate = db
        .prepare('SELECT id FROM campaign_updates WHERE campaign_id = ?')
        .get(firstCampaignId);
      if (!existingUpdate) {
        db.prepare(
          `INSERT INTO campaign_updates (campaign_id, author_id, title, content, milestone_percent)
           VALUES (?, ?, ?, ?, ?)`
        ).run(
          firstCampaignId,
          coordinatorId,
          'First 5 Schools Survey Completed',
          'Engineering team completed water quality testing across the first 5 rural schools.',
          15
        );
      }
    }

    await generateReceiptFile(seedData.sampleReceiptInput);
    console.log('Seed completed successfully.');
  } finally {
    closeDatabase();
  }
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
