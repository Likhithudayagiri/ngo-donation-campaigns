const express = require('express');
const receiptController = require('../controllers/receipt.controller');
const authenticate = require('../middleware/auth.middleware');
const authorize = require('../middleware/role.middleware');
const {
  validatePositiveIntParam,
  validateCreateReceipt,
  validateUpdateReceipt,
} = require('../middleware/validate.middleware');

const router = express.Router();

router.use(authenticate);

router.post('/', authorize('admin', 'ngo_coordinator', 'donor'), validateCreateReceipt, receiptController.createReceipt);
router.get('/', authorize('admin', 'ngo_coordinator', 'donor'), receiptController.getAllReceipts);
router.get(
  '/:id/file',
  authorize('admin', 'ngo_coordinator', 'donor'),
  validatePositiveIntParam('id'),
  receiptController.getReceiptFile
);
router.get(
  '/:id',
  authorize('admin', 'ngo_coordinator', 'donor'),
  validatePositiveIntParam('id'),
  receiptController.getReceiptById
);
router.put(
  '/:id',
  authorize('admin', 'ngo_coordinator'),
  validatePositiveIntParam('id'),
  validateUpdateReceipt,
  receiptController.updateReceipt
);
router.delete('/:id', authorize('admin'), validatePositiveIntParam('id'), receiptController.deleteReceipt);

module.exports = router;
