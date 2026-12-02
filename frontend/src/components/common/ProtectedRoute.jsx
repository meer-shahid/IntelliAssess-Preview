import { Navigate, useLocation } from 'react-router-dom';
import useAuthStore from '../../store/authStore';

/**
 * Protects a route by requiring:
 *  1. Authentication (valid token + user)
 *  2. Optional role restriction
 *
 * Redirects to /login if unauthenticated.
 * Redirects to their dashboard if wrong role.
 */
const ProtectedRoute = ({ children, allowedRoles }) => {
  const location = useLocation();
  const { user, token } = useAuthStore();

  // Not logged in
  if (!token || !user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  // Wrong role
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    const dashboardByRole = {
      admin: '/admin/dashboard',
      teacher: '/teacher/dashboard',
      student: '/student/dashboard',
    };
    return <Navigate to={dashboardByRole[user.role] || '/login'} replace />;
  }

  return children;
};

export default ProtectedRoute;
