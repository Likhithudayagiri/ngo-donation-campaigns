const mongoose = require('mongoose');

const campaignUpdateSchema = new mongoose.Schema(
  {
    campaign: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Campaign',
      required: [true, 'campaign is required'],
      index: true,
    },
    author: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'author is required'],
    },
    title: {
      type: String,
      required: [true, 'title is required'],
      trim: true,
      minlength: [3, 'title must be at least 3 characters'],
    },
    content: {
      type: String,
      required: [true, 'content is required'],
      trim: true,
      minlength: [5, 'content must be at least 5 characters'],
    },
    milestonePercent: {
      type: Number,
      default: 0,
      min: [0, 'milestonePercent cannot be negative'],
      max: [100, 'milestonePercent cannot exceed 100'],
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('CampaignUpdate', campaignUpdateSchema);
