import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import QuestionCard from '../../components/assessment/QuestionCard';
import assessmentService from '../../services/assessmentService';
import toast from 'react-hot-toast';

export default function QuestionPreview() {
  const { requestId } = useParams();
  const navigate = useNavigate();

  const [isLoading, setIsLoading] = useState(true);
  const [genRequest, setGenRequest] = useState(null);
  const [questions, setQuestions] = useState({ mcq: [], short_answer: [], long_answer: [] });
  const [activeTab, setActiveTab] = useState('all'); // 'all' | 'mcq' | 'short_answer' | 'long_answer'
  const [regeneratingId, setRegeneratingId] = useState(null);
  const [isSectionRegenerating, setIsSectionRegenerating] = useState(false);
  const [isSavingDraft, setIsSavingDraft] = useState(false);

  useEffect(() => {
    fetchQuestions();
  }, [requestId]);

  const fetchQuestions = async () => {
    try {
      setIsLoading(true);
      const res = await assessmentService.getGeneratedQuestions(requestId);
      if (res.success && res.data) {
        setGenRequest(res.data.genRequest);
        setQuestions(res.data.questions || { mcq: [], short_answer: [], long_answer: [] });
      }
    } catch (err) {
      toast.error('Could not load generated questions: ' + (err.response?.data?.message || err.message));
    } finally {
      setIsLoading(false);
    }
  };

  // Inline Question Edit
  const handleEditQuestion = async (questionId, updateData) => {
    try {
      const res = await assessmentService.editQuestion(questionId, updateData);
      if (res.success && res.data?.question) {
        const updated = res.data.question;
        setQuestions((prev) => {
          const type = updated.questionType;
          return {
            ...prev,
            [type]: (prev[type] || []).map((q) => (q._id === questionId ? updated : q)),
          };
        });
        return true;
      }
    } catch (err) {
      toast.error('Failed to update question: ' + (err.response?.data?.message || err.message));
    }
    return false;
  };

  // Delete Question
  const handleDeleteQuestion = async (questionId) => {
    if (!window.confirm('Are you sure you want to delete this question?')) return;
    try {
      const res = await assessmentService.deleteQuestion(questionId);
      if (res.success) {
        toast.success('Question deleted.');
        setQuestions((prev) => ({
          mcq: (prev.mcq || []).filter((q) => q._id !== questionId),
          short_answer: (prev.short_answer || []).filter((q) => q._id !== questionId),
          long_answer: (prev.long_answer || []).filter((q) => q._id !== questionId),
        }));
      }
    } catch (err) {
      toast.error('Failed to delete question: ' + (err.response?.data?.message || err.message));
    }
  };

  // Regenerate Single Question
  const handleRegenerateQuestion = async (questionId) => {
    try {
      setRegeneratingId(questionId);
      const res = await assessmentService.regenerateQuestion(questionId);
      if (res.success && res.data?.question) {
        const updated = res.data.question;
        toast.success('Single question regenerated with AI.');
        setQuestions((prev) => {
          const type = updated.questionType;
          return {
            ...prev,
            [type]: (prev[type] || []).map((q) => (q._id === questionId ? updated : q)),
          };
        });
      }
    } catch (err) {
      toast.error('Failed to regenerate question: ' + (err.response?.data?.message || err.message));
    } finally {
      setRegeneratingId(null);
    }
  };

  // Regenerate Section
  const handleRegenerateSection = async (questionType) => {
    if (!window.confirm(`Regenerate all questions in Section (${questionType.toUpperCase()})? Existing draft questions of this type will be replaced.`)) {
      return;
    }
    try {
      setIsSectionRegenerating(true);
      const res = await assessmentService.regenerateSection(requestId, questionType);
      if (res.success) {
        toast.success(`Section regenerated with ${res.data?.count || 'new'} questions.`);
        await fetchQuestions();
      }
    } catch (err) {
      toast.error('Failed to regenerate section: ' + (err.response?.data?.message || err.message));
    } finally {
      setIsSectionRegenerating(false);
    }
  };

  // Save All Drafts
  const handleSaveDraft = async () => {
    try {
      setIsSavingDraft(true);
      const res = await assessmentService.saveDraft(requestId);
      if (res.success) {
        toast.success(res.message || 'Draft questions saved successfully.');
      }
    } catch (err) {
      toast.error('Failed to save draft: ' + (err.response?.data?.message || err.message));
    } finally {
      setIsSavingDraft(false);
    }
  };

  const allQuestions = [
    ...(questions.mcq || []),
    ...(questions.short_answer || []),
    ...(questions.long_answer || []),
  ];

  const filteredQuestions =
    activeTab === 'all'
      ? allQuestions
      : questions[activeTab] || [];

  const totalCalculatedMarks = allQuestions.reduce((sum, q) => sum + (q.marks || 0), 0);

  if (isLoading) {
    return (
      <div style={styles.loadingContainer}>
        <div style={styles.spinnerLarge} />
        <p style={styles.loadingText}>Loading generated candidate questions...</p>
      </div>
    );
  }

  return (
    <div style={styles.container}>
      {/* Top Banner */}
      <div style={styles.banner} className="glass">
        <div style={styles.bannerHeader}>
          <div>
            <div style={styles.bannerTags}>
              <span style={styles.badgeClass}>{genRequest?.class}</span>
              <span style={styles.badgeSubject}>{genRequest?.subject}</span>
              <span style={styles.badgeDifficulty}>
                Difficulty: {genRequest?.difficulty?.toUpperCase()}
              </span>
              <span style={styles.badgeDraft}>Draft Status</span>
            </div>
            <h1 style={styles.assessmentTitle}>
              {genRequest?.assessmentTitle || `${genRequest?.class} ${genRequest?.subject} Assessment`}
            </h1>
          </div>

          <div style={styles.bannerStats}>
            <div style={styles.statBox}>
              <span style={styles.statNum}>{allQuestions.length}</span>
              <span style={styles.statLabel}>Questions</span>
            </div>
            <div style={styles.statBox}>
              <span style={{ ...styles.statNum, color: '#34d399' }}>{totalCalculatedMarks}</span>
              <span style={styles.statLabel}>Total Marks</span>
            </div>
          </div>
        </div>

        {/* Algorithm Pipeline Status Callout */}
        <div style={styles.pipelineCallout}>
          <div style={styles.pipelineIcon}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#60a5fa" strokeWidth="2">
              <circle cx="12" cy="12" r="10"/>
              <line x1="12" y1="16" x2="12" y2="12"/>
              <line x1="12" y1="8" x2="12.01" y2="8"/>
            </svg>
          </div>
          <div style={styles.pipelineText}>
            <strong>Algorithm 1 & 2 Execution Complete:</strong> Questions generated strictly from retrieved syllabus content segments.
            All candidate questions are currently in <strong>Draft Status</strong> awaiting teacher review and the Algorithm 3 Validation & Duplicate Detection stage.
          </div>
        </div>
      </div>

      {/* Tabs & Section Quick Regenerate */}
      <div style={styles.controlsBar}>
        <div style={styles.tabs}>
          <button
            type="button"
            style={{ ...styles.tabBtn, ...(activeTab === 'all' ? styles.tabBtnActive : {}) }}
            onClick={() => setActiveTab('all')}
          >
            All Questions ({allQuestions.length})
          </button>
          <button
            type="button"
            style={{ ...styles.tabBtn, ...(activeTab === 'mcq' ? styles.tabBtnActive : {}) }}
            onClick={() => setActiveTab('mcq')}
          >
            Section A: MCQ ({questions.mcq?.length || 0})
          </button>
          <button
            type="button"
            style={{ ...styles.tabBtn, ...(activeTab === 'short_answer' ? styles.tabBtnActive : {}) }}
            onClick={() => setActiveTab('short_answer')}
          >
            Section B: Short Answer ({questions.short_answer?.length || 0})
          </button>
          <button
            type="button"
            style={{ ...styles.tabBtn, ...(activeTab === 'long_answer' ? styles.tabBtnActive : {}) }}
            onClick={() => setActiveTab('long_answer')}
          >
            Section C: Long Answer ({questions.long_answer?.length || 0})
          </button>
        </div>

        {activeTab !== 'all' && (
          <button
            type="button"
            onClick={() => handleRegenerateSection(activeTab)}
            disabled={isSectionRegenerating}
            style={styles.regenSectionBtn}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              style={{ animation: isSectionRegenerating ? 'spin 1s linear infinite' : 'none' }}
            >
              <polyline points="23 4 23 10 17 10"/>
              <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
            </svg>
            Regenerate Section ({activeTab.toUpperCase()})
          </button>
        )}
      </div>

      {/* Questions List */}
      <div style={styles.questionList}>
        {filteredQuestions.length === 0 ? (
          <div style={styles.emptyCard} className="glass">
            No questions found in this section.
          </div>
        ) : (
          filteredQuestions.map((q) => (
            <QuestionCard
              key={q._id}
              question={q}
              onEdit={handleEditQuestion}
              onDelete={handleDeleteQuestion}
              onRegenerate={handleRegenerateQuestion}
              isRegenerating={regeneratingId === q._id}
            />
          ))
        )}
      </div>

      {/* Bottom Sticky Action Bar */}
      <div style={styles.bottomBar} className="glass">
        <button
          type="button"
          onClick={() => navigate('/teacher/dashboard')}
          style={styles.backDashboardBtn}
        >
          ← Teacher Dashboard
        </button>

        <div style={styles.bottomRightActions}>
          <button
            type="button"
            onClick={() => navigate('/teacher/assessments/create')}
            style={styles.newAssessmentBtn}
          >
            + Create Another
          </button>

          <button
            type="button"
            onClick={handleSaveDraft}
            disabled={isSavingDraft}
            style={styles.saveDraftBtn}
          >
            {isSavingDraft ? 'Saving Draft...' : 'Save Draft in Database'}
          </button>
        </div>
      </div>
    </div>
  );
}

