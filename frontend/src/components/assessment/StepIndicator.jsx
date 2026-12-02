import React from 'react';

const STEPS = [
  { number: 1, title: 'Academic Info', subtitle: 'Class, Subject & Structure' },
  { number: 2, title: 'Syllabus & Topics', subtitle: 'Define or Extract Material' },
  { number: 3, title: 'Assessment Config', subtitle: 'Blueprint & AI Generation' },
];

export default function StepIndicator({ currentStep, onStepClick }) {
  return (
    <div style={styles.container} className="glass">
      <div style={styles.stepList}>
        {STEPS.map((s, idx) => {
          const isActive = currentStep === s.number;
          const isDone = currentStep > s.number;

          return (
            <React.Fragment key={s.number}>
              <div
                style={{
                  ...styles.stepItem,
                  ...(isDone ? styles.stepDone : {}),
                  ...(isActive ? styles.stepActive : {}),
                  cursor: isDone ? 'pointer' : 'default',
                }}
                onClick={() => isDone && onStepClick && onStepClick(s.number)}
              >
                <div style={{
                  ...styles.stepBadge,
                  ...(isDone ? styles.badgeDone : isActive ? styles.badgeActive : styles.badgeInactive),
                }}>
                  {isDone ? (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  ) : (
                    s.number
                  )}
                </div>
                <div style={styles.stepText}>
                  <div style={{
                    ...styles.stepTitle,
                    color: isActive ? 'var(--color-primary-400)' : isDone ? 'var(--color-text)' : 'var(--color-text-faint)',
                  }}>
                    {s.title}
                  </div>
                  <div style={styles.stepSubtitle}>{s.subtitle}</div>
                </div>
              </div>

              {idx < STEPS.length - 1 && (
                <div style={{
                  ...styles.connector,
                  background: currentStep > s.number ? 'var(--color-primary-500)' : 'var(--color-border)',
                }} />
              )}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
}

const styles = {
  container: {
    padding: '16px 24px',
    borderRadius: '14px',
    marginBottom: '28px',
    border: '1px solid var(--color-border)',
  },
  stepList: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '12px',
  },
  stepItem: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    userSelect: 'none',
  },
  stepBadge: {
    width: '32px',
    height: '32px',
    borderRadius: '50%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '13px',
    fontWeight: '700',
    transition: 'all 0.2s',
  },
  badgeActive: {
    background: 'linear-gradient(135deg, #2563eb, #7c3aed)',
    color: 'white',
    boxShadow: '0 0 16px rgba(37,99,235,0.5)',
  },
  badgeDone: {
    background: '#10b981',
    color: 'white',
  },
  badgeInactive: {
    background: 'rgba(255,255,255,0.06)',
    color: 'var(--color-text-faint)',
    border: '1px solid var(--color-border)',
  },
  stepText: {
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
  },
  stepTitle: {
    fontSize: '14px',
    fontWeight: '600',
  },
  stepSubtitle: {
    fontSize: '11px',
    color: 'var(--color-text-faint)',
  },
  connector: {
    flex: 1,
    height: '2px',
    margin: '0 8px',
    borderRadius: '1px',
    transition: 'background 0.3s',
  },
};

