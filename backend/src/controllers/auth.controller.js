const authService = require('../services/authService');
const { logAction } = require('../middleware/auditLogger');

/**
 * POST /api/auth/login
 * Public route
 */
const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const result = await authService.login(email, password);

    await logAction({
      userId: result.user._id,
      action: 'LOGIN',
      resource: 'Auth',
      req,
    });

    res.status(200).json({
      success: true,
      message: 'Login successful.',
      data: result,
    });
  } catch (error) {
    await logAction({
      action: 'LOGIN_FAILED',
      resource: 'Auth',
      metadata: { email: req.body?.email },
      req,
      status: 'failure',
    });
    next(error);
  }
};

/**
 * GET /api/auth/me
 * Protected route
 */
const getMe = async (req, res, next) => {
  try {
    res.status(200).json({
      success: true,
      data: { user: req.user },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/auth/change-password
 * Protected route
 */
const changePassword = async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;
    const result = await authService.changePassword(req.user._id, currentPassword, newPassword);

    await logAction({
      userId: req.user._id,
      action: 'CHANGE_PASSWORD',
      resource: 'Auth',
      req,
    });

    res.status(200).json({ success: true, ...result });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/auth/register (Admin only — creates users)
 */
const register = async (req, res, next) => {
  try {
    const user = await authService.createUser(req.body);

    await logAction({
      userId: req.user._id,
      action: 'CREATE_USER',
      resource: 'User',
      resourceId: user._id,
      metadata: { role: user.role, email: user.email },
      req,
    });

    res.status(201).json({
      success: true,
      message: 'User created successfully.',
      data: { user },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/auth/logout
 * (JWT is stateless; client discards token. Log the event.)
 */
const logout = async (req, res, next) => {
  try {
    await logAction({
      userId: req.user._id,
      action: 'LOGOUT',
      resource: 'Auth',
      req,
    });
    res.status(200).json({ success: true, message: 'Logged out successfully.' });
  } catch (error) {
    next(error);
  }
};

module.exports = { login, getMe, changePassword, register, logout };
