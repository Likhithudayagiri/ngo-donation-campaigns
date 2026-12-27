const Campaign = require('../models/campaign.model');
const Ngo = require('../models/ngo.model');
const Donation = require('../models/donation.model');
const CampaignUpdate = require('../models/campaignUpdate.model');
const AppError = require('../utils/AppError');
const { sendSuccess } = require('../utils/response');

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function createCampaign(req, res, next) {
  try {
    const { ngoId, title, description, cause, city, targetAmount, startDate, endDate, status = 'active' } = req.body;

    const ngo = await Ngo.findById(ngoId);
    if (!ngo) {
      return next(new AppError(404, 'Referenced NGO not found'));
    }

    if (req.user.role === 'ngo_coordinator' && ngo.coordinator.toString() !== req.user.id) {
      return next(new AppError(403, 'You can only create campaigns for your own NGO'));
    }

    if (!ngo.isVerified) {
      return next(new AppError(403, 'NGO must be verified by an admin before launching a campaign'));
    }

    const created = await Campaign.create({
      ngo: ngoId,
      createdBy: req.user.id,
      title: title.trim(),
      description: description.trim(),
      cause: cause.trim(),
      city: city.trim(),
      targetAmount,
      startDate: new Date(startDate),
      endDate: new Date(endDate),
      status,
    });

    const campaign = await Campaign.findById(created._id).populate(
      'ngo',
      'name registrationNumber city isVerified verificationStatus'
    );

    return sendSuccess(res, 201, 'Campaign created successfully', campaign);
  } catch (err) {
    return next(err);
  }
}

async function getAllCampaigns(req, res, next) {
  try {
    const {
      search,
      title,
      cause,
      city,
      minPercentFunded,
      maxPercentFunded,
      sortBy = 'createdAt',
      order = 'desc',
      page = 1,
      limit = 10,
    } = req.query;

    const matchStage = {};

    const titleQuery = search || title;
    if (titleQuery && String(titleQuery).trim()) {
      matchStage.title = { $regex: escapeRegex(String(titleQuery).trim()), $options: 'i' };
    }

    if (cause && String(cause).trim()) {
      matchStage.cause = { $regex: `^${escapeRegex(String(cause).trim())}$`, $options: 'i' };
    }

    if (city && String(city).trim()) {
      matchStage.city = { $regex: `^${escapeRegex(String(city).trim())}$`, $options: 'i' };
    }

    const percentFilter = {};
    if (minPercentFunded !== undefined) {
      percentFilter.$gte = Number(minPercentFunded);
    }
    if (maxPercentFunded !== undefined) {
      percentFilter.$lte = Number(maxPercentFunded);
    }

    const sortFieldMap = {
      target: 'targetAmount',
      targetAmount: 'targetAmount',
      raisedAmount: 'raisedAmount',
      endDate: 'endDate',
      createdAt: 'createdAt',
    };
    const sortField = sortFieldMap[sortBy] || 'createdAt';
    const sortDir = String(order).toLowerCase() === 'asc' ? 1 : -1;

    const pageNum = Number(page) || 1;
    const limitNum = Number(limit) || 10;
    const skip = (pageNum - 1) * limitNum;

    const pipeline = [
      { $match: matchStage },
      {
        $addFields: {
          percentFunded: {
            $cond: [
              { $gt: ['$targetAmount', 0] },
              { $round: [{ $multiply: [{ $divide: ['$raisedAmount', '$targetAmount'] }, 100] }, 2] },
              0,
            ],
          },
        },
      },
    ];

    if (Object.keys(percentFilter).length > 0) {
      pipeline.push({ $match: { percentFunded: percentFilter } });
    }

    pipeline.push(
      { $sort: { [sortField]: sortDir, _id: -1 } },
      {
        $facet: {
          items: [{ $skip: skip }, { $limit: limitNum }],
          totalCount: [{ $count: 'count' }],
        },
      }
    );

    const [aggResult] = await Campaign.aggregate(pipeline);
    const rawItems = aggResult ? aggResult.items : [];
    const total = aggResult && aggResult.totalCount[0] ? aggResult.totalCount[0].count : 0;

    const populated = await Campaign.populate(rawItems, {
      path: 'ngo',
      select: 'name registrationNumber city isVerified verificationStatus',
    });

    const totalPages = Math.ceil(total / limitNum);

    return sendSuccess(res, 200, 'Campaigns retrieved successfully', populated, {
      total,
      page: pageNum,
      limit: limitNum,
      totalPages,
      hasNextPage: pageNum < totalPages,
      hasPrevPage: pageNum > 1,
    });
  } catch (err) {
    return next(err);
  }
}

