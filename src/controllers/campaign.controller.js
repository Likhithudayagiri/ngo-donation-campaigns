const { getDb } = require('../config/db');
const AppError = require('../utils/AppError');
const { sendSuccess } = require('../utils/response');

function createCampaign(req, res, next) {
  try {
    const db = getDb();
    const { ngoId, title, description, cause, city, targetAmount, startDate, endDate, status = 'active' } = req.body;

    const ngo = db.prepare('SELECT * FROM ngos WHERE id = ?').get(Number(ngoId));
    if (!ngo) {
      return next(new AppError(404, 'Referenced NGO not found'));
    }

    if (req.user.role === 'ngo_coordinator' && ngo.coordinator_id !== req.user.id) {
      return next(new AppError(403, 'You can only create campaigns for your own NGO'));
    }

    if (ngo.is_verified !== 1) {
      return next(new AppError(403, 'NGO must be verified by an admin before launching a campaign'));
    }

    const result = db
      .prepare(
        `INSERT INTO campaigns (ngo_id, created_by, title, description, cause, city, target_amount, start_date, end_date, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        Number(ngoId),
        req.user.id,
        title.trim(),
        description.trim(),
        cause.trim(),
        city.trim(),
        targetAmount,
        startDate,
        endDate,
        status
      );

    const campaign = db
      .prepare(
        `SELECT c.*, n.name AS ngo_name, n.city AS ngo_city, n.is_verified AS ngo_is_verified
         FROM campaigns c
         INNER JOIN ngos n ON c.ngo_id = n.id
         WHERE c.id = ?`
      )
      .get(Number(result.lastInsertRowid));

    return sendSuccess(res, 201, 'Campaign created successfully', campaign);
  } catch (err) {
    return next(err);
  }
}

function getAllCampaigns(req, res, next) {
  try {
    const db = getDb();
    const campaigns = db
      .prepare(
        `SELECT c.*,
                n.name AS ngo_name,
                n.city AS ngo_city,
                n.is_verified AS ngo_is_verified,
                ROUND((c.raised_amount * 100.0) / c.target_amount, 2) AS percent_funded
         FROM campaigns c
         INNER JOIN ngos n ON c.ngo_id = n.id
         ORDER BY c.created_at DESC, c.id DESC`
      )
      .all();

    return sendSuccess(res, 200, 'Campaigns retrieved successfully', campaigns);
  } catch (err) {
    return next(err);
  }
}

function getCampaignById(req, res, next) {
  try {
    const db = getDb();
    const campaign = db
      .prepare(
        `SELECT c.*,
                n.name AS ngo_name,
                n.city AS ngo_city,
                n.is_verified AS ngo_is_verified,
                ROUND((c.raised_amount * 100.0) / c.target_amount, 2) AS percent_funded
         FROM campaigns c
         INNER JOIN ngos n ON c.ngo_id = n.id
         WHERE c.id = ?`
      )
      .get(Number(req.params.id));

    if (!campaign) {
      return next(new AppError(404, 'Campaign not found'));
    }

    return sendSuccess(res, 200, 'Campaign retrieved successfully', campaign);
  } catch (err) {
    return next(err);
  }
}

function getCampaignDetails(req, res, next) {
  try {
    const db = getDb();
    const campaignId = Number(req.params.id);

    const details = db
      .prepare(
        `SELECT c.*,
                n.name AS ngo_name,
                n.registration_number AS ngo_registration_number,
                n.city AS ngo_city,
                n.is_verified AS ngo_is_verified,
                u.name AS coordinator_name,
                u.email AS coordinator_email,
                COUNT(DISTINCT d.id) AS total_donations,
                ROUND((c.raised_amount * 100.0) / c.target_amount, 2) AS percent_funded
         FROM campaigns c
         INNER JOIN ngos n ON c.ngo_id = n.id
         INNER JOIN users u ON n.coordinator_id = u.id
         LEFT JOIN donations d ON d.campaign_id = c.id AND d.status = 'completed'
         WHERE c.id = ?
         GROUP BY c.id`
      )
      .get(campaignId);

    if (!details) {
      return next(new AppError(404, 'Campaign not found'));
    }

    const updates = db
      .prepare(
        `SELECT cu.id, cu.title, cu.content, cu.milestone_percent, cu.created_at, u.name AS author_name
         FROM campaign_updates cu
         INNER JOIN users u ON cu.author_id = u.id
         WHERE cu.campaign_id = ?
         ORDER BY cu.created_at DESC, cu.id DESC`
      )
      .all(campaignId);

    return sendSuccess(res, 200, 'Campaign details retrieved successfully', {
      ...details,
      updates,
    });
  } catch (err) {
    return next(err);
  }
}

function updateCampaign(req, res, next) {
  try {
    const db = getDb();
    const campaignId = Number(req.params.id);
    const existing = db
      .prepare(
        `SELECT c.*, n.coordinator_id, n.is_verified
         FROM campaigns c
         INNER JOIN ngos n ON c.ngo_id = n.id
         WHERE c.id = ?`
      )
      .get(campaignId);

    if (!existing) {
      return next(new AppError(404, 'Campaign not found'));
    }

    if (req.user.role !== 'admin' && existing.coordinator_id !== req.user.id) {
      return next(new AppError(403, 'You can only update campaigns belonging to your NGO'));
    }

    if (req.body.status === 'active' && existing.is_verified !== 1) {
      return next(new AppError(403, 'Cannot activate campaign for an unverified NGO'));
    }

    const nextStart = req.body.startDate !== undefined ? req.body.startDate : existing.start_date;
    const nextEnd = req.body.endDate !== undefined ? req.body.endDate : existing.end_date;
    if (Date.parse(nextEnd) <= Date.parse(nextStart)) {
      return next(new AppError(400, 'endDate must be after startDate'));
    }

    db.prepare(
      `UPDATE campaigns
       SET title = ?, description = ?, cause = ?, city = ?, target_amount = ?, start_date = ?, end_date = ?, status = ?
       WHERE id = ?`
    ).run(
      req.body.title !== undefined ? req.body.title.trim() : existing.title,
      req.body.description !== undefined ? req.body.description.trim() : existing.description,
      req.body.cause !== undefined ? req.body.cause.trim() : existing.cause,
      req.body.city !== undefined ? req.body.city.trim() : existing.city,
      req.body.targetAmount !== undefined ? req.body.targetAmount : existing.target_amount,
      nextStart,
      nextEnd,
      req.body.status !== undefined ? req.body.status : existing.status,
      campaignId
    );

    const updated = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(campaignId);
    return sendSuccess(res, 200, 'Campaign updated successfully', updated);
  } catch (err) {
    return next(err);
  }
}

function updateCampaignStatus(req, res, next) {
  try {
    const db = getDb();
    const campaignId = Number(req.params.id);
    const { status } = req.body;

    const existing = db
      .prepare(
        `SELECT c.*, n.coordinator_id, n.is_verified
         FROM campaigns c
         INNER JOIN ngos n ON c.ngo_id = n.id
         WHERE c.id = ?`
      )
      .get(campaignId);

    if (!existing) {
      return next(new AppError(404, 'Campaign not found'));
    }

    if (req.user.role !== 'admin' && existing.coordinator_id !== req.user.id) {
      return next(new AppError(403, 'You can only change status of your own NGO campaigns'));
    }

    if (status === 'active' && existing.is_verified !== 1) {
      return next(new AppError(403, 'NGO must be verified before activating a campaign'));
    }

    db.prepare('UPDATE campaigns SET status = ? WHERE id = ?').run(status, campaignId);
    const updated = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(campaignId);
    return sendSuccess(res, 200, 'Campaign status updated successfully', updated);
  } catch (err) {
    return next(err);
  }
}

function deleteCampaign(req, res, next) {
  try {
    const db = getDb();
    const campaignId = Number(req.params.id);
    const existing = db
      .prepare(
        `SELECT c.*, n.coordinator_id
         FROM campaigns c
         INNER JOIN ngos n ON c.ngo_id = n.id
         WHERE c.id = ?`
      )
      .get(campaignId);

    if (!existing) {
      return next(new AppError(404, 'Campaign not found'));
    }

    if (req.user.role !== 'admin' && existing.coordinator_id !== req.user.id) {
      return next(new AppError(403, 'You can only delete campaigns belonging to your NGO'));
    }

    db.prepare('DELETE FROM campaigns WHERE id = ?').run(campaignId);
    return sendSuccess(res, 204, 'Campaign deleted');
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  createCampaign,
  getAllCampaigns,
  getCampaignById,
  getCampaignDetails,
  updateCampaign,
  updateCampaignStatus,
  deleteCampaign,
};
