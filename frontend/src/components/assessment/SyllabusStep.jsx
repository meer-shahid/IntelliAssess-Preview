import React, { useState, useEffect, useRef } from 'react';
import FileUploadZone from './FileUploadZone';
import syllabusService from '../../services/syllabusService';
import toast from 'react-hot-toast';

export default function SyllabusStep({
  academicInfo,
  syllabusId,
  onSyllabusCreated,
  onNext,
  onBack,
}) {
  const [activeSyllabusId, setActiveSyllabusId] = useState(syllabusId || null);
  const [units, setUnits] = useState([]);
  const [isLoading, setIsLoading] = useState(false);

  // File upload & extraction state
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isProcessing, setIsProcessing] = useState(false);
  const [extractionStatus, setExtractionStatus] = useState(null);
  const [qualityReport, setQualityReport] = useState(null);
  const [errorMessage, setErrorMessage] = useState(null);

  // Manual mode state
  const [numUnits, setNumUnits] = useState(3);
  const [manualUnits, setManualUnits] = useState([
    { name: 'Unit 1: Fundamentals', topics: [{ name: 'Introduction', subtopics: [] }] },
    { name: 'Unit 2: Core Concepts', topics: [{ name: 'Key Mechanisms', subtopics: [] }] },
    { name: 'Unit 3: Applications', topics: [{ name: 'Real-world Analysis', subtopics: [] }] },
  ]);

  const pollIntervalRef = useRef(null);

  // Clean up polling interval on unmount
  useEffect(() => {
    return () => {
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
    };
  }, []);

  // Ensure syllabus document exists in database
  useEffect(() => {
    async function ensureSyllabus() {
      if (!activeSyllabusId) {
        try {
          setIsLoading(true);
          const res = await syllabusService.createSyllabus({
            title: academicInfo.title,
            class: academicInfo.className,
            subject: academicInfo.subject,
            structureMode: academicInfo.structureMode,
          });
          if (res.success && res.data?.syllabus) {
            setActiveSyllabusId(res.data.syllabus._id);
            onSyllabusCreated(res.data.syllabus._id);
          }
        } catch (err) {
          toast.error('Failed to initialize syllabus record: ' + (err.response?.data?.message || err.message));
        } finally {
          setIsLoading(false);
        }
      } else {
        // Load existing units
        fetchSyllabusDetails(activeSyllabusId);
      }
    }

    ensureSyllabus();
  }, [activeSyllabusId]);

  const fetchSyllabusDetails = async (id) => {
    try {
      const res = await syllabusService.getSyllabus(id);
      if (res.success && res.data?.syllabus) {
        setUnits(res.data.syllabus.units || []);
        if (res.data.syllabus.extractionSummary) {
          setQualityReport({
            totalPages: res.data.syllabus.extractionSummary.totalPages || 0,
            processedPages: res.data.syllabus.extractionSummary.processedPages || 0,
            failedPages: res.data.syllabus.extractionSummary.failedPages || 0,
            ocrUsed: res.data.syllabus.extractionSummary.ocrUsed || false,
            ocrPages: res.data.syllabus.extractionSummary.ocrPages || 0,
            confidence: res.data.syllabus.extractionSummary.confidence,
            requiresReview: res.data.syllabus.extractionSummary.requiresReview,
          });
        }
      }
    } catch (err) {
      console.warn('Could not fetch syllabus details:', err);
    }
  };

  // ── File Upload Handler ──────────────────────────────────────
  const handleFileSelect = async (file) => {
    if (!activeSyllabusId) {
      toast.error('Syllabus session not ready yet. Please try again.');
      return;
    }

    setIsUploading(true);
    setUploadProgress(0);
    setErrorMessage(null);
    setQualityReport(null);

    try {
      const res = await syllabusService.uploadSyllabusFile(
        activeSyllabusId,
        file,
        (percent) => setUploadProgress(percent)
      );

      setIsUploading(false);
      setIsProcessing(true);
      const jobId = res.data?.jobId;
      if (jobId) {
        startPollingJob(jobId);
      }
    } catch (err) {
      setIsUploading(false);
      const msg = err.response?.data?.message || err.message || 'File upload failed';
      setErrorMessage(msg);
      toast.error(msg);
    }
  };

  const startPollingJob = (jobId) => {
    if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);

    pollIntervalRef.current = setInterval(async () => {
      try {
        const res = await syllabusService.getExtractionStatus(jobId);
        const job = res.data?.job;
        if (!job) return;

        setExtractionStatus(job);

        if (job.status === 'completed') {
          clearInterval(pollIntervalRef.current);
          setIsProcessing(false);
          setQualityReport(job.qualityReport);
          toast.success('Syllabus extracted and mapped successfully!');
          fetchSyllabusDetails(activeSyllabusId);
        } else if (job.status === 'failed') {
          clearInterval(pollIntervalRef.current);
          setIsProcessing(false);
          setErrorMessage(job.errorMessage || 'Extraction failed. Please check the document.');
          toast.error(job.errorMessage || 'Extraction failed.');
        }
      } catch (err) {
        console.warn('Poll error:', err);
      }
    }, 1800);
  };

  // ── Manual Structure Handlers ────────────────────────────────
  const handleNumUnitsChange = (newCount) => {
    const count = Math.max(1, Math.min(20, parseInt(newCount) || 1));
    setNumUnits(count);
    const updated = [...manualUnits];
    while (updated.length < count) {
      const idx = updated.length + 1;
      updated.push({
        name: `Unit ${idx}`,
        topics: [{ name: `Topic ${idx}.1`, subtopics: [] }],
      });
    }
    if (updated.length > count) {
      updated.splice(count);
    }
    setManualUnits(updated);
  };

  const updateUnitName = (uIdx, name) => {
    const updated = [...manualUnits];
    updated[uIdx].name = name;
    setManualUnits(updated);
  };

  const addTopicToUnit = (uIdx) => {
    const updated = [...manualUnits];
    updated[uIdx].topics.push({
      name: `Topic ${uIdx + 1}.${updated[uIdx].topics.length + 1}`,
      subtopics: [],
    });
    setManualUnits(updated);
  };

  const updateTopicName = (uIdx, tIdx, name) => {
    const updated = [...manualUnits];
    updated[uIdx].topics[tIdx].name = name;
    setManualUnits(updated);
  };

  const removeTopic = (uIdx, tIdx) => {
    const updated = [...manualUnits];
    updated[uIdx].topics.splice(tIdx, 1);
    setManualUnits(updated);
  };

  const handleSaveManualAndProceed = async () => {
    if (!activeSyllabusId) return;

    // Validate manual units
    for (const u of manualUnits) {
      if (!u.name.trim()) {
        toast.error('All units must have a name.');
        return;
      }
      if (u.topics.length === 0) {
        toast.error(`Unit "${u.name}" has no topics.`);
        return;
      }
      for (const t of u.topics) {
        if (!t.name.trim()) {
          toast.error('All topics must have a name.');
          return;
        }
      }
    }

    try {
      setIsLoading(true);
      // Persist manual units and topics to DB
      for (let i = 0; i < manualUnits.length; i++) {
        const u = manualUnits[i];
        const unitRes = await syllabusService.createUnit(activeSyllabusId, {
          name: u.name,
          order: i + 1,
        });
        const unitId = unitRes.data?.unit?._id;
        if (unitId) {
          for (let j = 0; j < u.topics.length; j++) {
            await syllabusService.createTopic(activeSyllabusId, unitId, {
              name: u.topics[j].name,
              order: j + 1,
            });
          }
        }
      }

      toast.success('Curriculum units and topics created successfully.');
      onNext();
    } catch (err) {
      toast.error('Failed to save manual units: ' + (err.response?.data?.message || err.message));
    } finally {
      setIsLoading(false);
    }
  };

  const handleProceedUpload = () => {
    if (!units || units.length === 0) {
      toast.error('Please upload and extract a syllabus document before proceeding.');
      return;
    }
    onNext();
  };

  return (
    <div style={styles.card} className="glass">
      <div style={styles.header}>
        <div style={styles.contextBadge}>
          {academicInfo.className} • {academicInfo.subject}
        </div>
        <h2 style={styles.title}>
          {academicInfo.structureMode === 'upload'
            ? 'Syllabus Extraction & Topic Mapping'
            : 'Manual Curriculum Unit Definition'}
        </h2>
        <p style={styles.subtitle}>
          {academicInfo.structureMode === 'upload'
            ? 'Algorithm 1: Ingests documents, extracts text segments, and maps curriculum units and topics.'
            : 'Specify units, topics, and subtopics manually for precise assessment blueprinting.'}
        </p>
      </div>

      {academicInfo.structureMode === 'upload' ? (
        /* Upload Mode View */
        <div style={styles.uploadSection}>
          <FileUploadZone
            onFileSelect={handleFileSelect}
            uploadProgress={uploadProgress}
            isUploading={isUploading}
            isProcessing={isProcessing}
            extractionStatus={extractionStatus}
            qualityReport={qualityReport}
            errorMessage={errorMessage}
          />

          {/* Extracted Units & Topics Display */}
          {units.length > 0 && (
            <div style={styles.extractedSection}>
              <div style={styles.extractedHeader}>
                <div style={styles.extractedTitleGroup}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#60a5fa" strokeWidth="2">
                    <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/>
                    <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>
                  </svg>
                  <span style={styles.extractedTitle}>
                    Extracted Curriculum Structure ({units.length} Units)
                  </span>
                </div>
                {qualityReport?.requiresReview || qualityReport?.confidence === 'low' ? (
                  <span style={styles.reviewWarningTag}>Review Required</span>
                ) : (
                  <span style={styles.verifiedTag}>
                    {qualityReport?.confidence === 'high' ? 'High Confidence Extraction' : 'Structure Extracted'}
                  </span>
                )}
              </div>

              {(qualityReport?.requiresReview || qualityReport?.confidence === 'low') && (
                <div style={styles.reviewAlertBanner}>
                  <span style={{ fontSize: '18px', marginRight: '8px' }}>⚠️</span>
                  <div>
                    <strong>Curriculum structure requires teacher verification:</strong>
                    <div style={{ fontSize: '12px', marginTop: '2px', opacity: 0.9 }}>
                      Confidence is low or some headings could not be verified automatically. Please inspect the units below before configuring assessment questions.
                    </div>
                  </div>
                </div>
              )}

              <div style={styles.unitList}>
                {units.map((u, idx) => (
                  <div key={u._id || idx} style={styles.unitCard}>
                    <div style={styles.unitHeader}>
                      <span style={styles.unitIndex}>Unit {idx + 1}</span>
                      <span style={styles.unitName}>{u.name}</span>
                    </div>

                    {u.topics && u.topics.length > 0 ? (
                      <div style={styles.topicPills}>
                        {u.topics.map((t, tIdx) => (
                          <span key={t._id || tIdx} style={styles.topicPill}>
                            {t.name}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <div style={styles.noTopics}>No subtopics mapped</div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Manual Mode View */
        <div style={styles.manualSection}>
          <div style={styles.numUnitsControl}>
            <label style={styles.controlLabel}>Number of Units:</label>
            <div style={styles.stepperWrap}>
              <button
                type="button"
                style={styles.stepBtn}
                onClick={() => handleNumUnitsChange(numUnits - 1)}
                disabled={numUnits <= 1}
              >
                -
              </button>
              <input
                type="number"
                min="1"
                max="20"
                value={numUnits}
                onChange={(e) => handleNumUnitsChange(e.target.value)}
                style={styles.stepperInput}
              />
              <button
                type="button"
                style={styles.stepBtn}
                onClick={() => handleNumUnitsChange(numUnits + 1)}
                disabled={numUnits >= 20}
              >
                +
              </button>
            </div>
          </div>

          <div style={styles.manualUnitList}>
            {manualUnits.map((u, uIdx) => (
              <div key={uIdx} style={styles.manualUnitCard}>
                <div style={styles.unitRow}>
                  <span style={styles.unitBadge}>Unit {uIdx + 1}</span>
                  <input
                    type="text"
                    value={u.name}
                    placeholder={`Unit ${uIdx + 1} Title`}
                    onChange={(e) => updateUnitName(uIdx, e.target.value)}
                    style={styles.unitInput}
                  />
                  <button
                    type="button"
                    onClick={() => addTopicToUnit(uIdx)}
                    style={styles.addTopicBtn}
                  >
                    + Add Topic
                  </button>
                </div>

                <div style={styles.topicsContainer}>
                  {u.topics.map((t, tIdx) => (
                    <div key={tIdx} style={styles.topicRow}>
                      <span style={styles.topicBullet}>•</span>
                      <input
                        type="text"
                        value={t.name}
                        placeholder={`Topic name`}
                        onChange={(e) => updateTopicName(uIdx, tIdx, e.target.value)}
                        style={styles.topicInput}
                      />
                      {u.topics.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeTopic(uIdx, tIdx)}
                          style={styles.removeTopicBtn}
                          title="Remove topic"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Navigation Actions */}
      <div style={styles.footerActions}>
        <button type="button" onClick={onBack} style={styles.backBtn}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <line x1="19" y1="12" x2="5" y2="12"/>
            <polyline points="12 19 5 12 12 5"/>
          </svg>
          Back
        </button>

        {academicInfo.structureMode === 'upload' ? (
          <button
            type="button"
            onClick={handleProceedUpload}
            disabled={units.length === 0 || isProcessing || isUploading}
            style={{
              ...styles.primaryBtn,
              ...(units.length === 0 || isProcessing || isUploading ? styles.btnDisabled : {}),
            }}
          >
            Configure Assessment Blueprint
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="5" y1="12" x2="19" y2="12"/>
              <polyline points="12 5 19 12 12 19"/>
            </svg>
          </button>
        ) : (
          <button
            type="button"
            onClick={handleSaveManualAndProceed}
            disabled={isLoading}
            style={{
              ...styles.primaryBtn,
              ...(isLoading ? styles.btnDisabled : {}),
            }}
          >
            Save Units & Configure Blueprint
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="5" y1="12" x2="19" y2="12"/>
              <polyline points="12 5 19 12 12 19"/>
            </svg>
          </button>
        )}
      </div>
    </div>
  );
}

const styles = {
  card: {
    padding: '32px',
    borderRadius: '16px',
    border: '1px solid var(--color-border)',
    maxWidth: '900px',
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
  uploadSection: {
    display: 'flex',
    flexDirection: 'column',
    gap: '24px',
  },
  extractedSection: {
    padding: '20px',
    borderRadius: '14px',
    background: 'rgba(255,255,255,0.02)',
    border: '1px solid var(--color-border)',
  },
  extractedHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: '16px',
  },
  extractedTitleGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
  },
  extractedTitle: {
    fontSize: '16px',
    fontWeight: '600',
    color: 'var(--color-text)',
  },
  verifiedTag: {
    fontSize: '11px',
    fontWeight: '600',
    color: '#10b981',
    background: 'rgba(16,185,129,0.12)',
    padding: '3px 8px',
    borderRadius: '6px',
  },
  reviewWarningTag: {
    fontSize: '11px',
    fontWeight: '600',
    color: '#f59e0b',
    background: 'rgba(245,158,11,0.15)',
    padding: '3px 8px',
    borderRadius: '6px',
    border: '1px solid rgba(245,158,11,0.3)',
  },
  reviewAlertBanner: {
    display: 'flex',
    alignItems: 'flex-start',
    padding: '12px 14px',
    borderRadius: '8px',
    background: 'rgba(245,158,11,0.1)',
    border: '1px solid rgba(245,158,11,0.3)',
    color: '#fbbf24',
    marginBottom: '16px',
    fontSize: '13px',
    lineHeight: '1.4',
  },
  unitList: {
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
  },
  unitCard: {
    padding: '14px',
    borderRadius: '10px',
    background: 'rgba(255,255,255,0.02)',
    border: '1px solid var(--color-border)',
  },
  unitHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    marginBottom: '8px',
  },
  unitIndex: {
    fontSize: '11px',
    fontWeight: '700',
    color: 'var(--color-text-faint)',
    textTransform: 'uppercase',
  },
  unitName: {
    fontSize: '14px',
    fontWeight: '600',
    color: 'var(--color-text)',
  },
  topicPills: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '6px',
  },
  topicPill: {
    fontSize: '12px',
    padding: '3px 10px',
    borderRadius: '6px',
    background: 'rgba(59,130,246,0.08)',
    border: '1px solid rgba(59,130,246,0.2)',
    color: 'var(--color-text-muted)',
  },
  noTopics: {
    fontSize: '12px',
    color: 'var(--color-text-faint)',
  },
  manualSection: {
    display: 'flex',
    flexDirection: 'column',
    gap: '20px',
  },
  numUnitsControl: {
    display: 'flex',
    alignItems: 'center',
    gap: '14px',
    padding: '12px 16px',
    borderRadius: '10px',
    background: 'rgba(255,255,255,0.02)',
    border: '1px solid var(--color-border)',
    width: 'fit-content',
  },
  controlLabel: {
    fontSize: '13px',
    fontWeight: '600',
    color: 'var(--color-text)',
  },
  stepperWrap: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
  },
  stepBtn: {
    width: '28px',
    height: '28px',
    borderRadius: '6px',
    background: 'rgba(255,255,255,0.08)',
    border: '1px solid var(--color-border)',
    color: 'var(--color-text)',
    cursor: 'pointer',
    fontSize: '15px',
    fontWeight: '700',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperInput: {
    width: '44px',
    height: '28px',
    textAlign: 'center',
    background: 'transparent',
    border: '1px solid var(--color-border)',
    borderRadius: '6px',
    color: 'var(--color-text)',
    fontSize: '13px',
    fontWeight: '600',
  },
  manualUnitList: {
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
  },
  manualUnitCard: {
    padding: '16px',
    borderRadius: '12px',
    background: 'rgba(255,255,255,0.02)',
    border: '1px solid var(--color-border)',
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
  },
  unitRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
  },
  unitBadge: {
    fontSize: '12px',
    fontWeight: '700',
    color: '#60a5fa',
    background: 'rgba(59,130,246,0.12)',
    padding: '6px 10px',
    borderRadius: '6px',
    whiteSpace: 'nowrap',
  },
  unitInput: {
    flex: 1,
    height: '38px',
    background: 'rgba(255,255,255,0.04)',
    border: '1px solid var(--color-border)',
    borderRadius: '8px',
    color: 'var(--color-text)',
    fontSize: '14px',
    fontWeight: '600',
    padding: '0 12px',
    outline: 'none',
  },
  addTopicBtn: {
    padding: '6px 12px',
    borderRadius: '6px',
    background: 'rgba(255,255,255,0.06)',
    border: '1px solid var(--color-border)',
    color: 'var(--color-text-muted)',
    fontSize: '12px',
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  },
  topicsContainer: {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    paddingLeft: '32px',
  },
  topicRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
  },
  topicBullet: {
    color: 'var(--color-text-faint)',
    fontSize: '16px',
  },
  topicInput: {
    flex: 1,
    height: '32px',
    background: 'rgba(255,255,255,0.02)',
    border: '1px solid var(--color-border)',
    borderRadius: '6px',
    color: 'var(--color-text)',
    fontSize: '13px',
    padding: '0 10px',
    outline: 'none',
  },
  removeTopicBtn: {
    background: 'none',
    border: 'none',
    color: 'var(--color-text-faint)',
    cursor: 'pointer',
    fontSize: '14px',
    padding: '4px',
  },
  footerActions: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: '28px',
    paddingTop: '20px',
    borderTop: '1px solid var(--color-border)',
  },
  backBtn: {
    padding: '10px 18px',
    borderRadius: '8px',
    background: 'rgba(255,255,255,0.04)',
    border: '1px solid var(--color-border)',
    color: 'var(--color-text-muted)',
    fontSize: '13px',
    fontWeight: '500',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
  },
  primaryBtn: {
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
  btnDisabled: {
    opacity: 0.5,
    cursor: 'not-allowed',
    boxShadow: 'none',
  },
};

