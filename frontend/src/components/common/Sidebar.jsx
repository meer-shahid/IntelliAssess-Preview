import { NavLink, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import useAuthStore from '../../store/authStore';

const NAV_CONFIG = {
  admin: [
    { path: '/admin/dashboard', label: 'Dashboard', icon: HomeIcon },
    { path: '/admin/users', label: 'Users', icon: UsersIcon },
    { path: '/admin/analytics', label: 'Analytics', icon: ChartIcon },
  ],
  teacher: [
    { path: '/teacher/dashboard', label: 'Dashboard', icon: HomeIcon },
    { path: '/teacher/curriculum', label: 'Curriculum', icon: BookIcon },
    { path: '/teacher/questions', label: 'Question Bank', icon: QuestionIcon },
    { path: '/teacher/assessments', label: 'Assessments', icon: ClipboardIcon },
    { path: '/teacher/students', label: 'Students', icon: UsersIcon },
    { path: '/teacher/analytics', label: 'Analytics', icon: ChartIcon },
    { path: '/teacher/research', label: 'Research', icon: FlaskIcon },
  ],
  student: [
    { path: '/student/dashboard', label: 'Dashboard', icon: HomeIcon },
    { path: '/student/exams', label: 'Exams', icon: ClipboardIcon },
    { path: '/student/results', label: 'Results', icon: TrophyIcon },
    { path: '/student/weaknesses', label: 'My Weaknesses', icon: TargetIcon },
    { path: '/student/remedial', label: 'Remedial Tests', icon: RefreshIcon },
    { path: '/student/progress', label: 'Progress', icon: ChartIcon },
  ],
};

const ROLE_META = {
  admin: { label: 'Administrator', color: '#ef4444', bg: 'rgba(239,68,68,0.15)' },
  teacher: { label: 'Teacher', color: '#3b82f6', bg: 'rgba(59,130,246,0.15)' },
  student: { label: 'Student', color: '#10b981', bg: 'rgba(16,185,129,0.15)' },
};

export default function Sidebar({ role }) {
  const navigate = useNavigate();
  const { user, logout } = useAuthStore();
  const navItems = NAV_CONFIG[role] || [];
  const meta = ROLE_META[role] || {};

  const handleLogout = async () => {
    await logout();
    toast.success('Logged out successfully');
    navigate('/login');
  };

  return (
    <aside style={styles.sidebar} className="glass">
      {/* Logo */}
      <div style={styles.logo}>
        <div style={styles.logoIcon}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
            <path d="M12 2L2 7L12 12L22 7L12 2Z" stroke="#60a5fa" strokeWidth="2" strokeLinejoin="round" />
            <path d="M2 17L12 22L22 17" stroke="#a78bfa" strokeWidth="2" strokeLinejoin="round" />
            <path d="M2 12L12 17L22 12" stroke="#60a5fa" strokeWidth="2" strokeLinejoin="round" strokeOpacity="0.5" />
          </svg>
        </div>
        <div>
          <div style={styles.logoText} className="gradient-text">IntelliAssess</div>
          <div style={styles.logoSub}>Assessment Platform</div>
        </div>
      </div>

      {/* User badge */}
      <div style={styles.userBadge}>
        <div style={styles.avatar}>
          {user?.name?.charAt(0).toUpperCase() || '?'}
        </div>
        <div style={styles.userInfo}>
          <div style={styles.userName}>{user?.name || 'User'}</div>
          <span style={{ ...styles.roleTag, background: meta.bg, color: meta.color }}>
            {meta.label}
          </span>
        </div>
      </div>

      {/* Navigation */}
      <nav style={styles.nav}>
        <div style={styles.navLabel}>Navigation</div>
        {navItems.map((item) => (
          <NavLink
            key={item.path}
            to={item.path}
            id={`nav-${item.label.toLowerCase().replace(/\s+/g, '-')}`}
            style={({ isActive }) => ({
              ...styles.navItem,
              ...(isActive ? styles.navItemActive : {}),
            })}
          >
            {({ isActive }) => (
              <>
                <item.icon
                  size={18}
                  color={isActive ? '#60a5fa' : 'var(--color-text-faint)'}
                />
                <span style={{
                  fontSize: '14px',
                  fontWeight: isActive ? '500' : '400',
                  color: isActive ? 'var(--color-text)' : 'var(--color-text-muted)',
                }}>
                  {item.label}
                </span>
                {isActive && <div style={styles.activeIndicator} />}
              </>
            )}
          </NavLink>
        ))}
      </nav>

      {/* Logout */}
      <button
        id="btn-logout"
        onClick={handleLogout}
        style={styles.logoutBtn}
      >
        <LogoutIcon size={16} color="#94a3b8" />
        <span style={{ fontSize: '13px', color: 'var(--color-text-muted)' }}>
          Sign Out
        </span>
      </button>
    </aside>
  );
}

const styles = {
  sidebar: {
    width: '260px',
    minWidth: '260px',
    height: '100vh',
    position: 'sticky',
    top: 0,
    display: 'flex',
    flexDirection: 'column',
    padding: '20px 0',
    borderRight: '1px solid var(--color-border)',
    overflow: 'hidden',
  },
  logo: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    padding: '0 20px 20px',
    borderBottom: '1px solid var(--color-border)',
  },
  logoIcon: {
    width: '40px',
    height: '40px',
    background: 'linear-gradient(135deg, rgba(37,99,235,0.2), rgba(124,58,237,0.2))',
    border: '1px solid rgba(99,130,246,0.25)',
    borderRadius: '10px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  logoText: {
    fontSize: '16px',
    fontWeight: '700',
    letterSpacing: '-0.3px',
  },
  logoSub: {
    fontSize: '10px',
    color: 'var(--color-text-faint)',
    letterSpacing: '0.5px',
    marginTop: '1px',
  },
  userBadge: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    margin: '16px 20px',
    padding: '12px',
    background: 'rgba(255,255,255,0.03)',
    borderRadius: '10px',
    border: '1px solid var(--color-border)',
  },
  avatar: {
    width: '36px',
    height: '36px',
    borderRadius: '10px',
    background: 'linear-gradient(135deg, #2563eb, #7c3aed)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '15px',
    fontWeight: '600',
    color: 'white',
    flexShrink: 0,
  },
  userInfo: {
    flex: 1,
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
  },
  userName: {
    fontSize: '13px',
    fontWeight: '500',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  roleTag: {
    fontSize: '10px',
    fontWeight: '600',
    padding: '2px 7px',
    borderRadius: '4px',
    textTransform: 'uppercase',
    letterSpacing: '0.5px',
    width: 'fit-content',
  },
  nav: {
    flex: 1,
    padding: '8px 12px',
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
    overflowY: 'auto',
  },
  navLabel: {
    fontSize: '10px',
    color: 'var(--color-text-faint)',
    textTransform: 'uppercase',
    letterSpacing: '1px',
    padding: '0 8px',
    marginBottom: '6px',
    marginTop: '4px',
  },
  navItem: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    padding: '9px 12px',
    borderRadius: '8px',
    textDecoration: 'none',
    transition: 'background 0.15s',
    position: 'relative',
    cursor: 'pointer',
  },
  navItemActive: {
    background: 'rgba(59,130,246,0.12)',
  },
  activeIndicator: {
    position: 'absolute',
    right: '8px',
    width: '4px',
    height: '4px',
    borderRadius: '50%',
    background: '#3b82f6',
  },
  logoutBtn: {
    margin: '8px 20px 0',
    padding: '10px 14px',
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    background: 'rgba(255,255,255,0.03)',
    border: '1px solid var(--color-border)',
    borderRadius: '8px',
    cursor: 'pointer',
    transition: 'background 0.15s',
  },
};

