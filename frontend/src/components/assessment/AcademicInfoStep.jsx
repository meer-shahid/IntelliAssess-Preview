import React, { useState } from 'react';

const COMMON_CLASSES = ['Class 6', 'Class 7', 'Class 8', 'Class 9', 'Class 10', 'Class 11', 'Class 12', 'Custom'];
const COMMON_SUBJECTS = ['Mathematics', 'Science', 'Physics', 'Chemistry', 'Biology', 'Computer Science', 'English', 'Social Science', 'Custom'];

export default function AcademicInfoStep({ initialData, onNext }) {
  const [selectedClass, setSelectedClass] = useState(
    COMMON_CLASSES.includes(initialData.className) ? initialData.className : (initialData.className ? 'Custom' : 'Class 10')
  );
  const [customClass, setCustomClass] = useState(
    COMMON_CLASSES.includes(initialData.className) ? '' : (initialData.className || '')
  );

  const [selectedSubject, setSelectedSubject] = useState(
    COMMON_SUBJECTS.includes(initialData.subject) ? initialData.subject : (initialData.subject ? 'Custom' : 'Science')
  );
  const [customSubject, setCustomSubject] = useState(
    COMMON_SUBJECTS.includes(initialData.subject) ? '' : (initialData.subject || '')
  );

  const [syllabusTitle, setSyllabusTitle] = useState(initialData.title || '');
  const [structureMode, setStructureMode] = useState(initialData.structureMode || 'upload'); // 'manual' | 'upload'
  const [error, setError] = useState('');

  const handleProceed = (e) => {
    e.preventDefault();
    const finalClass = selectedClass === 'Custom' ? customClass.trim() : selectedClass;
    const finalSubject = selectedSubject === 'Custom' ? customSubject.trim() : selectedSubject;

    if (!finalClass) {
      setError('Please specify a valid Class/Grade.');
      return;
    }
    if (!finalSubject) {
      setError('Please specify a Subject.');
      return;
    }

    setError('');
    onNext({
      className: finalClass,
      subject: finalSubject,
      title: syllabusTitle.trim() || `${finalClass} ${finalSubject} Assessment`,
      structureMode,
    });
  };

  return (
    <div style={styles.card} className="glass">
      <div style={styles.header}>
        <h2 style={styles.title}>Academic Information</h2>
        <p style={styles.subtitle}>
          Configure the target grade, subject, and syllabus input method for this assessment.
        </p>
      </div>

      {error && (
        <div style={styles.errorBox}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="2">
            <circle cx="12" cy="12" r="10"/>
            <line x1="12" y1="8" x2="12" y2="12"/>
            <line x1="12" y1="16" x2="12.01" y2="16"/>
          </svg>
          {error}
        </div>
      )}

      <form onSubmit={handleProceed} style={styles.form}>
        {/* Class / Grade Selection */}
        <div style={styles.fieldGroup}>
          <label style={styles.label}>Class / Grade Level</label>
          <div style={styles.pillGrid}>
            {COMMON_CLASSES.map((cls) => (
              <button
                type="button"
                key={cls}
                style={{
                  ...styles.pillBtn,
                  ...(selectedClass === cls ? styles.pillBtnActive : {}),
                }}
                onClick={() => setSelectedClass(cls)}
              >
                {cls}
              </button>
            ))}
          </div>
          {selectedClass === 'Custom' && (
            <input
              type="text"
              placeholder="Enter grade / class name (e.g. Grade 11 AP Biology)"
              value={customClass}
              onChange={(e) => setCustomClass(e.target.value)}
              style={styles.input}
              autoFocus
            />
          )}
        </div>

        {/* Subject Selection */}
        <div style={styles.fieldGroup}>
          <label style={styles.label}>Subject</label>
          <div style={styles.pillGrid}>
            {COMMON_SUBJECTS.map((subj) => (
              <button
                type="button"
                key={subj}
                style={{
                  ...styles.pillBtn,
                  ...(selectedSubject === subj ? styles.pillBtnActive : {}),
                }}
                onClick={() => setSelectedSubject(subj)}
              >
                {subj}
              </button>
            ))}
          </div>
          {selectedSubject === 'Custom' && (
            <input
              type="text"
              placeholder="Enter subject name"
              value={customSubject}
              onChange={(e) => setCustomSubject(e.target.value)}
              style={styles.input}
              autoFocus
            />
          )}
        </div>

        {/* Assessment / Syllabus Title */}
        <div style={styles.fieldGroup}>
          <label style={styles.label}>Assessment Title (Optional)</label>
          <input
            type="text"
            placeholder="e.g. Mid-Term Science Assessment 2026"
            value={syllabusTitle}
            onChange={(e) => setSyllabusTitle(e.target.value)}
            style={styles.input}
          />
        </div>

        {/* Syllabus Input Mode */}
        <div style={styles.fieldGroup}>
          <label style={styles.label}>Syllabus Structure Source</label>
          <div style={styles.modeCards}>
            <div
              style={{
                ...styles.modeCard,
                ...(structureMode === 'upload' ? styles.modeCardActive : {}),
              }}
              onClick={() => setStructureMode('upload')}
            >
              <div style={styles.modeCardHeader}>
                <div style={styles.modeIcon}>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                    <polyline points="17 8 12 3 7 8"/>
                    <line x1="12" y1="3" x2="12" y2="15"/>
                  </svg>
                </div>
                <div>
                  <div style={styles.modeTitle}>Upload Full Syllabus</div>
                  <div style={styles.modeSub}>PDF, DOCX, PPTX, or TXT up to 100 MB</div>
                </div>
              </div>
              <p style={styles.modeDesc}>
                Algorithm 1 extracts text, creates topic chunks, and automatically maps curriculum units & topics with AI.
              </p>
            </div>

            <div
              style={{
                ...styles.modeCard,
                ...(structureMode === 'manual' ? styles.modeCardActive : {}),
              }}
              onClick={() => setStructureMode('manual')}
            >
              <div style={styles.modeCardHeader}>
                <div style={styles.modeIcon}>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
                  </svg>
                </div>
                <div>
                  <div style={styles.modeTitle}>Define Units Manually</div>
                  <div style={styles.modeSub}>Enter custom units and topics</div>
                </div>
              </div>
              <p style={styles.modeDesc}>
                Directly define unit names, topics, subtopics, and optional learning objectives without uploading a file.
              </p>
            </div>
          </div>
        </div>

        {/* Action Button */}
        <div style={styles.actions}>
          <button type="submit" style={styles.submitBtn}>
            Continue to Syllabus Setup
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="5" y1="12" x2="19" y2="12"/>
              <polyline points="12 5 19 12 12 19"/>
            </svg>
          </button>
        </div>
      </form>
    </div>
  );
}

