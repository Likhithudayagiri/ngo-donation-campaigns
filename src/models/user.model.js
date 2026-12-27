const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'name is required'],
      trim: true,
      minlength: [2, 'name must be at least 2 characters'],
    },
    email: {
      type: String,
      required: [true, 'email is required'],
      unique: true,
      trim: true,
      lowercase: true,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'valid email is required'],
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    role: {
      type: String,
      enum: {
        values: ['admin', 'ngo_coordinator', 'donor'],
        message: 'role must be admin, ngo_coordinator, or donor',
      },
      default: 'donor',
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('User', userSchema);
