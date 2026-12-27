const express = require('express');
const authController = require('../controllers/auth.controller');
const authenticate = require('../middleware/auth.middleware');
const authorize = require('../middleware/role.middleware');
const { validateRegister, validateLogin } = require('../middleware/validate.middleware');

const router = express.Router();

router.post('/register', validateRegister, authController.register);
router.post('/login', validateLogin, authController.login);
router.get('/me', authenticate, authorize('admin', 'ngo_coordinator', 'donor'), authController.getMe);

module.exports = router;
