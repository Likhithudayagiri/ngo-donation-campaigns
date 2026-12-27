const Campaign = require('../models/campaign.model');
const CampaignUpdate = require('../models/campaignUpdate.model');
const AppError = require('../utils/AppError');
const { sendSuccess } = require('../utils/response');

async function createCampaignUpdate(req, res, next) {
  try {
    const { campaignId, title, content, milestonePercent = 0 } = req.body;

    const campaign = await Campaign.findById(campaignId).populate('ngo');
    if (!campaign) {
      return next(new AppError(404, 'Campaign not found'));
    }

    if (req.user.role !== 'admin' && campaign.ngo.coordinator.toString() !== req.user.id) {
      return next(new AppError(403, 'You can only post updates for your own NGO campaigns'));
    }

    const created = await CampaignUpdate.create({
      campaign: campaign._id,
      author: req.user.id,
      title: title.trim(),
      content: content.trim(),
      milestonePercent,
    });

    const populated = await CampaignUpdate.findById(created._id)
      .populate('campaign', 'title')
      .populate('author', 'name email');

    return sendSuccess(res, 201, 'Campaign update posted successfully', populated);
  } catch (err) {
    return next(err);
  }
}

async function getAllCampaignUpdates(_req, res, next) {
  try {
    const updates = await CampaignUpdate.find()
      .populate('campaign', 'title')
      .populate('author', 'name email')
      .sort({ createdAt: -1 });

    return sendSuccess(res, 200, 'Campaign updates retrieved successfully', updates);
  } catch (err) {
    return next(err);
  }
}

async function getUpdatesByCampaign(req, res, next) {
  try {
    const campaign = await Campaign.findById(req.params.campaignId);
    if (!campaign) {
      return next(new AppError(404, 'Campaign not found'));
    }

    const updates = await CampaignUpdate.find({ campaign: campaign._id })
      .populate('campaign', 'title')
      .populate('author', 'name email')
      .sort({ createdAt: -1 });

    return sendSuccess(res, 200, 'Campaign updates retrieved successfully', updates);
  } catch (err) {
    return next(err);
  }
}

async function getCampaignUpdateById(req, res, next) {
  try {
    const update = await CampaignUpdate.findById(req.params.id)
      .populate('campaign', 'title')
      .populate('author', 'name email');

    if (!update) {
      return next(new AppError(404, 'Campaign update not found'));
    }

    return sendSuccess(res, 200, 'Campaign update retrieved successfully', update);
  } catch (err) {
    return next(err);
  }
}

async function updateCampaignUpdate(req, res, next) {
  try {
    const existing = await CampaignUpdate.findById(req.params.id).populate({
      path: 'campaign',
      populate: { path: 'ngo' },
    });

    if (!existing) {
      return next(new AppError(404, 'Campaign update not found'));
    }

    if (req.user.role !== 'admin' && existing.campaign.ngo.coordinator.toString() !== req.user.id) {
      return next(new AppError(403, 'You can only edit updates for your own NGO campaigns'));
    }

    if (req.body.title !== undefined) existing.title = req.body.title.trim();
    if (req.body.content !== undefined) existing.content = req.body.content.trim();
    if (req.body.milestonePercent !== undefined) existing.milestonePercent = req.body.milestonePercent;

    await existing.save();
    return sendSuccess(res, 200, 'Campaign update edited successfully', existing);
  } catch (err) {
    return next(err);
  }
}

async function deleteCampaignUpdate(req, res, next) {
  try {
    const existing = await CampaignUpdate.findById(req.params.id).populate({
      path: 'campaign',
      populate: { path: 'ngo' },
    });

    if (!existing) {
      return next(new AppError(404, 'Campaign update not found'));
    }

    if (req.user.role !== 'admin' && existing.campaign.ngo.coordinator.toString() !== req.user.id) {
      return next(new AppError(403, 'You can only delete updates for your own NGO campaigns'));
    }

    await existing.deleteOne();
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
