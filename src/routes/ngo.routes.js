const express = require('express');
const ngoController = require('../controllers/ngo.controller');
const authenticate = require('../middleware/auth.middleware');
const authorize = require('../middleware/role.middleware');
const {
  validatePositiveIntParam,
  validateCreateNgo,
  validateUpdateNgo,
  validateVerifyNgo,
} = require('../middleware/validate.middleware');

const router = express.Router();

router.use(authenticate);

router.post('/', authorize('ngo_coordinator', 'admin'), validateCreateNgo, ngoController.createNgo);
router.get('/', authorize('admin', 'ngo_coordinator', 'donor'), ngoController.getAllNgos);
router.get('/:id', authorize('admin', 'ngo_coordinator', 'donor'), validatePositiveIntParam('id'), ngoController.getNgoById);
router.put(
  '/:id',
  authorize('ngo_coordinator', 'admin'),
  validatePositiveIntParam('id'),
  validateUpdateNgo,
  ngoController.updateNgo
);
router.patch(
  '/:id/verify',
  authorize('admin'),
  validatePositiveIntParam('id'),
  validateVerifyNgo,
  ngoController.verifyNgo
);
router.delete('/:id', authorize('ngo_coordinator', 'admin'), validatePositiveIntParam('id'), ngoController.deleteNgo);

module.exports = router;
