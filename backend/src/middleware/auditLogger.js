const AuditLog = require('../models/AuditLog');

/**
 * Async audit logger — does NOT block the request.
 */
const logAction = async ({ userId, action, resource, resourceId, metadata, req, status = 'success' }) => {
  try {
    await AuditLog.create({
      userId: userId || null,
      action,
      resource,
      resourceId: resourceId || null,
      metadata: metadata || {},
      ipAddress: req?.ip || 'unknown',
      userAgent: req?.headers?.['user-agent'] || 'unknown',
      status,
    });
  } catch (err) {
    // Audit logging must never break the main flow
    console.error('Audit log error:', err.message);
  }
};

module.exports = { logAction };
