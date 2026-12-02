const { verifyToken } = require('../utils/jwt');
const User = require('../models/User');
const { createError } = require('./errorHandler');

/**
 * Middleware: Verify JWT and attach user to request.
 * Expects Authorization: Bearer <token>
 */
const authenticate = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return next(createError(401, 'Authentication required. Please log in.'));
    }

    const token = authHeader.split(' ')[1];
    if (!token) {
      return next(createError(401, 'Invalid token format.'));
    }

    const decoded = verifyToken(token);

    const user = await User.findById(decoded.id).select('-passwordHash');
    if (!user) {
      return next(createError(401, 'User no longer exists.'));
    }

    if (!user.isActive) {
      return next(createError(403, 'Your account has been deactivated. Contact admin.'));
    }

    req.user = user;
    next();
  } catch (error) {
    if (error.name === 'JsonWebTokenError') {
      return next(createError(401, 'Invalid token. Please log in again.'));
    }
    if (error.name === 'TokenExpiredError') {
      return next(createError(401, 'Token expired. Please log in again.'));
    }
    next(error);
  }
};

module.exports = { authenticate };
