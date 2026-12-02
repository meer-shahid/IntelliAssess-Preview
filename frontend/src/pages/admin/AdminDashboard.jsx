import useAuthStore from '../../store/authStore';

const STATS = [
  { label: 'Total Users', value: '14', change: '+14', changeType: 'up', color: '#3b82f6' },
  { label: 'Active Classes', value: '2', change: 'Online', changeType: 'neutral', color: '#10b981' },
  { label: 'Subjects', value: '6', change: '3 per class', changeType: 'neutral', color: '#8b5cf6' },
  { label: 'AI Questions', value: '0', change: 'Phase 4', changeType: 'neutral', color: '#f59e0b' },
];

export default function AdminDashboard() {
  const { user } = useAuthStore();

  return (
    <div style={styles.page}>
      {/* Page header */}
      <div style={styles.header}>
        <div>
          <h1 style={styles.title}>
            Welcome back, <span className="gradient-text">{user?.name?.split(' ')[0]}</span>
          </h1>
          <p style={styles.subtitle}>
            System overview — IntelliAssess Administration
          </p>
        </div>
        <div style={styles.badge}>Administrator</div>
      </div>

      {/* Stats grid */}
      <div style={styles.statsGrid}>
        {STATS.map((stat) => (
          <div key={stat.label} style={styles.statCard} className="glass">
            <div style={{ ...styles.statAccent, background: stat.color }} />
            <div style={styles.statValue}>{stat.value}</div>
            <div style={styles.statLabel}>{stat.label}</div>
            <div style={{
              ...styles.statChange,
              color: stat.changeType === 'up' ? '#10b981' : 'var(--color-text-faint)',
            }}>
              {stat.change}
            </div>
          </div>
        ))}
      </div>

      {/* Info grid */}
      <div style={styles.infoGrid}>
        {/* Phase info card */}
        <div style={styles.infoCard} className="glass">
          <h2 style={styles.cardTitle}>Phase 1 Complete</h2>
          <p style={styles.cardText}>
            Authentication, user management, and the database layer are online.
            Proceed to <strong style={{ color: '#60a5fa' }}>Phase 2</strong> to add
            curriculum management (classes, subjects, chapters, topics).
          </p>
          <div style={styles.phaseList}>
            {['Project Setup + Auth', 'Curriculum', 'Question Bank', 'AI Generation', 'Difficulty + Uniqueness'].map((p, i) => (
              <div key={p} style={styles.phaseItem}>
                <div style={{
                  ...styles.phaseDot,
                  background: i === 0 ? '#10b981' : 'var(--color-surface-3)',
                  border: i === 0 ? 'none' : '1px solid var(--color-border)',
                }} />
                <span style={{
                  fontSize: '13px',
                  color: i === 0 ? 'var(--color-text)' : 'var(--color-text-faint)',
                  fontWeight: i === 0 ? '500' : '400',
                }}>
                  Phase {i + 1}: {p}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Quick actions */}
        <div style={styles.infoCard} className="glass">
          <h2 style={styles.cardTitle}>Quick Actions</h2>
          <div style={styles.actionList}>
            {[
              { label: 'Manage Users', path: '/admin/users', color: '#3b82f6' },
              { label: 'View Analytics', path: '/admin/analytics', color: '#8b5cf6' },
            ].map((action) => (
              <a
                key={action.label}
                href={action.path}
                style={{ ...styles.actionBtn, borderColor: `${action.color}40`, color: action.color }}
              >
                {action.label} →
              </a>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

const styles = {
  page: { display: 'flex', flexDirection: 'column', gap: '24px' },
  header: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' },
  title: { fontSize: '26px', fontWeight: '700', letterSpacing: '-0.5px', marginBottom: '4px' },
  subtitle: { fontSize: '14px', color: 'var(--color-text-muted)' },
  badge: {
    padding: '6px 14px',
    background: 'rgba(239,68,68,0.12)',
    border: '1px solid rgba(239,68,68,0.25)',
    borderRadius: '20px',
    fontSize: '12px',
    color: '#f87171',
    fontWeight: '500',
  },
  statsGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
    gap: '16px',
  },
  statCard: {
    padding: '20px',
    borderRadius: '14px',
    position: 'relative',
    overflow: 'hidden',
  },
  statAccent: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '3px',
    borderRadius: '14px 14px 0 0',
  },
  statValue: { fontSize: '32px', fontWeight: '700', letterSpacing: '-1px', marginBottom: '4px' },
  statLabel: { fontSize: '13px', color: 'var(--color-text-muted)', marginBottom: '6px' },
  statChange: { fontSize: '12px' },
  infoGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px' },
  infoCard: { padding: '24px', borderRadius: '14px' },
  cardTitle: { fontSize: '16px', fontWeight: '600', marginBottom: '12px' },
  cardText: { fontSize: '13px', color: 'var(--color-text-muted)', lineHeight: '1.6', marginBottom: '16px' },
  phaseList: { display: 'flex', flexDirection: 'column', gap: '8px' },
  phaseItem: { display: 'flex', alignItems: 'center', gap: '10px' },
  phaseDot: { width: '8px', height: '8px', borderRadius: '50%', flexShrink: 0 },
  actionList: { display: 'flex', flexDirection: 'column', gap: '8px' },
  actionBtn: {
    display: 'block',
    padding: '10px 14px',
    border: '1px solid',
    borderRadius: '8px',
    fontSize: '13px',
    fontWeight: '500',
    textDecoration: 'none',
    transition: 'background 0.15s',
  },
};
