const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { getDb } = require('../config/db');
const env = require('../config/env');
const AppError = require('../utils/AppError');
const { sendSuccess } = require('../utils/response');

async function register(req, res, next) {
  try {
    const db = getDb();
    const { name, email, password, role = 'donor' } = req.body;
    const normalizedEmail = email.trim().toLowerCase();

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
    if (existing) {
      return next(new AppError(409, 'A user with this email already exists'));
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const result = db
      .prepare('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)')
      .run(name.trim(), normalizedEmail, passwordHash, role);

    const user = db
      .prepare('SELECT id, name, email, role, created_at FROM users WHERE id = ?')
      .get(Number(result.lastInsertRowid));

    return sendSuccess(res, 201, 'User registered successfully', { user });
  } catch (err) {
    return next(err);
  }
}

async function login(req, res, next) {
  try {
    const db = getDb();
    const { email, password } = req.body;
    const normalizedEmail = email.trim().toLowerCase();

    const user = db
      .prepare('SELECT id, name, email, password_hash, role, created_at FROM users WHERE email = ?')
      .get(normalizedEmail);

    if (!user) {
      return next(new AppError(401, 'Invalid email or password'));
    }

    const passwordMatches = await bcrypt.compare(password, user.password_hash);
    if (!passwordMatches) {
      return next(new AppError(401, 'Invalid email or password'));
    }

    const token = jwt.sign(
      { id: user.id, email: user.email, role: user.role, name: user.name },
      env.jwtSecret,
      { expiresIn: env.jwtExpiresIn }
    );

    return sendSuccess(res, 200, 'Login successful', {
      token,
      expiresIn: env.jwtExpiresIn,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        created_at: user.created_at,
      },
    });
  } catch (err) {
    return next(err);
  }
}

function getMe(req, res, next) {
  try {
    const db = getDb();
    const user = db
      .prepare('SELECT id, name, email, role, created_at FROM users WHERE id = ?')
      .get(req.user.id);

    if (!user) {
      return next(new AppError(404, 'Authenticated user not found'));
    }

    return sendSuccess(res, 200, 'Authenticated user fetched', { user });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  register,
  login,
  getMe,
};
