const express = require('express');
const campaignController = require('../controllers/campaign.controller');
const donationController = require('../controllers/donation.controller');
const authenticate = require('../middleware/auth.middleware');
const authorize = require('../middleware/role.middleware');
const {
  validatePositiveIntParam,
  validateCreateCampaign,
  validateUpdateCampaign,
  validateCampaignStatus,
  validateMaskCsvRequest,
} = require('../middleware/validate.middleware');

const router = express.Router();

router.use(authenticate);

router.post('/', authorize('ngo_coordinator', 'admin'), validateCreateCampaign, campaignController.createCampaign);
router.get('/', authorize('admin', 'ngo_coordinator', 'donor'), campaignController.getAllCampaigns);
router.get(
  '/:id/details',
  authorize('admin', 'ngo_coordinator', 'donor'),
  validatePositiveIntParam('id'),
  campaignController.getCampaignDetails
);
router.get(
  '/:id/donations/export',
  authorize('admin', 'ngo_coordinator'),
  validatePositiveIntParam('id'),
  donationController.exportCampaignDonationsCsv
);
router.post(
  '/:id/donations/mask-csv',
  authorize('admin', 'ngo_coordinator'),
  validatePositiveIntParam('id'),
  validateMaskCsvRequest,
  donationController.maskDonationsCsvFile
);
router.get(
  '/:id',
  authorize('admin', 'ngo_coordinator', 'donor'),
  validatePositiveIntParam('id'),
  campaignController.getCampaignById
);
router.put(
  '/:id',
  authorize('ngo_coordinator', 'admin'),
  validatePositiveIntParam('id'),
  validateUpdateCampaign,
  campaignController.updateCampaign
);
router.patch(
  '/:id/status',
  authorize('ngo_coordinator', 'admin'),
  validatePositiveIntParam('id'),
  validateCampaignStatus,
  campaignController.updateCampaignStatus
);
router.delete(
  '/:id',
  authorize('ngo_coordinator', 'admin'),
  validatePositiveIntParam('id'),
  campaignController.deleteCampaign
);

module.exports = router;