const styles = {
  card: {
    padding: '32px',
    borderRadius: '16px',
    border: '1px solid var(--color-border)',
    maxWidth: '800px',
    margin: '0 auto',
  },
  header: {
    marginBottom: '24px',
  },
  title: {
    fontSize: '22px',
    fontWeight: '700',
    color: 'var(--color-text)',
    marginBottom: '6px',
  },
  subtitle: {
    fontSize: '14px',
    color: 'var(--color-text-muted)',
  },
  errorBox: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    padding: '12px 16px',
    background: 'rgba(239,68,68,0.1)',
    border: '1px solid rgba(239,68,68,0.25)',
    borderRadius: '8px',
    color: '#f87171',
    fontSize: '13px',
    marginBottom: '20px',
  },
  form: {
    display: 'flex',
    flexDirection: 'column',
    gap: '24px',
  },
  fieldGroup: {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  },
  label: {
    fontSize: '13px',
    fontWeight: '600',
    color: 'var(--color-text)',
    letterSpacing: '0.2px',
  },
  pillGrid: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '8px',
  },
  pillBtn: {
    padding: '8px 16px',
    borderRadius: '20px',
    background: 'rgba(255,255,255,0.04)',
    border: '1px solid var(--color-border)',
    color: 'var(--color-text-muted)',
    fontSize: '13px',
    cursor: 'pointer',
    transition: 'all 0.15s',
  },
  pillBtnActive: {
    background: 'linear-gradient(135deg, rgba(37,99,235,0.2), rgba(124,58,237,0.2))',
    borderColor: '#3b82f6',
    color: 'var(--color-primary-400)',
    fontWeight: '600',
  },
  input: {
    width: '100%',
    height: '42px',
    background: 'rgba(255,255,255,0.03)',
    border: '1px solid var(--color-border)',
    borderRadius: '10px',
    color: 'var(--color-text)',
    fontSize: '14px',
    padding: '0 14px',
    outline: 'none',
    marginTop: '6px',
  },
  modeCards: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: '16px',
  },
  modeCard: {
    padding: '18px',
    borderRadius: '12px',
    background: 'rgba(255,255,255,0.02)',
    border: '1px solid var(--color-border)',
    cursor: 'pointer',
    transition: 'all 0.2s',
  },
  modeCardActive: {
    background: 'rgba(59,130,246,0.08)',
    borderColor: '#3b82f6',
    boxShadow: '0 0 15px rgba(59,130,246,0.15)',
  },
  modeCardHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    marginBottom: '10px',
  },
  modeIcon: {
    width: '38px',
    height: '38px',
    borderRadius: '10px',
    background: 'rgba(59,130,246,0.15)',
    color: '#60a5fa',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  modeTitle: {
    fontSize: '15px',
    fontWeight: '600',
    color: 'var(--color-text)',
  },
  modeSub: {
    fontSize: '11px',
    color: 'var(--color-text-faint)',
  },
  modeDesc: {
    fontSize: '12px',
    color: 'var(--color-text-muted)',
    lineHeight: '1.4',
    margin: 0,
  },
  actions: {
    display: 'flex',
    justifyContent: 'flex-end',
    marginTop: '12px',
  },
  submitBtn: {
    padding: '12px 24px',
    borderRadius: '10px',
    background: 'linear-gradient(135deg, #2563eb, #7c3aed)',
    color: 'white',
    fontSize: '14px',
    fontWeight: '600',
    border: 'none',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    boxShadow: '0 4px 16px rgba(37,99,235,0.3)',
  },
};

