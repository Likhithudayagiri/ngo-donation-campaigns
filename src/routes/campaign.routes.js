const express = require('express');
const campaignController = require('../controllers/campaign.controller');
const donationController = require('../controllers/donation.controller');
const authenticate = require('../middleware/auth.middleware');
const authorize = require('../middleware/role.middleware');
const {
  validateObjectIdParam,
  validateCreateCampaign,
  validateUpdateCampaign,
  validateCampaignStatus,
  validateCampaignQuery,
  validateMaskCsvRequest,
} = require('../middleware/validate.middleware');

const router = express.Router();

router.use(authenticate);

router.post('/', authorize('ngo_coordinator', 'admin'), validateCreateCampaign, campaignController.createCampaign);
router.get('/', authorize('admin', 'ngo_coordinator', 'donor'), validateCampaignQuery, campaignController.getAllCampaigns);
router.get(
  '/:id/details',
  authorize('admin', 'ngo_coordinator', 'donor'),
  validateObjectIdParam('id'),
  campaignController.getCampaignDetails
);
router.get(
  '/:id/donations/export',
  authorize('admin', 'ngo_coordinator'),
  validateObjectIdParam('id'),
  donationController.exportCampaignDonationsCsv
);
router.post(
  '/:id/donations/mask-csv',
  authorize('admin', 'ngo_coordinator'),
  validateObjectIdParam('id'),
  validateMaskCsvRequest,
  donationController.maskDonationsCsvFile
);
router.get(
  '/:id',
  authorize('admin', 'ngo_coordinator', 'donor'),
  validateObjectIdParam('id'),
  campaignController.getCampaignById
);
router.put(
  '/:id',
  authorize('ngo_coordinator', 'admin'),
  validateObjectIdParam('id'),
  validateUpdateCampaign,
  campaignController.updateCampaign
);
router.patch(
  '/:id/status',
  authorize('ngo_coordinator', 'admin'),
  validateObjectIdParam('id'),
  validateCampaignStatus,
  campaignController.updateCampaignStatus
);
router.delete(
  '/:id',
  authorize('ngo_coordinator', 'admin'),
  validateObjectIdParam('id'),
  campaignController.deleteCampaign
);

module.exports = router;
