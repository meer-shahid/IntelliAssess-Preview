const express = require('express');
const router = express.Router();
const authController = require('../controllers/auth.controller');
const { authenticate } = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');
const { validate } = require('../middleware/validate');
const {
  loginValidator,
  changePasswordValidator,
  createUserValidator,
} = require('../validators/auth.validator');

// Public
router.post('/login', loginValidator, validate, authController.login);

// Protected — any authenticated user
router.get('/me', authenticate, authController.getMe);
router.post('/change-password', authenticate, changePasswordValidator, validate, authController.changePassword);
router.post('/logout', authenticate, authController.logout);

// Admin only — create new users
router.post('/register', authenticate, authorize('admin'), createUserValidator, validate, authController.register);

module.exports = router;