const styles = {
  container: {
    maxWidth: '1050px',
    margin: '0 auto',
    padding: '24px 20px 100px',
  },
  loadingContainer: {
    minHeight: '60vh',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '16px',
  },
  spinnerLarge: {
    width: '40px',
    height: '40px',
    border: '3px solid rgba(59,130,246,0.2)',
    borderTop: '3px solid #3b82f6',
    borderRadius: '50%',
    animation: 'spin 0.8s linear infinite',
  },
  loadingText: {
    fontSize: '14px',
    color: 'var(--color-text-muted)',
  },
  banner: {
    padding: '28px',
    borderRadius: '16px',
    border: '1px solid var(--color-border)',
    marginBottom: '24px',
  },
  bannerHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    flexWrap: 'wrap',
    gap: '16px',
    marginBottom: '20px',
  },
  bannerTags: {
    display: 'flex',
    gap: '8px',
    flexWrap: 'wrap',
    marginBottom: '10px',
  },
  badgeClass: {
    fontSize: '11px',
    fontWeight: '700',
    color: '#60a5fa',
    background: 'rgba(59,130,246,0.12)',
    padding: '3px 8px',
    borderRadius: '6px',
  },
  badgeSubject: {
    fontSize: '11px',
    fontWeight: '700',
    color: '#a78bfa',
    background: 'rgba(124,58,237,0.12)',
    padding: '3px 8px',
    borderRadius: '6px',
  },
  badgeDifficulty: {
    fontSize: '11px',
    fontWeight: '700',
    color: '#fbbf24',
    background: 'rgba(251,191,36,0.12)',
    padding: '3px 8px',
    borderRadius: '6px',
  },
  badgeDraft: {
    fontSize: '11px',
    fontWeight: '700',
    color: '#34d399',
    background: 'rgba(16,185,129,0.12)',
    padding: '3px 8px',
    borderRadius: '6px',
  },
  assessmentTitle: {
    fontSize: '24px',
    fontWeight: '800',
    color: 'var(--color-text)',
    letterSpacing: '-0.3px',
    margin: 0,
  },
  bannerStats: {
    display: 'flex',
    gap: '14px',
  },
  statBox: {
    padding: '12px 18px',
    borderRadius: '12px',
    background: 'rgba(255,255,255,0.03)',
    border: '1px solid var(--color-border)',
    textAlign: 'center',
    minWidth: '85px',
  },
  statNum: {
    display: 'block',
    fontSize: '22px',
    fontWeight: '800',
    color: '#60a5fa',
  },
  statLabel: {
    fontSize: '11px',
    color: 'var(--color-text-faint)',
    textTransform: 'uppercase',
  },
  pipelineCallout: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    padding: '14px 18px',
    borderRadius: '10px',
    background: 'rgba(59,130,246,0.06)',
    border: '1px solid rgba(59,130,246,0.2)',
  },
  pipelineIcon: {
    flexShrink: 0,
  },
  pipelineText: {
    fontSize: '13px',
    color: 'var(--color-text-muted)',
    lineHeight: '1.4',
  },
  controlsBar: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '12px',
    marginBottom: '20px',
  },
  tabs: {
    display: 'flex',
    gap: '8px',
    flexWrap: 'wrap',
  },
  tabBtn: {
    padding: '8px 14px',
    borderRadius: '8px',
    background: 'rgba(255,255,255,0.03)',
    border: '1px solid var(--color-border)',
    color: 'var(--color-text-muted)',
    fontSize: '13px',
    cursor: 'pointer',
    transition: 'all 0.15s',
  },
  tabBtnActive: {
    background: 'linear-gradient(135deg, rgba(37,99,235,0.25), rgba(124,58,237,0.25))',
    borderColor: '#3b82f6',
    color: '#60a5fa',
    fontWeight: '600',
  },
  regenSectionBtn: {
    padding: '8px 14px',
    borderRadius: '8px',
    background: 'rgba(124,58,237,0.12)',
    border: '1px solid rgba(124,58,237,0.3)',
    color: '#a78bfa',
    fontSize: '12px',
    fontWeight: '600',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
  },
  questionList: {
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
  },
  emptyCard: {
    padding: '40px',
    textAlign: 'center',
    borderRadius: '12px',
    border: '1px solid var(--color-border)',
    color: 'var(--color-text-faint)',
    fontSize: '14px',
  },
  bottomBar: {
    position: 'fixed',
    bottom: 0,
    left: 0,
    right: 0,
    padding: '16px 32px',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTop: '1px solid var(--color-border)',
    zIndex: 50,
    background: 'rgba(15, 23, 42, 0.95)',
    backdropFilter: 'blur(12px)',
  },
  backDashboardBtn: {
    padding: '10px 18px',
    borderRadius: '8px',
    background: 'rgba(255,255,255,0.04)',
    border: '1px solid var(--color-border)',
    color: 'var(--color-text-muted)',
    fontSize: '13px',
    cursor: 'pointer',
  },
  bottomRightActions: {
    display: 'flex',
    gap: '12px',
  },
  newAssessmentBtn: {
    padding: '10px 18px',
    borderRadius: '8px',
    background: 'rgba(255,255,255,0.06)',
    border: '1px solid var(--color-border)',
    color: 'var(--color-text)',
    fontSize: '13px',
    fontWeight: '500',
    cursor: 'pointer',
  },
  saveDraftBtn: {
    padding: '10px 22px',
    borderRadius: '8px',
    background: 'linear-gradient(135deg, #2563eb, #7c3aed)',
    border: 'none',
    color: 'white',
    fontSize: '13px',
    fontWeight: '600',
    cursor: 'pointer',
    boxShadow: '0 4px 16px rgba(37,99,235,0.3)',
  },
};

