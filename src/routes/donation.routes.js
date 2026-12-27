const express = require('express');
const donationController = require('../controllers/donation.controller');
const authenticate = require('../middleware/auth.middleware');
const authorize = require('../middleware/role.middleware');
const {
  validateObjectIdParam,
  validateCreateDonation,
  validateUpdateDonation,
} = require('../middleware/validate.middleware');

const router = express.Router();

router.use(authenticate);

router.post('/', authorize('donor'), validateCreateDonation, donationController.createDonation);
router.get('/', authorize('admin', 'ngo_coordinator', 'donor'), donationController.getAllDonations);
router.get(
  '/campaign/:campaignId',
  authorize('admin', 'ngo_coordinator'),
  validateObjectIdParam('campaignId'),
  donationController.getDonationsByCampaign
);
router.get(
  '/:id',
  authorize('admin', 'ngo_coordinator', 'donor'),
  validateObjectIdParam('id'),
  donationController.getDonationById
);
router.put(
  '/:id',
  authorize('donor', 'admin'),
  validateObjectIdParam('id'),
  validateUpdateDonation,
  donationController.updateDonation
);
router.delete('/:id', authorize('admin'), validateObjectIdParam('id'), donationController.deleteDonation);

module.exports = router;
