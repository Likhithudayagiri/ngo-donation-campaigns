const express = require('express');
const campaignUpdateController = require('../controllers/campaignUpdate.controller');
const authenticate = require('../middleware/auth.middleware');
const authorize = require('../middleware/role.middleware');
const {
  validatePositiveIntParam,
  validateCreateCampaignUpdate,
  validateUpdateCampaignUpdate,
} = require('../middleware/validate.middleware');

const router = express.Router();

router.use(authenticate);

router.post(
  '/',
  authorize('ngo_coordinator', 'admin'),
  validateCreateCampaignUpdate,
  campaignUpdateController.createCampaignUpdate
);
router.get('/', authorize('admin', 'ngo_coordinator', 'donor'), campaignUpdateController.getAllCampaignUpdates);
router.get(
  '/campaign/:campaignId',
  authorize('admin', 'ngo_coordinator', 'donor'),
  validatePositiveIntParam('campaignId'),
  campaignUpdateController.getUpdatesByCampaign
);
router.get(
  '/:id',
  authorize('admin', 'ngo_coordinator', 'donor'),
  validatePositiveIntParam('id'),
  campaignUpdateController.getCampaignUpdateById
);
router.put(
  '/:id',
  authorize('ngo_coordinator', 'admin'),
  validatePositiveIntParam('id'),
  validateUpdateCampaignUpdate,
  campaignUpdateController.updateCampaignUpdate
);
router.delete(
  '/:id',
  authorize('ngo_coordinator', 'admin'),
  validatePositiveIntParam('id'),
  campaignUpdateController.deleteCampaignUpdate
);

module.exports = router;
