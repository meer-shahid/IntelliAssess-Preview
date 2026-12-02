import useAuthStore from '../../store/authStore';

export default function StudentDashboard() {
  const { user } = useAuthStore();

  return (
    <div style={styles.page}>
      <div style={styles.header}>
        <div>
          <h1 style={styles.title}>
            Hi, <span className="gradient-text">{user?.name?.split(' ')[0]}</span>! 👋
          </h1>
          <p style={styles.subtitle}>Your learning journey starts here</p>
        </div>
        <div style={styles.badge}>Student</div>
      </div>

      {/* Welcome card */}
      <div style={styles.welcomeCard} className="glass">
        <div style={styles.welcomeIcon}>🎓</div>
        <div>
          <h2 style={styles.welcomeTitle}>Welcome to IntelliAssess</h2>
          <p style={styles.welcomeText}>
            Your personalized AI-driven assessment platform. Once your teacher schedules an exam,
            it will appear here. Your performance will be tracked topic-by-topic, and personalized
            remedial tests will be generated based on your weak areas.
          </p>
        </div>
      </div>

      {/* Stats row */}
      <div style={styles.statsRow}>
        {[
          { label: 'Exams Taken', value: '0', color: '#3b82f6' },
          { label: 'Avg Score', value: '—', color: '#10b981' },
          { label: 'Weak Topics', value: '—', color: '#f59e0b' },
          { label: 'Remedial Tests', value: '0', color: '#8b5cf6' },
        ].map((s) => (
          <div key={s.label} style={{ ...styles.statCard, borderTop: `3px solid ${s.color}` }} className="glass">
            <div style={{ ...styles.statValue, color: s.color }}>{s.value}</div>
            <div style={styles.statLabel}>{s.label}</div>
          </div>
        ))}
      </div>

      <div style={styles.phaseNote} className="glass">
        <span style={{ fontSize: '16px' }}>📌</span>
        <p style={{ fontSize: '13px', color: 'var(--color-text-muted)', margin: 0 }}>
          Exam taking, results, weakness detection, and remedial tests will be enabled in Phases 8–12.
          Your account and role are fully set up.
        </p>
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
    background: 'rgba(16,185,129,0.12)',
    border: '1px solid rgba(16,185,129,0.25)',
    borderRadius: '20px',
    fontSize: '12px',
    color: '#34d399',
    fontWeight: '500',
  },
  welcomeCard: {
    padding: '24px',
    borderRadius: '14px',
    display: 'flex',
    alignItems: 'flex-start',
    gap: '16px',
  },
  welcomeIcon: { fontSize: '32px', flexShrink: 0, marginTop: '2px' },
  welcomeTitle: { fontSize: '16px', fontWeight: '600', marginBottom: '8px' },
  welcomeText: { fontSize: '13px', color: 'var(--color-text-muted)', lineHeight: '1.7' },
  statsRow: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
    gap: '14px',
  },
  statCard: {
    padding: '18px',
    borderRadius: '12px',
    textAlign: 'center',
  },
  statValue: { fontSize: '28px', fontWeight: '700', letterSpacing: '-0.5px', marginBottom: '4px' },
  statLabel: { fontSize: '12px', color: 'var(--color-text-muted)' },
  phaseNote: {
    padding: '16px 20px',
    borderRadius: '10px',
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
  },
};
