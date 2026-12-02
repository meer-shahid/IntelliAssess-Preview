import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import useAuthStore from '../../store/authStore';
import assessmentService from '../../services/assessmentService';

export default function TeacherDashboard() {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const [recentAssessments, setRecentAssessments] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadAssessments() {
      try {
        const res = await assessmentService.listGenRequests();
        if (res.success && res.data?.requests) {
          setRecentAssessments(res.data.requests);
        }
      } catch (err) {
        console.warn('Could not load recent assessments:', err);
      } finally {
        setLoading(false);
      }
    }
    loadAssessments();
  }, []);

  return (
    <div style={styles.page}>
      {/* Header */}
      <div style={styles.header}>
        <div>
          <h1 style={styles.title}>
            Hello, <span className="gradient-text">{user?.name?.split(' ')[0]}</span>
          </h1>
          <p style={styles.subtitle}>Teacher Assessment & Curriculum Hub — IntelliAssess</p>
        </div>

        <button
          type="button"
          onClick={() => navigate('/teacher/assessments/create')}
          style={styles.createBtn}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <line x1="12" y1="5" x2="12" y2="19"/>
            <line x1="5" y1="12" x2="19" y2="12"/>
          </svg>
          Create New Assessment
        </button>
      </div>

      <div style={styles.grid}>
        {/* Quick Action Card */}
        <div style={{ ...styles.card, gridColumn: 'span 2' }} className="glass">
          <div style={styles.actionHero}>
            <div style={styles.heroText}>
              <h2 style={styles.heroTitle}>Generate Curriculum-Aligned Questions</h2>
              <p style={styles.heroSub}>
                Upload course syllabi (PDF, DOCX, PPTX) or define units manually.
                IntelliAssess normalizes curriculum text (Algorithm 1) and generates candidate questions (Algorithm 2) grounded in the source material.
              </p>
              <div style={styles.heroButtons}>
                <button
                  type="button"
                  onClick={() => navigate('/teacher/assessments/create')}
                  style={styles.primaryActionBtn}
                >
                  Start Assessment Workflow →
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Algorithm Implementation Status */}
        <div style={styles.card} className="glass">
          <h2 style={styles.cardTitle}>🔬 Algorithm Implementation Progress</h2>
          <p style={{ fontSize: '13px', color: 'var(--color-text-muted)', marginBottom: '14px' }}>
            Current pipeline status per Research & Architecture Manual:
          </p>
          <div style={styles.progressList}>
            {[
              { label: 'Algorithm 1: Syllabus Content Processing & Mapping', status: 'Implemented', done: true },
              { label: 'Algorithm 2: Curriculum-Aligned AI Question Generation', status: 'Implemented', done: true },
              { label: 'Algorithm 3: Question Quality & Duplicate Checking', status: 'Pending Approval Stage', done: false },
              { label: 'Algorithm 4: Question-Paper Assembly & Balancing', status: 'Future Phase', done: false },
              { label: 'Algorithm 5: Assessment Attempt & Response Collection', status: 'Future Phase', done: false },
            ].map((item) => (
              <div key={item.label} style={styles.progressItem}>
                <div style={{
                  ...styles.progressCheck,
                  background: item.done ? '#10b981' : 'transparent',
                  border: item.done ? 'none' : '2px solid var(--color-border)',
                }}>
                  {item.done && (
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  )}
                </div>
                <div style={styles.progressTextCol}>
                  <span style={{
                    fontSize: '13px',
                    fontWeight: item.done ? '600' : '400',
                    color: item.done ? 'var(--color-text)' : 'var(--color-text-muted)',
                  }}>
                    {item.label}
                  </span>
                  <span style={{
                    fontSize: '11px',
                    color: item.done ? '#34d399' : 'var(--color-text-faint)',
                  }}>
                    {item.status}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Recent Generated Assessments */}
        <div style={{ ...styles.card, gridColumn: 'span 2' }} className="glass">
          <div style={styles.recentHeader}>
            <h2 style={styles.cardTitle}>📋 Recent Assessment Requests</h2>
            <button
              type="button"
              onClick={() => navigate('/teacher/assessments/create')}
              style={styles.linkBtn}
            >
              + New Request
            </button>
          </div>

          {loading ? (
            <p style={{ fontSize: '13px', color: 'var(--color-text-faint)' }}>Loading assessments...</p>
          ) : recentAssessments.length === 0 ? (
            <div style={styles.emptyRecent}>
              <p>No assessment generation requests yet.</p>
              <button
                type="button"
                onClick={() => navigate('/teacher/assessments/create')}
                style={styles.outlineBtn}
              >
                Create Your First Assessment
              </button>
            </div>
          ) : (
            <div style={styles.assessmentList}>
              {recentAssessments.map((req) => (
                <div
                  key={req._id}
                  style={styles.assessmentRow}
                  onClick={() => navigate(`/teacher/assessments/${req._id}/preview`)}
                >
                  <div>
                    <div style={styles.reqTitle}>
                      {req.assessmentTitle || `${req.class} ${req.subject} Assessment`}
                    </div>
                    <div style={styles.reqMeta}>
                      <span>{req.class} • {req.subject}</span>
                      <span> • Difficulty: {req.difficulty?.toUpperCase()}</span>
                      <span> • Generated: {req.generatedCount || 0} questions</span>
                    </div>
                  </div>
                  <div style={styles.rowRight}>
                    <span style={styles.draftBadge}>Draft Status</span>
                    <span style={styles.viewLink}>Preview Questions →</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const styles = {
  page: { display: 'flex', flexDirection: 'column', gap: '24px' },
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: '16px',
  },
  title: { fontSize: '26px', fontWeight: '700', letterSpacing: '-0.5px', marginBottom: '4px' },
  subtitle: { fontSize: '14px', color: 'var(--color-text-muted)' },
  createBtn: {
    padding: '12px 22px',
    borderRadius: '10px',
    background: 'linear-gradient(135deg, #2563eb, #7c3aed)',
    border: 'none',
    color: 'white',
    fontSize: '14px',
    fontWeight: '600',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    boxShadow: '0 4px 16px rgba(37,99,235,0.3)',
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
    gap: '20px',
  },
  card: { padding: '24px', borderRadius: '14px', border: '1px solid var(--color-border)' },
  actionHero: {
    padding: '12px 6px',
  },
  heroText: {
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
  },
  heroTitle: {
    fontSize: '20px',
    fontWeight: '700',
    color: 'var(--color-text)',
    letterSpacing: '-0.3px',
    margin: 0,
  },
  heroSub: {
    fontSize: '13px',
    color: 'var(--color-text-muted)',
    lineHeight: '1.5',
    margin: 0,
  },
  heroButtons: {
    marginTop: '6px',
  },
  primaryActionBtn: {
    padding: '10px 20px',
    borderRadius: '8px',
    background: 'rgba(59,130,246,0.15)',
    border: '1px solid rgba(59,130,246,0.3)',
    color: '#60a5fa',
    fontSize: '13px',
    fontWeight: '600',
    cursor: 'pointer',
  },
  cardTitle: { fontSize: '16px', fontWeight: '600', marginBottom: '8px' },
  progressList: { display: 'flex', flexDirection: 'column', gap: '12px' },
  progressItem: { display: 'flex', alignItems: 'flex-start', gap: '10px' },
  progressCheck: {
    width: '18px',
    height: '18px',
    borderRadius: '5px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    marginTop: '2px',
  },
  progressTextCol: {
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
  },
  recentHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '16px',
  },
  linkBtn: {
    background: 'none',
    border: 'none',
    color: '#60a5fa',
    fontSize: '13px',
    fontWeight: '500',
    cursor: 'pointer',
  },
  emptyRecent: {
    padding: '24px 0',
    textAlign: 'center',
    color: 'var(--color-text-faint)',
    fontSize: '13px',
  },
  outlineBtn: {
    marginTop: '12px',
    padding: '8px 16px',
    borderRadius: '8px',
    background: 'rgba(255,255,255,0.04)',
    border: '1px solid var(--color-border)',
    color: 'var(--color-text)',
    fontSize: '13px',
    cursor: 'pointer',
  },
  assessmentList: {
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
  },
  assessmentRow: {
    padding: '14px 16px',
    borderRadius: '10px',
    background: 'rgba(255,255,255,0.02)',
    border: '1px solid var(--color-border)',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    cursor: 'pointer',
    transition: 'all 0.15s',
  },
  reqTitle: {
    fontSize: '14px',
    fontWeight: '600',
    color: 'var(--color-text)',
  },
  reqMeta: {
    fontSize: '12px',
    color: 'var(--color-text-faint)',
    marginTop: '3px',
  },
  rowRight: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
  },
  draftBadge: {
    fontSize: '10px',
    fontWeight: '700',
    color: '#fbbf24',
    background: 'rgba(251,191,36,0.12)',
    padding: '3px 8px',
    borderRadius: '4px',
    textTransform: 'uppercase',
  },
  viewLink: {
    fontSize: '12px',
    color: '#60a5fa',
    fontWeight: '500',
  },
};