// ── Minimal inline SVG icon components ────────────────────────

function HomeIcon({ size = 18, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
      <polyline points="9 22 9 12 15 12 15 22"/>
    </svg>
  );
}

function UsersIcon({ size = 18, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
      <circle cx="9" cy="7" r="4"/>
      <path d="M23 21v-2a4 4 0 0 0-3-3.87"/>
      <path d="M16 3.13a4 4 0 0 1 0 7.75"/>
    </svg>
  );
}

function ChartIcon({ size = 18, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="18" y1="20" x2="18" y2="10"/>
      <line x1="12" y1="20" x2="12" y2="4"/>
      <line x1="6" y1="20" x2="6" y2="14"/>
    </svg>
  );
}

function BookIcon({ size = 18, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/>
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>
    </svg>
  );
}

function QuestionIcon({ size = 18, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10"/>
      <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/>
      <line x1="12" y1="17" x2="12.01" y2="17"/>
    </svg>
  );
}

function ClipboardIcon({ size = 18, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>
      <rect x="8" y="2" width="8" height="4" rx="1" ry="1"/>
    </svg>
  );
}

function FlaskIcon({ size = 18, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 3h6v6l3 12H6L9 9V3"/>
      <path d="M3 3h18"/>
    </svg>
  );
}

function TrophyIcon({ size = 18, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="8 9 2 9 2 3 8 3"/>
      <polyline points="16 9 22 9 22 3 16 3"/>
      <path d="M12 19v3m-4 0h8"/>
      <path d="M8 3c0 5.33 2.67 8 4 8s4-2.67 4-8"/>
    </svg>
  );
}

function TargetIcon({ size = 18, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10"/>
      <circle cx="12" cy="12" r="6"/>
      <circle cx="12" cy="12" r="2"/>
    </svg>
  );
}

function RefreshIcon({ size = 18, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="23 4 23 10 17 10"/>
      <polyline points="1 20 1 14 7 14"/>
      <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
    </svg>
  );
}

function LogoutIcon({ size = 16, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
      <polyline points="16 17 21 12 16 7"/>
      <line x1="21" y1="12" x2="9" y2="12"/>
    </svg>
  );
}
