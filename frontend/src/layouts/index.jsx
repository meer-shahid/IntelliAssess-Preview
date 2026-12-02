import { Outlet } from 'react-router-dom';
import Sidebar from '../components/common/Sidebar';

const layoutStyle = {
  display: 'flex',
  minHeight: '100vh',
  background: 'var(--color-bg)',
};

const mainStyle = {
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
  overflow: 'hidden',
};

const contentStyle = {
  flex: 1,
  padding: '28px 32px',
  overflowY: 'auto',
};

export function AdminLayout() {
  return (
    <div style={layoutStyle}>
      <Sidebar role="admin" />
      <main style={mainStyle}>
        <div style={contentStyle} className="animate-fade-in">
          <Outlet />
        </div>
      </main>
    </div>
  );
}

export function TeacherLayout() {
  return (
    <div style={layoutStyle}>
      <Sidebar role="teacher" />
      <main style={mainStyle}>
        <div style={contentStyle} className="animate-fade-in">
          <Outlet />
        </div>
      </main>
    </div>
  );
}

export function StudentLayout() {
  return (
    <div style={layoutStyle}>
      <Sidebar role="student" />
      <main style={mainStyle}>
        <div style={contentStyle} className="animate-fade-in">
          <Outlet />
        </div>
      </main>
    </div>
  );
}

export default AdminLayout;
