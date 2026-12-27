const mongoose = require('mongoose');

const campaignSchema = new mongoose.Schema(
  {
    ngo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Ngo',
      required: [true, 'ngo is required'],
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    title: {
      type: String,
      required: [true, 'title is required'],
      trim: true,
      minlength: [3, 'title must be at least 3 characters'],
    },
    description: {
      type: String,
      required: [true, 'description is required'],
      trim: true,
      minlength: [5, 'description must be at least 5 characters'],
    },
    cause: {
      type: String,
      required: [true, 'cause is required'],
      trim: true,
      minlength: [2, 'cause must be at least 2 characters'],
      index: true,
    },
    city: {
      type: String,
      required: [true, 'city is required'],
      trim: true,
      minlength: [2, 'city must be at least 2 characters'],
      index: true,
    },
    targetAmount: {
      type: Number,
      required: [true, 'targetAmount is required'],
      min: [1, 'targetAmount must be greater than 0'],
    },
    raisedAmount: {
      type: Number,
      default: 0,
      min: [0, 'raisedAmount cannot be negative'],
    },
    startDate: {
      type: Date,
      required: [true, 'startDate is required'],
    },
    endDate: {
      type: Date,
      required: [true, 'endDate is required'],
      validate: {
        validator: function (val) {
          return !this.startDate || val > this.startDate;
        },
        message: 'endDate must be after startDate',
      },
    },
    status: {
      type: String,
      enum: ['draft', 'active', 'completed', 'closed'],
      default: 'active',
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

campaignSchema.virtual('percentFunded').get(function () {
  if (!this.targetAmount || this.targetAmount <= 0) return 0;
  return Number(((this.raisedAmount * 100) / this.targetAmount).toFixed(2));
});

module.exports = mongoose.model('Campaign', campaignSchema);
