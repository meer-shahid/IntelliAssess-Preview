import { create } from 'zustand';
import authService from '../services/authService';

/**
 * Auth Store — manages authentication state globally.
 * Persists token + user to localStorage for page refresh.
 */
const useAuthStore = create((set, get) => ({
  // State
  user: JSON.parse(localStorage.getItem('ia_user') || 'null'),
  token: localStorage.getItem('ia_token') || null,
  isLoading: false,
  error: null,
  isInitialized: false,

  // Actions
  login: async (email, password) => {
    set({ isLoading: true, error: null });
    try {
      const { token, user } = await authService.login(email, password);
      localStorage.setItem('ia_token', token);
      localStorage.setItem('ia_user', JSON.stringify(user));
      set({ token, user, isLoading: false, error: null, isInitialized: true });
      return { success: true, role: user.role };
    } catch (err) {
      const message =
        err.response?.data?.message || 'Login failed. Please try again.';
      set({ isLoading: false, error: message });
      return { success: false, error: message };
    }
  },

  logout: async () => {
    set({ isLoading: true });
    try {
      await authService.logout();
    } finally {
      localStorage.removeItem('ia_token');
      localStorage.removeItem('ia_user');
      set({ user: null, token: null, isLoading: false, error: null });
    }
  },

  /**
   * Verify token and refresh user data on app start.
   */
  initialize: async () => {
    const token = localStorage.getItem('ia_token');
    if (!token) {
      set({ isInitialized: true });
      return;
    }
    try {
      const user = await authService.getMe();
      localStorage.setItem('ia_user', JSON.stringify(user));
      set({ user, token, isInitialized: true });
    } catch {
      // Token invalid — clear everything
      localStorage.removeItem('ia_token');
      localStorage.removeItem('ia_user');
      set({ user: null, token: null, isInitialized: true });
    }
  },

  clearError: () => set({ error: null }),

  // Selectors
  isAuthenticated: () => !!get().token && !!get().user,
  getRole: () => get().user?.role || null,
}));

export default useAuthStore;
