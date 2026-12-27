const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const env = require('../config/env');
const { connectDatabase, closeDatabase } = require('../config/db');
const User = require('../models/user.model');
const Ngo = require('../models/ngo.model');
const Campaign = require('../models/campaign.model');
const Donation = require('../models/donation.model');
const CampaignUpdate = require('../models/campaignUpdate.model');
const Receipt = require('../models/receipt.model');
const { generateReceiptFile } = require('../utils/receiptFile');

async function seed() {
  const samplePath = path.resolve(process.cwd(), 'data', 'sample_receipt_input.json');
  const raw = await fs.readFile(samplePath, 'utf8');
  const seedData = JSON.parse(raw);

  await connectDatabase(env.mongodbUri);

  try {
    const userByEmail = new Map();

    for (const u of seedData.users) {
      const email = u.email.toLowerCase();
      let user = await User.findOne({ email });
      if (!user) {
        const passwordHash = await bcrypt.hash(u.password, 10);
        user = await User.create({
          name: u.name,
          email,
          passwordHash,
          role: u.role,
        });
      }
      userByEmail.set(email, user);
    }

    const admin = userByEmail.get('admin@ngocampaigns.org');
    const coordinator = userByEmail.get('coordinator@greenhope.org');
    const ngoByReg = new Map();

    for (const n of seedData.ngos) {
      const regNo = n.registrationNumber.toUpperCase();
      let ngo = await Ngo.findOne({ registrationNumber: regNo });
      if (!ngo) {
        ngo = await Ngo.create({
          name: n.name,
          registrationNumber: regNo,
          email: n.email.toLowerCase(),
          city: n.city,
          description: n.description,
          coordinator: coordinator._id,
          isVerified: Boolean(n.verify),
          verificationStatus: n.verify ? 'verified' : 'pending',
          verifiedBy: n.verify ? admin._id : null,
          verifiedAt: n.verify ? new Date() : null,
        });
      }
      ngoByReg.set(regNo, ngo);
    }

    const campaignByTitle = new Map();

    for (const c of seedData.campaigns) {
      let campaign = await Campaign.findOne({ title: c.title });
      if (!campaign) {
        const ngo = ngoByReg.get(c.ngoRegistrationNumber.toUpperCase());
        campaign = await Campaign.create({
          ngo: ngo._id,
          createdBy: coordinator._id,
          title: c.title,
          description: c.description,
          cause: c.cause,
          city: c.city,
          targetAmount: c.targetAmount,
          startDate: new Date(c.startDate),
          endDate: new Date(c.endDate),
          status: c.status,
        });
      }
      campaignByTitle.set(c.title, campaign);
    }

    for (const d of seedData.donations) {
      const campaign = campaignByTitle.get(d.campaignTitle);
      const donor = userByEmail.get(d.donorEmail.toLowerCase());
      const ngo = await Ngo.findById(campaign.ngo);

      const existing = await Donation.findOne({
        campaign: campaign._id,
        donor: donor._id,
        amount: d.amount,
      });

      if (!existing) {
        const donation = await Donation.create({
          campaign: campaign._id,
          donor: donor._id,
          amount: d.amount,
          paymentMethod: d.paymentMethod,
          message: d.message,
          status: 'completed',
        });

        await Campaign.findByIdAndUpdate(campaign._id, { $inc: { raisedAmount: d.amount } });

        const receiptNumber = `RCPT-SEED-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
        const issuedAt = new Date();
        const { filePath } = await generateReceiptFile({
          receiptNumber,
          issuedAt: issuedAt.toISOString(),
          donorName: donor.name,
          donorEmail: donor.email,
          ngoName: ngo.name,
          ngoRegistrationNumber: ngo.registrationNumber,
          campaignTitle: campaign.title,
          amount: d.amount,
          paymentMethod: d.paymentMethod,
          donationId: donation._id.toString(),
          notes: d.message,
        });

        await Receipt.create({
          donation: donation._id,
          donor: donor._id,
          campaign: campaign._id,
          receiptNumber,
          filePath,
          issuedBy: donor._id,
          notes: d.message,
          issuedAt,
        });
      }
    }

    const firstCampaign = campaignByTitle.get('Clean Drinking Water for 20 Schools');
    if (firstCampaign) {
      const existingUpdate = await CampaignUpdate.findOne({ campaign: firstCampaign._id });
      if (!existingUpdate) {
        await CampaignUpdate.create({
          campaign: firstCampaign._id,
          author: coordinator._id,
          title: 'First 5 Schools Survey Completed',
          content: 'Engineering team completed water quality testing across the first 5 rural schools.',
          milestonePercent: 15,
        });
      }
    }

    await generateReceiptFile(seedData.sampleReceiptInput);
    console.log('MongoDB seed completed successfully.');
  } finally {
    await closeDatabase();
  }
}

seed().catch((err) => {
  console.error('MongoDB seed failed:', err);
  process.exit(1);
});
