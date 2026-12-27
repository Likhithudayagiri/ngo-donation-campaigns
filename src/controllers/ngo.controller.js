const { getDb } = require('../config/db');
const AppError = require('../utils/AppError');
const { sendSuccess } = require('../utils/response');

function createNgo(req, res, next) {
  try {
    const db = getDb();
    const { name, registrationNumber, email, city, description } = req.body;
    const regNo = registrationNumber.trim().toUpperCase();

    const existing = db.prepare('SELECT id FROM ngos WHERE registration_number = ?').get(regNo);
    if (existing) {
      return next(new AppError(409, 'An NGO with this registration number already exists'));
    }

    const result = db
      .prepare(
        `INSERT INTO ngos (name, registration_number, email, city, description, coordinator_id)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(name.trim(), regNo, email.trim().toLowerCase(), city.trim(), description.trim(), req.user.id);

    const ngo = db
      .prepare(
        `SELECT n.*, u.name AS coordinator_name, u.email AS coordinator_email
         FROM ngos n
         INNER JOIN users u ON n.coordinator_id = u.id
         WHERE n.id = ?`
      )
      .get(Number(result.lastInsertRowid));

    return sendSuccess(res, 201, 'NGO created and awaiting admin verification', ngo);
  } catch (err) {
    return next(err);
  }
}

function getAllNgos(req, res, next) {
  try {
    const db = getDb();
    const ngos = db
      .prepare(
        `SELECT n.*, u.name AS coordinator_name, u.email AS coordinator_email
         FROM ngos n
         INNER JOIN users u ON n.coordinator_id = u.id
         ORDER BY n.created_at DESC, n.id DESC`
      )
      .all();

    return sendSuccess(res, 200, 'NGOs retrieved successfully', ngos);
  } catch (err) {
    return next(err);
  }
}

function getNgoById(req, res, next) {
  try {
    const db = getDb();
    const ngo = db
      .prepare(
        `SELECT n.*, u.name AS coordinator_name, u.email AS coordinator_email
         FROM ngos n
         INNER JOIN users u ON n.coordinator_id = u.id
         WHERE n.id = ?`
      )
      .get(Number(req.params.id));

    if (!ngo) {
      return next(new AppError(404, 'NGO not found'));
    }

    return sendSuccess(res, 200, 'NGO retrieved successfully', ngo);
  } catch (err) {
    return next(err);
  }
}

function updateNgo(req, res, next) {
  try {
    const db = getDb();
    const ngoId = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM ngos WHERE id = ?').get(ngoId);

    if (!existing) {
      return next(new AppError(404, 'NGO not found'));
    }

    if (req.user.role !== 'admin' && existing.coordinator_id !== req.user.id) {
      return next(new AppError(403, 'You can only update your own NGO'));
    }

    const updatedName = req.body.name !== undefined ? req.body.name.trim() : existing.name;
    const updatedEmail = req.body.email !== undefined ? req.body.email.trim().toLowerCase() : existing.email;
    const updatedCity = req.body.city !== undefined ? req.body.city.trim() : existing.city;
    const updatedDescription =
      req.body.description !== undefined ? req.body.description.trim() : existing.description;

    db.prepare(
      `UPDATE ngos
       SET name = ?, email = ?, city = ?, description = ?
       WHERE id = ?`
    ).run(updatedName, updatedEmail, updatedCity, updatedDescription, ngoId);

    const updated = db.prepare('SELECT * FROM ngos WHERE id = ?').get(ngoId);
    return sendSuccess(res, 200, 'NGO updated successfully', updated);
  } catch (err) {
    return next(err);
  }
}

function verifyNgo(req, res, next) {
  try {
    const db = getDb();
    const ngoId = Number(req.params.id);
    const { verificationStatus } = req.body;

    const existing = db.prepare('SELECT * FROM ngos WHERE id = ?').get(ngoId);
    if (!existing) {
      return next(new AppError(404, 'NGO not found'));
    }

    const isVerified = verificationStatus === 'verified' ? 1 : 0;
    db.prepare(
      `UPDATE ngos
       SET is_verified = ?, verification_status = ?, verified_by = ?, verified_at = datetime('now')
       WHERE id = ?`
    ).run(isVerified, verificationStatus, req.user.id, ngoId);

    const updated = db.prepare('SELECT * FROM ngos WHERE id = ?').get(ngoId);
    return sendSuccess(res, 200, `NGO ${verificationStatus} successfully`, updated);
  } catch (err) {
    return next(err);
  }
}

function deleteNgo(req, res, next) {
  try {
    const db = getDb();
    const ngoId = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM ngos WHERE id = ?').get(ngoId);

    if (!existing) {
      return next(new AppError(404, 'NGO not found'));
    }

    if (req.user.role !== 'admin' && existing.coordinator_id !== req.user.id) {
      return next(new AppError(403, 'You can only delete your own NGO'));
    }

    db.prepare('DELETE FROM ngos WHERE id = ?').run(ngoId);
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
