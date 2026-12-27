const Ngo = require('../models/ngo.model');
const AppError = require('../utils/AppError');
const { sendSuccess } = require('../utils/response');

async function createNgo(req, res, next) {
  try {
    const { name, registrationNumber, email, city, description } = req.body;
    const regNo = registrationNumber.trim().toUpperCase();

    const existing = await Ngo.findOne({ registrationNumber: regNo });
    if (existing) {
      return next(new AppError(409, 'An NGO with this registration number already exists'));
    }

    const created = await Ngo.create({
      name: name.trim(),
      registrationNumber: regNo,
      email: email.trim().toLowerCase(),
      city: city.trim(),
      description: description.trim(),
      coordinator: req.user.id,
    });

    const ngo = await Ngo.findById(created._id).populate('coordinator', 'name email role');
    return sendSuccess(res, 201, 'NGO created and awaiting admin verification', ngo);
  } catch (err) {
    return next(err);
  }
}

async function getAllNgos(_req, res, next) {
  try {
    const ngos = await Ngo.find()
      .populate('coordinator', 'name email role')
      .populate('verifiedBy', 'name email')
      .sort({ createdAt: -1 });

    return sendSuccess(res, 200, 'NGOs retrieved successfully', ngos);
  } catch (err) {
    return next(err);
  }
}

async function getNgoById(req, res, next) {
  try {
    const ngo = await Ngo.findById(req.params.id)
      .populate('coordinator', 'name email role')
      .populate('verifiedBy', 'name email');

    if (!ngo) {
      return next(new AppError(404, 'NGO not found'));
    }

    return sendSuccess(res, 200, 'NGO retrieved successfully', ngo);
  } catch (err) {
    return next(err);
  }
}

async function updateNgo(req, res, next) {
  try {
    const existing = await Ngo.findById(req.params.id);
    if (!existing) {
      return next(new AppError(404, 'NGO not found'));
    }

    if (req.user.role !== 'admin' && existing.coordinator.toString() !== req.user.id) {
      return next(new AppError(403, 'You can only update your own NGO'));
    }

    if (req.body.name !== undefined) existing.name = req.body.name.trim();
    if (req.body.email !== undefined) existing.email = req.body.email.trim().toLowerCase();
    if (req.body.city !== undefined) existing.city = req.body.city.trim();
    if (req.body.description !== undefined) existing.description = req.body.description.trim();

    await existing.save();
    const updated = await Ngo.findById(existing._id).populate('coordinator', 'name email role');
    return sendSuccess(res, 200, 'NGO updated successfully', updated);
  } catch (err) {
    return next(err);
  }
}

async function verifyNgo(req, res, next) {
  try {
    const { verificationStatus } = req.body;
    const existing = await Ngo.findById(req.params.id);
    if (!existing) {
      return next(new AppError(404, 'NGO not found'));
    }

    existing.isVerified = verificationStatus === 'verified';
    existing.verificationStatus = verificationStatus;
    existing.verifiedBy = req.user.id;
    existing.verifiedAt = new Date();
    await existing.save();

    const updated = await Ngo.findById(existing._id)
      .populate('coordinator', 'name email')
      .populate('verifiedBy', 'name email');

    return sendSuccess(res, 200, `NGO ${verificationStatus} successfully`, updated);
  } catch (err) {
    return next(err);
  }
}

async function deleteNgo(req, res, next) {
  try {
    const existing = await Ngo.findById(req.params.id);
    if (!existing) {
      return next(new AppError(404, 'NGO not found'));
    }

    if (req.user.role !== 'admin' && existing.coordinator.toString() !== req.user.id) {
      return next(new AppError(403, 'You can only delete your own NGO'));
    }

    await existing.deleteOne();
    return sendSuccess(res, 204, 'NGO deleted');
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  createNgo,
  getAllNgos,
  getNgoById,
  updateNgo,
  verifyNgo,
  deleteNgo,
};
