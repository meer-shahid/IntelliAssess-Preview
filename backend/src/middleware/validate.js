const { validationResult } = require('express-validator');
const { createError } = require('./errorHandler');

/**
 * Validates express-validator results and sends structured errors.
 */
const validate = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    const details = errors.array().map(err => ({
      field: err.path || err.param,
      message: err.msg,
      value: err.value,
    }));
    return next(createError(400, 'Validation failed', details));
  }
  next();
};

module.exports = { validate };
