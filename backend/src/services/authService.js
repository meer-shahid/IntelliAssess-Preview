const User = require('../models/User');
const { generateToken } = require('../utils/jwt');
const { createError } = require('../middleware/errorHandler');

/**
 * Authenticate user credentials and return JWT.
 */
const login = async (email, password) => {
  // Explicitly select passwordHash since it is excluded by default
  const user = await User.findOne({ email, isActive: true }).select('+passwordHash');
  if (!user) {
    throw createError(401, 'Invalid email or password.');
  }

  const isMatch = await user.comparePassword(password);
  if (!isMatch) {
    throw createError(401, 'Invalid email or password.');
  }

  // Update last login
  user.lastLogin = new Date();
  await user.save({ validateBeforeSave: false });

  const token = generateToken({ id: user._id, role: user.role, email: user.email });

  return {
    token,
    user: {
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      classIds: user.classIds,
      subjectIds: user.subjectIds,
      lastLogin: user.lastLogin,
    },
  };
};

/**
 * Change authenticated user's password.
 */
const changePassword = async (userId, currentPassword, newPassword) => {
  const user = await User.findById(userId).select('+passwordHash');
  if (!user) {
    throw createError(404, 'User not found.');
  }

  const isMatch = await user.comparePassword(currentPassword);
  if (!isMatch) {
    throw createError(400, 'Current password is incorrect.');
  }

  user.passwordHash = newPassword; // pre-save hook will hash this
  await user.save();

  return { message: 'Password updated successfully.' };
};

/**
 * Create a new user (admin only).
 */
const createUser = async ({ name, email, password, role, classIds = [], subjectIds = [] }) => {
  const existingUser = await User.findOne({ email });
  if (existingUser) {
    throw createError(409, 'A user with this email already exists.');
  }

  const user = await User.create({
    name,
    email,
    passwordHash: password, // pre-save hook hashes this
    role,
    classIds,
    subjectIds,
  });

  return user;
};

/**
 * Get user by ID.
 */
const getUserById = async (userId) => {
  const user = await User.findById(userId);
  if (!user || !user.isActive) {
    throw createError(404, 'User not found.');
  }
  return user;
};

module.exports = { login, changePassword, createUser, getUserById };
