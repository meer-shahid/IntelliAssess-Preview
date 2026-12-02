import { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import useAuthStore from './store/authStore';

// Auth
import LoginPage from './pages/auth/LoginPage';

// Layouts
import { AdminLayout, TeacherLayout, StudentLayout } from './layouts/index';

// Admin pages
import AdminDashboard from './pages/admin/AdminDashboard';
import UserManagement from './pages/admin/UserManagement';
import SystemAnalytics from './pages/admin/SystemAnalytics';

// Teacher pages
import TeacherDashboard from './pages/teacher/TeacherDashboard';
import CreateAssessment from './pages/teacher/CreateAssessment';
import QuestionPreview from './pages/teacher/QuestionPreview';

// Student pages
import StudentDashboard from './pages/student/StudentDashboard';

// Route guard
import ProtectedRoute from './components/common/ProtectedRoute';

// Loading spinner
const AppLoader = () => (
  <div style={{
    minHeight: '100vh',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'var(--color-bg)',
    gap: '16px',
  }}>
    <div style={{
      width: '48px',
      height: '48px',
      border: '3px solid var(--color-surface-3)',
      borderTop: '3px solid var(--color-primary-500)',
      borderRadius: '50%',
      animation: 'spin 1s linear infinite',
    }} />
    <p style={{ color: 'var(--color-text-muted)', fontSize: '14px' }}>
      Loading IntelliAssess...
    </p>
  </div>
);

// Role-based redirect after login
const RoleRedirect = () => {
  const { user } = useAuthStore();
  if (!user) return <Navigate to="/login" replace />;
  const dashboards = {
    admin: '/admin/dashboard',
    teacher: '/teacher/dashboard',
    student: '/student/dashboard',
  };
  return <Navigate to={dashboards[user.role] || '/login'} replace />;
};

function App() {
  const { initialize, isInitialized } = useAuthStore();

  useEffect(() => {
    initialize();
  }, [initialize]);

  if (!isInitialized) return <AppLoader />;

  return (
    <BrowserRouter>
      <Toaster
        position="top-right"
        toastOptions={{
          duration: 4000,
          style: {
            background: 'var(--color-surface-2)',
            color: 'var(--color-text)',
            border: '1px solid var(--color-border)',
            borderRadius: '10px',
            fontSize: '14px',
          },
          success: {
            iconTheme: { primary: '#10b981', secondary: 'white' },
          },
          error: {
            iconTheme: { primary: '#ef4444', secondary: 'white' },
          },
        }}
      />

      <Routes>
        {/* Public */}
        <Route path="/login" element={<LoginPage />} />

        {/* Root redirect */}
        <Route path="/" element={<RoleRedirect />} />

        {/* ── ADMIN ── */}
        <Route
          path="/admin"
          element={
            <ProtectedRoute allowedRoles={['admin']}>
              <AdminLayout />
            </ProtectedRoute>
          }
        >
          <Route index element={<Navigate to="dashboard" replace />} />
          <Route path="dashboard" element={<AdminDashboard />} />
          <Route path="users" element={<UserManagement />} />
          <Route path="analytics" element={<SystemAnalytics />} />
        </Route>

        {/* ── TEACHER ── */}
        <Route
          path="/teacher"
          element={
            <ProtectedRoute allowedRoles={['teacher']}>
              <TeacherLayout />
            </ProtectedRoute>
          }
        >
          <Route index element={<Navigate to="dashboard" replace />} />
          <Route path="dashboard" element={<TeacherDashboard />} />
          <Route path="assessments/create" element={<CreateAssessment />} />
          <Route path="assessments/:requestId/preview" element={<QuestionPreview />} />
          <Route path="curriculum" element={<CreateAssessment />} />
          <Route path="assessments" element={<CreateAssessment />} />
        </Route>

        {/* ── STUDENT ── */}
        <Route
          path="/student"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <StudentLayout />
            </ProtectedRoute>
          }
        >
          <Route index element={<Navigate to="dashboard" replace />} />
          <Route path="dashboard" element={<StudentDashboard />} />
          {/* Additional student routes added in Phase 8+ */}
        </Route>

        {/* Catch-all */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