async function getCampaignById(req, res, next) {
  try {
    const campaign = await Campaign.findById(req.params.id)
      .populate('ngo', 'name registrationNumber city isVerified verificationStatus')
      .populate('createdBy', 'name email');

    if (!campaign) {
      return next(new AppError(404, 'Campaign not found'));
    }

    return sendSuccess(res, 200, 'Campaign retrieved successfully', campaign);
  } catch (err) {
    return next(err);
  }
}

async function getCampaignDetails(req, res, next) {
  try {
    const campaign = await Campaign.findById(req.params.id)
      .populate({
        path: 'ngo',
        select: 'name registrationNumber city isVerified verificationStatus coordinator',
        populate: { path: 'coordinator', select: 'name email' },
      })
      .populate('createdBy', 'name email');

    if (!campaign) {
      return next(new AppError(404, 'Campaign not found'));
    }

    const [totalDonations, updates] = await Promise.all([
      Donation.countDocuments({ campaign: campaign._id, status: 'completed' }),
      CampaignUpdate.find({ campaign: campaign._id })
        .populate('author', 'name email')
        .sort({ createdAt: -1 }),
    ]);

    return sendSuccess(res, 200, 'Campaign details retrieved successfully', {
      ...campaign.toObject(),
      totalDonations,
      updates,
    });
  } catch (err) {
    return next(err);
  }
}

async function updateCampaign(req, res, next) {
  try {
    const existing = await Campaign.findById(req.params.id).populate('ngo');
    if (!existing) {
      return next(new AppError(404, 'Campaign not found'));
    }

    if (req.user.role !== 'admin' && existing.ngo.coordinator.toString() !== req.user.id) {
      return next(new AppError(403, 'You can only update campaigns belonging to your NGO'));
    }

    if (req.body.status === 'active' && !existing.ngo.isVerified) {
      return next(new AppError(403, 'Cannot activate campaign for an unverified NGO'));
    }

    if (req.body.title !== undefined) existing.title = req.body.title.trim();
    if (req.body.description !== undefined) existing.description = req.body.description.trim();
    if (req.body.cause !== undefined) existing.cause = req.body.cause.trim();
    if (req.body.city !== undefined) existing.city = req.body.city.trim();
    if (req.body.targetAmount !== undefined) existing.targetAmount = req.body.targetAmount;
    if (req.body.startDate !== undefined) existing.startDate = new Date(req.body.startDate);
    if (req.body.endDate !== undefined) existing.endDate = new Date(req.body.endDate);
    if (req.body.status !== undefined) existing.status = req.body.status;

    await existing.save();
    const updated = await Campaign.findById(existing._id).populate(
      'ngo',
      'name registrationNumber city isVerified verificationStatus'
    );

    return sendSuccess(res, 200, 'Campaign updated successfully', updated);
  } catch (err) {
    return next(err);
  }
}

async function updateCampaignStatus(req, res, next) {
  try {
    const { status } = req.body;
    const existing = await Campaign.findById(req.params.id).populate('ngo');

    if (!existing) {
      return next(new AppError(404, 'Campaign not found'));
    }

    if (req.user.role !== 'admin' && existing.ngo.coordinator.toString() !== req.user.id) {
      return next(new AppError(403, 'You can only change status of your own NGO campaigns'));
    }

    if (status === 'active' && !existing.ngo.isVerified) {
      return next(new AppError(403, 'NGO must be verified before activating a campaign'));
    }

    existing.status = status;
    await existing.save();

    return sendSuccess(res, 200, 'Campaign status updated successfully', existing);
  } catch (err) {
    return next(err);
  }
}

async function deleteCampaign(req, res, next) {
  try {
    const existing = await Campaign.findById(req.params.id).populate('ngo');
    if (!existing) {
      return next(new AppError(404, 'Campaign not found'));
    }

    if (req.user.role !== 'admin' && existing.ngo.coordinator.toString() !== req.user.id) {
      return next(new AppError(403, 'You can only delete campaigns belonging to your NGO'));
    }

    await existing.deleteOne();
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
