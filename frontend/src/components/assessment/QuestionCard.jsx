import React, { useState } from 'react';
import toast from 'react-hot-toast';

export default function QuestionCard({
  question,
  onEdit,
  onDelete,
  onRegenerate,
  isRegenerating,
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [editedText, setEditedText] = useState(question.questionText);
  const [editedMarks, setEditedMarks] = useState(question.marks);
  const [editedOptions, setEditedOptions] = useState(question.options || []);
  const [editedCorrectAnswer, setEditedCorrectAnswer] = useState(question.correctAnswer || 'A');
  const [editedGuidance, setEditedGuidance] = useState(question.answerGuidance || '');
  const [editedExplanation, setEditedExplanation] = useState(question.explanation || '');

  const handleSaveEdit = async () => {
    if (!editedText.trim()) {
      toast.error('Question text cannot be empty.');
      return;
    }
    const updatePayload = {
      questionText: editedText.trim(),
      marks: parseFloat(editedMarks) || 1,
      options: editedOptions,
      correctAnswer: editedCorrectAnswer,
      answerGuidance: editedGuidance.trim() || null,
      explanation: editedExplanation.trim() || null,
    };
    const success = await onEdit(question._id, updatePayload);
    if (success) {
      setIsEditing(false);
      toast.success('Question updated successfully.');
    }
  };

  const handleCancelEdit = () => {
    setEditedText(question.questionText);
    setEditedMarks(question.marks);
    setEditedOptions(question.options || []);
    setEditedCorrectAnswer(question.correctAnswer || 'A');
    setEditedGuidance(question.answerGuidance || '');
    setEditedExplanation(question.explanation || '');
    setIsEditing(false);
  };

  const updateOptionText = (key, text) => {
    setEditedOptions((prev) =>
      prev.map((opt) => (opt.key === key ? { ...opt, text } : opt))
    );
  };

  const diffColors = {
    easy: { color: '#34d399', bg: 'rgba(52,211,153,0.12)' },
    medium: { color: '#fbbf24', bg: 'rgba(251,191,36,0.12)' },
    hard: { color: '#f87171', bg: 'rgba(248,113,113,0.12)' },
  };
  const diffMeta = diffColors[question.difficulty?.toLowerCase()] || diffColors.medium;

  return (
    <div style={styles.card} className="glass">
      {/* Header bar */}
      <div style={styles.header}>
        <div style={styles.badgeGroup}>
          <span style={styles.refBadge}>{question.questionRef}</span>
          <span style={styles.typeBadge}>
            {question.questionType === 'mcq'
              ? 'Multiple Choice'
              : question.questionType === 'short_answer'
              ? 'Short Answer'
              : 'Long Answer'}
          </span>
          <span
            style={{
              ...styles.diffBadge,
              color: diffMeta.color,
              background: diffMeta.bg,
            }}
          >
            {question.difficulty?.toUpperCase()}
          </span>
          <span style={styles.marksBadge}>{question.marks} Marks</span>

          {question.isRegenerated && (
            <span style={styles.regenBadge}>AI Regenerated</span>
          )}
        </div>

        {/* Action Buttons */}
        <div style={styles.actionGroup}>
          {!isEditing ? (
            <>
              <button
                type="button"
                onClick={() => setIsEditing(true)}
                style={styles.iconBtn}
                title="Edit Question"
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                  <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
                </svg>
              </button>
              <button
                type="button"
                onClick={() => onRegenerate(question._id)}
                disabled={isRegenerating}
                style={styles.iconBtn}
                title="Regenerate Single Question"
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  style={{ animation: isRegenerating ? 'spin 1s linear infinite' : 'none' }}
                >
                  <polyline points="23 4 23 10 17 10"/>
                  <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
                </svg>
              </button>
              <button
                type="button"
                onClick={() => onDelete(question._id)}
                style={{ ...styles.iconBtn, color: '#f87171' }}
                title="Delete Question"
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <polyline points="3 6 5 6 21 6"/>
                  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                </svg>
              </button>
            </>
          ) : (
            <>
              <button type="button" onClick={handleSaveEdit} style={styles.saveBtn}>
                Save
              </button>
              <button type="button" onClick={handleCancelEdit} style={styles.cancelBtn}>
                Cancel
              </button>
            </>
          )}
        </div>
      </div>

      {/* Curriculum tags & Citation */}
      <div style={styles.metaRow}>
        {question.unitName && (
          <span style={styles.curriculumTag}>
            <strong>Unit:</strong> {question.unitName}
          </span>
        )}
        {question.topicName && (
          <span style={styles.curriculumTag}>
            <strong>Topic:</strong> {question.topicName}
          </span>
        )}
        {question.sourceDocument && (
          <span style={styles.citationTag}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
              <polyline points="14 2 14 8 20 8"/>
            </svg>
            Source: {question.sourceDocument} {question.sourcePageNumber ? `(p. ${question.sourcePageNumber})` : ''}
          </span>
        )}
      </div>

      {/* Question Content Body */}
      <div style={styles.body}>
        {!isEditing ? (
          <div style={styles.questionText}>{question.questionText}</div>
        ) : (
          <div style={styles.editForm}>
            <label style={styles.fieldLabel}>Question Text</label>
            <textarea
              value={editedText}
              onChange={(e) => setEditedText(e.target.value)}
              style={styles.textarea}
              rows={3}
            />

            <div style={styles.marksEditRow}>
              <label style={styles.fieldLabel}>Marks:</label>
              <input
                type="number"
                min="0.5"
                step="0.5"
                value={editedMarks}
                onChange={(e) => setEditedMarks(e.target.value)}
                style={styles.marksInput}
              />
            </div>
          </div>
        )}

        {/* MCQ Options Rendering */}
        {question.questionType === 'mcq' && (
          <div style={styles.optionsWrap}>
            {!isEditing ? (
              (question.options || []).map((opt) => {
                const isCorrect = opt.key === question.correctAnswer;
                return (
                  <div
                    key={opt.key}
                    style={{
                      ...styles.optionRow,
                      ...(isCorrect ? styles.optionCorrect : {}),
                    }}
                  >
                    <span
                      style={{
                        ...styles.optionKey,
                        ...(isCorrect ? styles.optionKeyCorrect : {}),
                      }}
                    >
                      {opt.key}
                    </span>
                    <span style={styles.optionText}>{opt.text}</span>
                    {isCorrect && (
                      <span style={styles.correctIndicator}>✓ Correct Answer</span>
                    )}
                  </div>
                );
              })
            ) : (
              <div style={styles.editOptionsBlock}>
                <label style={styles.fieldLabel}>Edit Options & Select Correct Key</label>
                {editedOptions.map((opt) => (
                  <div key={opt.key} style={styles.editOptionRow}>
                    <input
                      type="radio"
                      name={`correct-${question._id}`}
                      checked={editedCorrectAnswer === opt.key}
                      onChange={() => setEditedCorrectAnswer(opt.key)}
                      style={styles.radio}
                    />
                    <span style={styles.optionKey}>{opt.key}</span>
                    <input
                      type="text"
                      value={opt.text}
                      onChange={(e) => updateOptionText(opt.key, e.target.value)}
                      style={styles.editOptionInput}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Answer Guidance / Marking Criteria */}
        {question.answerGuidance && !isEditing && (
          <div style={styles.guidanceBox}>
            <div style={styles.guidanceTitle}>Answer Guidance & Marking Criteria</div>
            <div style={styles.guidanceContent}>{question.answerGuidance}</div>
          </div>
        )}

        {/* Explanation for MCQs */}
        {question.explanation && !isEditing && (
          <div style={styles.explanationBox}>
            <span style={styles.explanationTitle}>Explanation: </span>
            <span style={styles.explanationText}>{question.explanation}</span>
          </div>
        )}

        {/* Guidance Edit in Edit Mode */}
        {isEditing && question.questionType !== 'mcq' && (
          <div style={styles.editField}>
            <label style={styles.fieldLabel}>Answer Guidance & Marking Scheme</label>
            <textarea
              value={editedGuidance}
              onChange={(e) => setEditedGuidance(e.target.value)}
              style={styles.textarea}
              rows={2}
            />
          </div>
        )}
      </div>

      {/* Footer Interface for Algorithm 3 */}
      <div style={styles.cardFooter}>
        <div style={styles.statusGroup}>
          <span style={styles.draftBadge}>Draft</span>
          <span style={styles.algo3Interface}>
            Awaiting Algorithm 3 Semantic Validation & Teacher Approval
          </span>
        </div>
      </div>
    </div>
  );
}

const styles = {
  card: {
    borderRadius: '12px',
    border: '1px solid var(--color-border)',
    padding: '20px',
    background: 'rgba(255,255,255,0.02)',
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '10px',
  },
  badgeGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    flexWrap: 'wrap',
  },
  refBadge: {
    fontSize: '12px',
    fontWeight: '700',
    color: '#60a5fa',
    background: 'rgba(59,130,246,0.15)',
    padding: '3px 8px',
    borderRadius: '6px',
    border: '1px solid rgba(59,130,246,0.3)',
  },
  typeBadge: {
    fontSize: '11px',
    fontWeight: '600',
    color: 'var(--color-text-muted)',
    background: 'rgba(255,255,255,0.04)',
    padding: '3px 8px',
    borderRadius: '6px',
    border: '1px solid var(--color-border)',
  },
  diffBadge: {
    fontSize: '11px',
    fontWeight: '700',
    padding: '3px 8px',
    borderRadius: '6px',
    letterSpacing: '0.4px',
  },
  marksBadge: {
    fontSize: '11px',
    fontWeight: '700',
    color: '#34d399',
    background: 'rgba(16,185,129,0.12)',
    padding: '3px 8px',
    borderRadius: '6px',
  },
  regenBadge: {
    fontSize: '10px',
    fontWeight: '600',
    color: '#a78bfa',
    background: 'rgba(124,58,237,0.15)',
    padding: '2px 6px',
    borderRadius: '4px',
  },
  actionGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
  },
  iconBtn: {
    width: '32px',
    height: '32px',
    borderRadius: '6px',
    background: 'rgba(255,255,255,0.04)',
    border: '1px solid var(--color-border)',
    color: 'var(--color-text-muted)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    transition: 'all 0.15s',
  },
  saveBtn: {
    padding: '5px 12px',
    borderRadius: '6px',
    background: '#10b981',
    color: 'white',
    fontSize: '12px',
    fontWeight: '600',
    border: 'none',
    cursor: 'pointer',
  },
  cancelBtn: {
    padding: '5px 12px',
    borderRadius: '6px',
    background: 'rgba(255,255,255,0.06)',
    color: 'var(--color-text-muted)',
    fontSize: '12px',
    border: '1px solid var(--color-border)',
    cursor: 'pointer',
  },
  metaRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    flexWrap: 'wrap',
    fontSize: '12px',
    color: 'var(--color-text-faint)',
  },
  curriculumTag: {
    background: 'rgba(255,255,255,0.02)',
    padding: '2px 6px',
    borderRadius: '4px',
    border: '1px solid rgba(255,255,255,0.06)',
  },
  citationTag: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    color: '#94a3b8',
    background: 'rgba(148,163,184,0.08)',
    padding: '2px 8px',
    borderRadius: '4px',
  },
  body: {
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
    marginTop: '4px',
  },
  questionText: {
    fontSize: '15px',
    fontWeight: '500',
    color: 'var(--color-text)',
    lineHeight: '1.5',
  },
  optionsWrap: {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    marginTop: '6px',
  },
  optionRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    padding: '8px 12px',
    borderRadius: '8px',
    background: 'rgba(255,255,255,0.02)',
    border: '1px solid rgba(255,255,255,0.05)',
  },
  optionCorrect: {
    background: 'rgba(16,185,129,0.06)',
    borderColor: 'rgba(16,185,129,0.25)',
  },
  optionKey: {
    width: '22px',
    height: '22px',
    borderRadius: '50%',
    background: 'rgba(255,255,255,0.08)',
    fontSize: '11px',
    fontWeight: '700',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: 'var(--color-text-muted)',
    flexShrink: 0,
  },
  optionKeyCorrect: {
    background: '#10b981',
    color: 'white',
  },
  optionText: {
    fontSize: '13px',
    color: 'var(--color-text)',
    flex: 1,
  },
  correctIndicator: {
    fontSize: '11px',
    fontWeight: '600',
    color: '#34d399',
  },
  guidanceBox: {
    padding: '10px 14px',
    borderRadius: '8px',
    background: 'rgba(59,130,246,0.04)',
    border: '1px solid rgba(59,130,246,0.15)',
  },
  guidanceTitle: {
    fontSize: '11px',
    fontWeight: '700',
    color: '#60a5fa',
    textTransform: 'uppercase',
    letterSpacing: '0.5px',
    marginBottom: '4px',
  },
  guidanceContent: {
    fontSize: '12px',
    color: 'var(--color-text-muted)',
    lineHeight: '1.4',
  },
  explanationBox: {
    fontSize: '12px',
    color: 'var(--color-text-faint)',
    fontStyle: 'italic',
  },
  explanationTitle: {
    fontWeight: '600',
    color: 'var(--color-text-muted)',
  },
  explanationText: {},
  editForm: {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  },
  fieldLabel: {
    fontSize: '12px',
    fontWeight: '600',
    color: 'var(--color-text-faint)',
  },
  textarea: {
    width: '100%',
    background: 'rgba(255,255,255,0.04)',
    border: '1px solid var(--color-border)',
    borderRadius: '8px',
    color: 'var(--color-text)',
    fontSize: '14px',
    padding: '10px',
    outline: 'none',
  },
  marksEditRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
  },
  marksInput: {
    width: '70px',
    height: '32px',
    background: 'rgba(255,255,255,0.04)',
    border: '1px solid var(--color-border)',
    borderRadius: '6px',
    color: 'var(--color-text)',
    fontSize: '13px',
    fontWeight: '600',
    padding: '0 8px',
    textAlign: 'center',
  },
  editOptionsBlock: {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  },
  editOptionRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
  },
  radio: {
    accentColor: '#10b981',
    cursor: 'pointer',
  },
  editOptionInput: {
    flex: 1,
    height: '32px',
    background: 'rgba(255,255,255,0.04)',
    border: '1px solid var(--color-border)',
    borderRadius: '6px',
    color: 'var(--color-text)',
    fontSize: '13px',
    padding: '0 10px',
    outline: 'none',
  },
  editField: {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
  },
  cardFooter: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: '10px',
    borderTop: '1px solid rgba(255,255,255,0.04)',
  },
  statusGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
  },
  draftBadge: {
    fontSize: '10px',
    fontWeight: '700',
    color: '#fbbf24',
    background: 'rgba(251,191,36,0.12)',
    padding: '2px 6px',
    borderRadius: '4px',
    textTransform: 'uppercase',
  },
  algo3Interface: {
    fontSize: '11px',
    color: 'var(--color-text-faint)',
  },
};

