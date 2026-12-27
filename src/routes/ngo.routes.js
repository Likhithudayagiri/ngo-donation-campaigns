const express = require('express');
const ngoController = require('../controllers/ngo.controller');
const authenticate = require('../middleware/auth.middleware');
const authorize = require('../middleware/role.middleware');
const {
  validateObjectIdParam,
  validateCreateNgo,
  validateUpdateNgo,
  validateVerifyNgo,
} = require('../middleware/validate.middleware');

const router = express.Router();

router.use(authenticate);

router.post('/', authorize('ngo_coordinator', 'admin'), validateCreateNgo, ngoController.createNgo);
router.get('/', authorize('admin', 'ngo_coordinator', 'donor'), ngoController.getAllNgos);
router.get('/:id', authorize('admin', 'ngo_coordinator', 'donor'), validateObjectIdParam('id'), ngoController.getNgoById);
router.put(
  '/:id',
  authorize('ngo_coordinator', 'admin'),
  validateObjectIdParam('id'),
  validateUpdateNgo,
  ngoController.updateNgo
);
router.patch(
  '/:id/verify',
  authorize('admin'),
  validateObjectIdParam('id'),
  validateVerifyNgo,
  ngoController.verifyNgo
);
router.delete('/:id', authorize('ngo_coordinator', 'admin'), validateObjectIdParam('id'), ngoController.deleteNgo);

module.exports = router;
