const { createError } = require('./errorHandler');

/**
 * Role-Based Access Control middleware.
 * Usage: authorize('admin', 'teacher')
 */
const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return next(createError(401, 'Authentication required.'));
    }
    if (!roles.includes(req.user.role)) {
      return next(
        createError(
          403,
          `Access denied. Required role(s): ${roles.join(', ')}. Your role: ${req.user.role}`
        )
      );
    }
    next();
  };
};

module.exports = { authorize };
