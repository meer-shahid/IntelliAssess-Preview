import React, { useState, useEffect } from 'react';
import syllabusService from '../../services/syllabusService';
import toast from 'react-hot-toast';

export default function AssessmentConfigStep({
  syllabusId,
  academicInfo,
  onGenerate,
  onBack,
  isGenerating,
}) {
  const [units, setUnits] = useState([]);
  const [selectedUnitIds, setSelectedUnitIds] = useState([]);
  const [selectedTopicIds, setSelectedTopicIds] = useState([]);

  // Difficulty settings
  const [difficulty, setDifficulty] = useState('medium'); // 'easy' | 'medium' | 'hard' | 'mixed'
  const [difficultyDistribution, setDifficultyDistribution] = useState({
    easy: 30,
    medium: 40,
    hard: 30,
  });

  // Section configurations
  const [enabledSections, setEnabledSections] = useState({
    mcq: true,
    short_answer: true,
    long_answer: true,
  });

  const [sectionConfigs, setSectionConfigs] = useState({
    mcq: { count: 5, marksPerQuestion: 1 },
    short_answer: { count: 3, marksPerQuestion: 2 },
    long_answer: { count: 2, marksPerQuestion: 5 },
  });

  // Load units & topics for this syllabus
  useEffect(() => {
    async function loadUnits() {
      if (!syllabusId) return;
      try {
        const res = await syllabusService.getSyllabus(syllabusId);
        if (res.success && res.data?.syllabus?.units) {
          const uList = res.data.syllabus.units;
          setUnits(uList);
          // Default: select all units and topics
          const uIds = uList.map((u) => u._id);
          setSelectedUnitIds(uIds);

          const tIds = [];
          uList.forEach((u) => {
            (u.topics || []).forEach((t) => tIds.push(t._id));
          });
          setSelectedTopicIds(tIds);
        }
      } catch (err) {
        console.warn('Could not load units for configuration:', err);
      }
    }
    loadUnits();
  }, [syllabusId]);

  // Unit toggle
  const toggleUnit = (uId) => {
    const isSelected = selectedUnitIds.includes(uId);
    const unit = units.find((u) => u._id === uId);
    const unitTopicIds = (unit?.topics || []).map((t) => t._id);

    if (isSelected) {
      setSelectedUnitIds((prev) => prev.filter((id) => id !== uId));
      setSelectedTopicIds((prev) => prev.filter((id) => !unitTopicIds.includes(id)));
    } else {
      setSelectedUnitIds((prev) => [...prev, uId]);
      setSelectedTopicIds((prev) => [...new Set([...prev, ...unitTopicIds])]);
    }
  };

  // Topic toggle
  const toggleTopic = (tId, parentUnitId) => {
    const isSelected = selectedTopicIds.includes(tId);
    if (isSelected) {
      setSelectedTopicIds((prev) => prev.filter((id) => id !== tId));
    } else {
      setSelectedTopicIds((prev) => [...prev, tId]);
      if (!selectedUnitIds.includes(parentUnitId)) {
        setSelectedUnitIds((prev) => [...prev, parentUnitId]);
      }
    }
  };

  // Calculations
  const calcSectionTotal = (type) => {
    if (!enabledSections[type]) return 0;
    const cfg = sectionConfigs[type];
    return (cfg.count || 0) * (cfg.marksPerQuestion || 0);
  };

  const totalQuestions =
    (enabledSections.mcq ? sectionConfigs.mcq.count : 0) +
    (enabledSections.short_answer ? sectionConfigs.short_answer.count : 0) +
    (enabledSections.long_answer ? sectionConfigs.long_answer.count : 0);

  const grandTotalMarks =
    calcSectionTotal('mcq') +
    calcSectionTotal('short_answer') +
    calcSectionTotal('long_answer');

  // Submit Blueprint to generate
  const handleGenerateClick = (e) => {
    e.preventDefault();

    if (selectedUnitIds.length === 0) {
      toast.error('Please select at least one unit for the assessment.');
      return;
    }

    if (!enabledSections.mcq && !enabledSections.short_answer && !enabledSections.long_answer) {
      toast.error('Please select at least one question type section.');
      return;
    }

    if (difficulty === 'mixed') {
      const sum =
        parseInt(difficultyDistribution.easy || 0) +
        parseInt(difficultyDistribution.medium || 0) +
        parseInt(difficultyDistribution.hard || 0);
      if (sum !== 100) {
        toast.error(`Mixed difficulty percentages must sum to 100%. Current sum: ${sum}%`);
        return;
      }
    }

    const sectionsPayload = [];
    if (enabledSections.mcq && sectionConfigs.mcq.count > 0) {
      sectionsPayload.push({
        questionType: 'mcq',
        count: parseInt(sectionConfigs.mcq.count),
        marksPerQuestion: parseFloat(sectionConfigs.mcq.marksPerQuestion),
      });
    }
    if (enabledSections.short_answer && sectionConfigs.short_answer.count > 0) {
      sectionsPayload.push({
        questionType: 'short_answer',
        count: parseInt(sectionConfigs.short_answer.count),
        marksPerQuestion: parseFloat(sectionConfigs.short_answer.marksPerQuestion),
      });
    }
    if (enabledSections.long_answer && sectionConfigs.long_answer.count > 0) {
      sectionsPayload.push({
        questionType: 'long_answer',
        count: parseInt(sectionConfigs.long_answer.count),
        marksPerQuestion: parseFloat(sectionConfigs.long_answer.marksPerQuestion),
      });
    }

    onGenerate({
      syllabusId,
      assessmentTitle: academicInfo.title,
      selectedUnitIds,
      selectedTopicIds,
      difficulty,
      difficultyDistribution: difficulty === 'mixed' ? difficultyDistribution : null,
      sections: sectionsPayload,
    });
  };

  return (
    <div style={styles.card} className="glass">
      <div style={styles.header}>
        <div style={styles.contextBadge}>
          {academicInfo.className} • {academicInfo.subject}
        </div>
        <h2 style={styles.title}>Assessment Blueprint & AI Generation</h2>
        <p style={styles.subtitle}>
          Algorithm 2: Formulates curriculum-grounded prompts and generates candidate exam questions.
        </p>
      </div>

      <form onSubmit={handleGenerateClick} style={styles.form}>
        {/* Unit & Topic Selection */}
        <div style={styles.sectionCard}>
          <div style={styles.sectionHeader}>
            <span style={styles.sectionNumber}>1</span>
            <div>
              <div style={styles.sectionTitle}>Curriculum Topic Selection</div>
              <div style={styles.sectionSub}>Select the units and topics to include in this assessment</div>
            </div>
          </div>

          <div style={styles.unitSelectorList}>
            {units.length === 0 ? (
              <div style={styles.emptyNote}>No units found for this syllabus.</div>
            ) : (
              units.map((u) => {
                const uChecked = selectedUnitIds.includes(u._id);
                return (
                  <div key={u._id} style={styles.unitSelectBlock}>
                    <label style={styles.unitCheckboxLabel}>
                      <input
                        type="checkbox"
                        checked={uChecked}
                        onChange={() => toggleUnit(u._id)}
                        style={styles.checkbox}
                      />
                      <span style={styles.unitSelectName}>{u.name}</span>
                    </label>

                    {u.topics && u.topics.length > 0 && (
                      <div style={styles.topicCheckboxGroup}>
                        {u.topics.map((t) => (
                          <label key={t._id} style={styles.topicCheckboxLabel}>
                            <input
                              type="checkbox"
                              checked={selectedTopicIds.includes(t._id)}
                              onChange={() => toggleTopic(t._id, u._id)}
                              style={styles.checkbox}
                            />
                            <span style={styles.topicSelectName}>{t.name}</span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Difficulty Level */}
        <div style={styles.sectionCard}>
          <div style={styles.sectionHeader}>
            <span style={styles.sectionNumber}>2</span>
            <div>
              <div style={styles.sectionTitle}>Cognitive Difficulty Level</div>
              <div style={styles.sectionSub}>Bloom's taxonomy difficulty control for generated questions</div>
            </div>
          </div>

          <div style={styles.diffPills}>
            {['easy', 'medium', 'hard', 'mixed'].map((d) => (
              <button
                key={d}
                type="button"
                style={{
                  ...styles.diffBtn,
                  ...(difficulty === d ? styles.diffBtnActive : {}),
                }}
                onClick={() => setDifficulty(d)}
              >
                {d.toUpperCase()}
              </button>
            ))}
          </div>

          {/* Mixed sliders */}
          {difficulty === 'mixed' && (
            <div style={styles.mixedSliders}>
              <div style={styles.sliderRow}>
                <span style={styles.sliderLabel}>Easy: {difficultyDistribution.easy}%</span>
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={difficultyDistribution.easy}
                  onChange={(e) =>
                    setDifficultyDistribution((prev) => ({ ...prev, easy: parseInt(e.target.value) }))
                  }
                  style={styles.slider}
                />
              </div>
              <div style={styles.sliderRow}>
                <span style={styles.sliderLabel}>Medium: {difficultyDistribution.medium}%</span>
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={difficultyDistribution.medium}
                  onChange={(e) =>
                    setDifficultyDistribution((prev) => ({ ...prev, medium: parseInt(e.target.value) }))
                  }
                  style={styles.slider}
                />
              </div>
              <div style={styles.sliderRow}>
                <span style={styles.sliderLabel}>Hard: {difficultyDistribution.hard}%</span>
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={difficultyDistribution.hard}
                  onChange={(e) =>
                    setDifficultyDistribution((prev) => ({ ...prev, hard: parseInt(e.target.value) }))
                  }
                  style={styles.slider}
                />
              </div>
              <div style={styles.sliderTotal}>
                Total: {(parseInt(difficultyDistribution.easy) || 0) +
                  (parseInt(difficultyDistribution.medium) || 0) +
                  (parseInt(difficultyDistribution.hard) || 0)}% (must equal 100%)
              </div>
            </div>
          )}
        </div>

        {/* Question Types & Section Configurations */}
        <div style={styles.sectionCard}>
          <div style={styles.sectionHeader}>
            <span style={styles.sectionNumber}>3</span>
            <div>
              <div style={styles.sectionTitle}>Section-Wise Question Types & Marks</div>
              <div style={styles.sectionSub}>Configure question counts and marks per section</div>
            </div>
          </div>

          <div style={styles.tableWrap}>
            <table style={styles.configTable}>
              <thead>
                <tr>
                  <th style={styles.th}>Enable</th>
                  <th style={styles.th}>Question Type</th>
                  <th style={styles.th}>Count</th>
                  <th style={styles.th}>Marks / Question</th>
                  <th style={styles.th}>Section Total</th>
                </tr>
              </thead>
              <tbody>
                {/* MCQ */}
                <tr style={styles.tr}>
                  <td style={styles.td}>
                    <input
                      type="checkbox"
                      checked={enabledSections.mcq}
                      onChange={(e) =>
                        setEnabledSections((prev) => ({ ...prev, mcq: e.target.checked }))
                      }
                      style={styles.checkbox}
                    />
                  </td>
                  <td style={styles.td}>
                    <span style={styles.typeLabel}>Multiple Choice (MCQ)</span>
                    <span style={styles.typeDesc}>4 options (A-D), 1 correct answer</span>
                  </td>
                  <td style={styles.td}>
                    <input
                      type="number"
                      min="1"
                      max="50"
                      value={sectionConfigs.mcq.count}
                      disabled={!enabledSections.mcq}
                      onChange={(e) =>
                        setSectionConfigs((prev) => ({
                          ...prev,
                          mcq: { ...prev.mcq, count: parseInt(e.target.value) || 0 },
                        }))
                      }
                      style={styles.tableInput}
                    />
                  </td>
                  <td style={styles.td}>
                    <input
                      type="number"
                      min="0.5"
                      step="0.5"
                      value={sectionConfigs.mcq.marksPerQuestion}
                      disabled={!enabledSections.mcq}
                      onChange={(e) =>
                        setSectionConfigs((prev) => ({
                          ...prev,
                          mcq: { ...prev.mcq, marksPerQuestion: parseFloat(e.target.value) || 0 },
                        }))
                      }
                      style={styles.tableInput}
                    />
                  </td>
                  <td style={styles.tdBold}>{calcSectionTotal('mcq')} Marks</td>
                </tr>

                {/* Short Answer */}
                <tr style={styles.tr}>
                  <td style={styles.td}>
                    <input
                      type="checkbox"
                      checked={enabledSections.short_answer}
                      onChange={(e) =>
                        setEnabledSections((prev) => ({ ...prev, short_answer: e.target.checked }))
                      }
                      style={styles.checkbox}
                    />
                  </td>
                  <td style={styles.td}>
                    <span style={styles.typeLabel}>Short Answer</span>
                    <span style={styles.typeDesc}>Concise, key-point answers</span>
                  </td>
                  <td style={styles.td}>
                    <input
                      type="number"
                      min="1"
                      max="30"
                      value={sectionConfigs.short_answer.count}
                      disabled={!enabledSections.short_answer}
                      onChange={(e) =>
                        setSectionConfigs((prev) => ({
                          ...prev,
                          short_answer: { ...prev.short_answer, count: parseInt(e.target.value) || 0 },
                        }))
                      }
                      style={styles.tableInput}
                    />
                  </td>
                  <td style={styles.td}>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={sectionConfigs.short_answer.marksPerQuestion}
                      disabled={!enabledSections.short_answer}
                      onChange={(e) =>
                        setSectionConfigs((prev) => ({
                          ...prev,
                          short_answer: {
                            ...prev.short_answer,
                            marksPerQuestion: parseFloat(e.target.value) || 0,
                          },
                        }))
                      }
                      style={styles.tableInput}
                    />
                  </td>
                  <td style={styles.tdBold}>{calcSectionTotal('short_answer')} Marks</td>
                </tr>

                {/* Long Answer */}
                <tr style={styles.tr}>
                  <td style={styles.td}>
                    <input
                      type="checkbox"
                      checked={enabledSections.long_answer}
                      onChange={(e) =>
                        setEnabledSections((prev) => ({ ...prev, long_answer: e.target.checked }))
                      }
                      style={styles.checkbox}
                    />
                  </td>
                  <td style={styles.td}>
                    <span style={styles.typeLabel}>Long Answer</span>
                    <span style={styles.typeDesc}>Descriptive with rubric guidance</span>
                  </td>
                  <td style={styles.td}>
                    <input
                      type="number"
                      min="1"
                      max="20"
                      value={sectionConfigs.long_answer.count}
                      disabled={!enabledSections.long_answer}
                      onChange={(e) =>
                        setSectionConfigs((prev) => ({
                          ...prev,
                          long_answer: { ...prev.long_answer, count: parseInt(e.target.value) || 0 },
                        }))
                      }
                      style={styles.tableInput}
                    />
                  </td>
                  <td style={styles.td}>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={sectionConfigs.long_answer.marksPerQuestion}
                      disabled={!enabledSections.long_answer}
                      onChange={(e) =>
                        setSectionConfigs((prev) => ({
                          ...prev,
                          long_answer: {
                            ...prev.long_answer,
                            marksPerQuestion: parseFloat(e.target.value) || 0,
                          },
                        }))
                      }
                      style={styles.tableInput}
                    />
                  </td>
                  <td style={styles.tdBold}>{calcSectionTotal('long_answer')} Marks</td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Blueprint Totals Bar */}
          <div style={styles.summaryBar}>
            <div style={styles.summaryItem}>
              <span style={styles.summaryLabel}>Total Questions:</span>
              <span style={styles.summaryValue}>{totalQuestions}</span>
            </div>
            <div style={styles.summaryItem}>
              <span style={styles.summaryLabel}>Total Marks:</span>
              <span style={{ ...styles.summaryValue, color: '#10b981' }}>{grandTotalMarks} Marks</span>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div style={styles.footerActions}>
          <button type="button" onClick={onBack} disabled={isGenerating} style={styles.backBtn}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="19" y1="12" x2="5" y2="12"/>
              <polyline points="12 19 5 12 12 5"/>
            </svg>
            Back
          </button>

          <button
            type="submit"
            disabled={isGenerating || totalQuestions === 0}
            style={{
              ...styles.generateBtn,
              ...(isGenerating || totalQuestions === 0 ? styles.btnDisabled : {}),
            }}
          >
            {isGenerating ? (
              <>
                <div style={styles.spinner} />
                Generating Curriculum-Aligned Questions (Algorithm 2)...
              </>
            ) : (
              <>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/>
                </svg>
                Generate {totalQuestions} Questions with AI
              </>
            )}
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
    maxWidth: '920px',
    margin: '0 auto',
  },
  header: {
    marginBottom: '24px',
  },
  contextBadge: {
    display: 'inline-block',
    fontSize: '11px',
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: '0.8px',
    color: '#60a5fa',
    background: 'rgba(59,130,246,0.12)',
    padding: '4px 10px',
    borderRadius: '6px',
    marginBottom: '8px',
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
  form: {
    display: 'flex',
    flexDirection: 'column',
    gap: '20px',
  },
  sectionCard: {
    padding: '20px',
    borderRadius: '12px',
    background: 'rgba(255,255,255,0.02)',
    border: '1px solid var(--color-border)',
  },
  sectionHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    marginBottom: '16px',
  },
  sectionNumber: {
    width: '26px',
    height: '26px',
    borderRadius: '50%',
    background: 'rgba(59,130,246,0.2)',
    color: '#60a5fa',
    fontSize: '13px',
    fontWeight: '700',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: {
    fontSize: '15px',
    fontWeight: '600',
    color: 'var(--color-text)',
  },
  sectionSub: {
    fontSize: '12px',
    color: 'var(--color-text-faint)',
  },
  unitSelectorList: {
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
  },
  emptyNote: {
    fontSize: '13px',
    color: 'var(--color-text-faint)',
  },
  unitSelectBlock: {
    padding: '12px 14px',
    borderRadius: '8px',
    background: 'rgba(255,255,255,0.02)',
    border: '1px solid var(--color-border)',
  },
  unitCheckboxLabel: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    cursor: 'pointer',
  },
  checkbox: {
    accentColor: '#3b82f6',
    width: '16px',
    height: '16px',
    cursor: 'pointer',
  },
  unitSelectName: {
    fontSize: '14px',
    fontWeight: '600',
    color: 'var(--color-text)',
  },
  topicCheckboxGroup: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '10px 18px',
    paddingLeft: '26px',
    marginTop: '10px',
    paddingTop: '8px',
    borderTop: '1px solid rgba(255,255,255,0.04)',
  },
  topicCheckboxLabel: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    cursor: 'pointer',
  },
  topicSelectName: {
    fontSize: '13px',
    color: 'var(--color-text-muted)',
  },
  diffPills: {
    display: 'flex',
    gap: '10px',
  },
  diffBtn: {
    flex: 1,
    padding: '10px',
    borderRadius: '8px',
    background: 'rgba(255,255,255,0.04)',
    border: '1px solid var(--color-border)',
    color: 'var(--color-text-muted)',
    fontSize: '13px',
    fontWeight: '600',
    cursor: 'pointer',
    transition: 'all 0.15s',
  },
  diffBtnActive: {
    background: 'linear-gradient(135deg, rgba(37,99,235,0.25), rgba(124,58,237,0.25))',
    borderColor: '#3b82f6',
    color: '#60a5fa',
  },
  mixedSliders: {
    marginTop: '16px',
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
    padding: '14px',
    borderRadius: '8px',
    background: 'rgba(255,255,255,0.02)',
    border: '1px solid var(--color-border)',
  },
  sliderRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '14px',
  },
  sliderLabel: {
    width: '110px',
    fontSize: '13px',
    color: 'var(--color-text-muted)',
  },
  slider: {
    flex: 1,
    accentColor: '#3b82f6',
  },
  sliderTotal: {
    fontSize: '12px',
    fontWeight: '600',
    color: '#60a5fa',
    textAlign: 'right',
  },
  tableWrap: {
    overflowX: 'auto',
  },
  configTable: {
    width: '100%',
    borderCollapse: 'collapse',
  },
  th: {
    textAlign: 'left',
    padding: '10px 12px',
    fontSize: '12px',
    fontWeight: '600',
    color: 'var(--color-text-faint)',
    textTransform: 'uppercase',
    letterSpacing: '0.5px',
    borderBottom: '1px solid var(--color-border)',
  },
  tr: {
    borderBottom: '1px solid rgba(255,255,255,0.04)',
  },
  td: {
    padding: '12px',
    fontSize: '13px',
    verticalAlign: 'middle',
  },
  tdBold: {
    padding: '12px',
    fontSize: '14px',
    fontWeight: '700',
    color: 'var(--color-text)',
    whiteSpace: 'nowrap',
  },
  typeLabel: {
    display: 'block',
    fontWeight: '600',
    color: 'var(--color-text)',
  },
  typeDesc: {
    display: 'block',
    fontSize: '11px',
    color: 'var(--color-text-faint)',
  },
  tableInput: {
    width: '70px',
    height: '34px',
    background: 'rgba(255,255,255,0.04)',
    border: '1px solid var(--color-border)',
    borderRadius: '6px',
    color: 'var(--color-text)',
    fontSize: '13px',
    fontWeight: '600',
    textAlign: 'center',
    outline: 'none',
  },
  summaryBar: {
    display: 'flex',
    justifyContent: 'flex-end',
    gap: '24px',
    paddingTop: '16px',
    marginTop: '12px',
    borderTop: '1px solid var(--color-border)',
  },
  summaryItem: {
    display: 'flex',
    alignItems: 'baseline',
    gap: '8px',
  },
  summaryLabel: {
    fontSize: '13px',
    color: 'var(--color-text-faint)',
  },
  summaryValue: {
    fontSize: '16px',
    fontWeight: '700',
    color: 'var(--color-text)',
  },
  footerActions: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: '12px',
  },
  backBtn: {
    padding: '10px 18px',
    borderRadius: '8px',
    background: 'rgba(255,255,255,0.04)',
    border: '1px solid var(--color-border)',
    color: 'var(--color-text-muted)',
    fontSize: '13px',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
  },
  generateBtn: {
    padding: '14px 28px',
    borderRadius: '10px',
    background: 'linear-gradient(135deg, #2563eb, #7c3aed)',
    color: 'white',
    fontSize: '14px',
    fontWeight: '600',
    border: 'none',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    boxShadow: '0 4px 20px rgba(37,99,235,0.4)',
  },
  btnDisabled: {
    opacity: 0.5,
    cursor: 'not-allowed',
    boxShadow: 'none',
  },
  spinner: {
    width: '16px',
    height: '16px',
    border: '2px solid rgba(255,255,255,0.3)',
    borderTop: '2px solid white',
    borderRadius: '50%',
    animation: 'spin 0.8s linear infinite',
  },
};

