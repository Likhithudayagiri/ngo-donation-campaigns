const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/user.model');
const env = require('../config/env');
const AppError = require('../utils/AppError');
const { sendSuccess } = require('../utils/response');

async function register(req, res, next) {
  try {
    const { name, email, password, role = 'donor' } = req.body;
    const normalizedEmail = email.trim().toLowerCase();

    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return next(new AppError(409, 'A user with this email already exists'));
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const created = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      passwordHash,
      role,
    });

    const user = {
      id: created._id,
      _id: created._id,
      name: created.name,
      email: created.email,
      role: created.role,
      createdAt: created.createdAt,
    };

    return sendSuccess(res, 201, 'User registered successfully', { user });
  } catch (err) {
    return next(err);
  }
}

async function login(req, res, next) {
  try {
    const { email, password } = req.body;
    const normalizedEmail = email.trim().toLowerCase();

    const user = await User.findOne({ email: normalizedEmail }).select('+passwordHash');
    if (!user) {
      return next(new AppError(401, 'Invalid email or password'));
    }

    const passwordMatches = await bcrypt.compare(password, user.passwordHash);
    if (!passwordMatches) {
      return next(new AppError(401, 'Invalid email or password'));
    }

    const token = jwt.sign(
      { id: user._id.toString(), email: user.email, role: user.role, name: user.name },
      env.jwtSecret,
      { expiresIn: env.jwtExpiresIn }
    );

    return sendSuccess(res, 200, 'Login successful', {
      token,
      expiresIn: env.jwtExpiresIn,
      user: {
        id: user._id,
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        createdAt: user.createdAt,
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function getMe(req, res, next) {
  try {
    const user = await User.findById(req.user.id);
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
