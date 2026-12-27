const { getDb } = require('../config/db');
const AppError = require('../utils/AppError');
const { sendSuccess } = require('../utils/response');

function createCampaignUpdate(req, res, next) {
  try {
    const db = getDb();
    const { campaignId, title, content, milestonePercent = 0 } = req.body;

    const campaign = db
      .prepare(
        `SELECT c.*, n.coordinator_id
         FROM campaigns c
         INNER JOIN ngos n ON c.ngo_id = n.id
         WHERE c.id = ?`
      )
      .get(Number(campaignId));

    if (!campaign) {
      return next(new AppError(404, 'Campaign not found'));
    }

    if (req.user.role !== 'admin' && campaign.coordinator_id !== req.user.id) {
      return next(new AppError(403, 'You can only post updates for your own NGO campaigns'));
    }

    const result = db
      .prepare(
        `INSERT INTO campaign_updates (campaign_id, author_id, title, content, milestone_percent)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(Number(campaignId), req.user.id, title.trim(), content.trim(), milestonePercent);

    const created = db
      .prepare(
        `SELECT cu.*, c.title AS campaign_title, u.name AS author_name
         FROM campaign_updates cu
         INNER JOIN campaigns c ON cu.campaign_id = c.id
         INNER JOIN users u ON cu.author_id = u.id
         WHERE cu.id = ?`
      )
      .get(Number(result.lastInsertRowid));

    return sendSuccess(res, 201, 'Campaign update posted successfully', created);
  } catch (err) {
    return next(err);
  }
}

function getAllCampaignUpdates(req, res, next) {
  try {
    const db = getDb();
    const updates = db
      .prepare(
        `SELECT cu.*, c.title AS campaign_title, u.name AS author_name
         FROM campaign_updates cu
         INNER JOIN campaigns c ON cu.campaign_id = c.id
         INNER JOIN users u ON cu.author_id = u.id
         ORDER BY cu.created_at DESC, cu.id DESC`
      )
      .all();

    return sendSuccess(res, 200, 'Campaign updates retrieved successfully', updates);
  } catch (err) {
    return next(err);
  }
}

function getUpdatesByCampaign(req, res, next) {
  try {
    const db = getDb();
    const campaignId = Number(req.params.campaignId);

    const campaign = db.prepare('SELECT id FROM campaigns WHERE id = ?').get(campaignId);
    if (!campaign) {
      return next(new AppError(404, 'Campaign not found'));
    }

    const updates = db
      .prepare(
        `SELECT cu.*, c.title AS campaign_title, u.name AS author_name
         FROM campaign_updates cu
         INNER JOIN campaigns c ON cu.campaign_id = c.id
         INNER JOIN users u ON cu.author_id = u.id
         WHERE cu.campaign_id = ?
         ORDER BY cu.created_at DESC, cu.id DESC`
      )
      .all(campaignId);

    return sendSuccess(res, 200, 'Campaign updates retrieved successfully', updates);
  } catch (err) {
    return next(err);
  }
}

function getCampaignUpdateById(req, res, next) {
  try {
    const db = getDb();
    const update = db
      .prepare(
        `SELECT cu.*, c.title AS campaign_title, u.name AS author_name
         FROM campaign_updates cu
         INNER JOIN campaigns c ON cu.campaign_id = c.id
         INNER JOIN users u ON cu.author_id = u.id
         WHERE cu.id = ?`
      )
      .get(Number(req.params.id));

    if (!update) {
      return next(new AppError(404, 'Campaign update not found'));
    }

    return sendSuccess(res, 200, 'Campaign update retrieved successfully', update);
  } catch (err) {
    return next(err);
  }
}

function updateCampaignUpdate(req, res, next) {
  try {
    const db = getDb();
    const updateId = Number(req.params.id);

    const existing = db
      .prepare(
        `SELECT cu.*, n.coordinator_id
         FROM campaign_updates cu
         INNER JOIN campaigns c ON cu.campaign_id = c.id
         INNER JOIN ngos n ON c.ngo_id = n.id
         WHERE cu.id = ?`
      )
      .get(updateId);

    if (!existing) {
      return next(new AppError(404, 'Campaign update not found'));
    }

    if (req.user.role !== 'admin' && existing.coordinator_id !== req.user.id) {
      return next(new AppError(403, 'You can only edit updates for your own NGO campaigns'));
    }

    db.prepare(
      `UPDATE campaign_updates
       SET title = ?, content = ?, milestone_percent = ?
       WHERE id = ?`
    ).run(
      req.body.title !== undefined ? req.body.title.trim() : existing.title,
      req.body.content !== undefined ? req.body.content.trim() : existing.content,
      req.body.milestonePercent !== undefined ? req.body.milestonePercent : existing.milestone_percent,
      updateId
    );

    const updated = db.prepare('SELECT * FROM campaign_updates WHERE id = ?').get(updateId);
    return sendSuccess(res, 200, 'Campaign update edited successfully', updated);
  } catch (err) {
    return next(err);
  }
}

function deleteCampaignUpdate(req, res, next) {
  try {
    const db = getDb();
    const updateId = Number(req.params.id);

    const existing = db
      .prepare(
        `SELECT cu.*, n.coordinator_id
         FROM campaign_updates cu
         INNER JOIN campaigns c ON cu.campaign_id = c.id
         INNER JOIN ngos n ON c.ngo_id = n.id
         WHERE cu.id = ?`
      )
      .get(updateId);

    if (!existing) {
      return next(new AppError(404, 'Campaign update not found'));
    }

    if (req.user.role !== 'admin' && existing.coordinator_id !== req.user.id) {
      return next(new AppError(403, 'You can only delete updates for your own NGO campaigns'));
    }

    db.prepare('DELETE FROM campaign_updates WHERE id = ?').run(updateId);
    return sendSuccess(res, 204, 'Campaign update deleted');
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  createCampaignUpdate,
  getAllCampaignUpdates,
  getUpdatesByCampaign,
  getCampaignUpdateById,
  updateCampaignUpdate,
  deleteCampaignUpdate,
};
