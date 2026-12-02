import api from './api';

const authService = {
  /**
   * Login with email/password. Returns { token, user }.
   */
  login: async (email, password) => {
    const response = await api.post('/auth/login', { email, password });
    return response.data.data;
  },

  /**
   * Get current authenticated user.
   */
  getMe: async () => {
    const response = await api.get('/auth/me');
    return response.data.data.user;
  },

  /**
   * Change password for the current user.
   */
  changePassword: async (currentPassword, newPassword, confirmPassword) => {
    const response = await api.post('/auth/change-password', {
      currentPassword,
      newPassword,
      confirmPassword,
    });
    return response.data;
  },

  /**
   * Logout (clears local state, notifies server).
   */
  logout: async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      // Silently ignore — we always clear local state
    }
  },

  /**
   * Register a new user (admin only).
   */
  registerUser: async (userData) => {
    const response = await api.post('/auth/register', userData);
    return response.data.data.user;
  },
};

export default authService;
