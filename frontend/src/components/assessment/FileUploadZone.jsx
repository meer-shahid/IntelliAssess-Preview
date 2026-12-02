import React, { useState, useRef } from 'react';

const ALLOWED_EXTS = ['.pdf', '.docx', '.doc', '.pptx', '.ppt', '.txt'];
const MAX_MB = 100;

export default function FileUploadZone({
  onFileSelect,
  uploadProgress,
  isUploading,
  isProcessing,
  extractionStatus,
  qualityReport,
  errorMessage,
}) {
  const [isDragOver, setIsDragOver] = useState(false);
  const [selectedFile, setSelectedFile] = useState(null);
  const fileInputRef = useRef(null);

  const handleDragOver = (e) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = () => {
    setIsDragOver(false);
  };

  const validateAndSelect = (file) => {
    if (!file) return;
    const ext = '.' + file.name.split('.').pop().toLowerCase();
    if (!ALLOWED_EXTS.includes(ext)) {
      alert(`Invalid file type. Supported types: PDF, DOCX, PPTX, TXT`);
      return;
    }
    if (file.size > MAX_MB * 1024 * 1024) {
      alert(`File size exceeds the ${MAX_MB} MB limit.`);
      return;
    }
    setSelectedFile(file);
    onFileSelect(file);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      validateAndSelect(e.dataTransfer.files[0]);
    }
  };

  const handleFileInputChange = (e) => {
    if (e.target.files && e.target.files.length > 0) {
      validateAndSelect(e.target.files[0]);
    }
  };

  // Step label generator
  const getStepLabel = (step) => {
    switch (step) {
      case 'extracting_text':
        return 'Extracting text and page boundaries (PyMuPDF / OCR)...';
      case 'chunking':
        return 'Normalizing whitespace and building topic-related segments...';
      case 'mapping_topics':
        return 'Running AI Curriculum Topic Mapping on extracted content...';
      case 'annotating_chunks':
        return 'Associating segments with curriculum units and learning objectives...';
      case 'saving_segments':
        return 'Persisting normalized content segments to database...';
      case 'completed':
        return 'Extraction and topic mapping completed successfully!';
      case 'failed':
      case 'failed_restart':
        return 'Extraction encountered an error.';
      default:
        return 'Processing syllabus in background...';
    }
  };

  return (
    <div style={styles.container}>
      {/* Drop Zone */}
      <div
        style={{
          ...styles.dropZone,
          ...(isDragOver ? styles.dropZoneActive : {}),
          ...(selectedFile ? styles.dropZoneHasFile : {}),
        }}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={() => !isUploading && !isProcessing && fileInputRef.current?.click()}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.docx,.doc,.pptx,.ppt,.txt"
          style={{ display: 'none' }}
          onChange={handleFileInputChange}
          disabled={isUploading || isProcessing}
        />

        <div style={styles.uploadIcon}>
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
            <polyline points="17 8 12 3 7 8"/>
            <line x1="12" y1="3" x2="12" y2="15"/>
          </svg>
        </div>

        {selectedFile ? (
          <div style={styles.fileInfo}>
            <div style={styles.fileName}>{selectedFile.name}</div>
            <div style={styles.fileSize}>
              {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB • Ready for processing
            </div>
          </div>
        ) : (
          <div>
            <div style={styles.dropTitle}>Drag and drop syllabus document here</div>
            <div style={styles.dropSub}>or click to browse your local computer</div>
          </div>
        )}

        <div style={styles.badges}>
          <span style={styles.badge}>PDF</span>
          <span style={styles.badge}>DOCX</span>
          <span style={styles.badge}>PPTX</span>
          <span style={styles.badge}>TXT</span>
          <span style={styles.badgeLimit}>Max {MAX_MB} MB</span>
        </div>
      </div>

      {/* Upload Progress Bar */}
      {isUploading && (
        <div style={styles.progressContainer}>
          <div style={styles.progressHeader}>
            <span style={styles.progressText}>Streaming upload to server...</span>
            <span style={styles.progressPercent}>{uploadProgress}%</span>
          </div>
          <div style={styles.progressBarBg}>
            <div style={{ ...styles.progressBarFill, width: `${uploadProgress}%` }} />
          </div>
        </div>
      )}

      {/* Processing Status Banner */}
      {isProcessing && (
        <div style={styles.processingCard} className="glass">
          <div style={styles.processingHeader}>
            <div style={styles.spinner} />
            <div style={styles.processingTextGroup}>
              <div style={styles.processingStepTitle}>
                {getStepLabel(extractionStatus?.progress?.currentStep)}
              </div>
              <div style={styles.processingMeta}>
                {extractionStatus?.progress?.totalPages > 0 && (
                  <span>Pages: {extractionStatus?.progress?.processedPages || 0} / {extractionStatus?.progress?.totalPages} • </span>
                )}
                <span>Overall: {extractionStatus?.progress?.percentComplete || 10}% complete</span>
              </div>
            </div>
          </div>

          <div style={styles.progressBarBg}>
            <div
              style={{
                ...styles.progressBarFill,
                background: 'linear-gradient(90deg, #3b82f6, #10b981)',
                width: `${extractionStatus?.progress?.percentComplete || 15}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Quality Report Notification */}
      {qualityReport && (
        <div style={styles.qualityCard}>
          <div style={styles.qualityHeader}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#10b981" strokeWidth="2">
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
              <polyline points="22 4 12 14.01 9 11.01"/>
            </svg>
            <span style={styles.qualityTitle}>Extraction Quality Report</span>
          </div>
          <div style={styles.qualityStats}>
            <div style={styles.statItem}>
              <span style={styles.statLabel}>Total Pages:</span>
              <span style={styles.statValue}>{qualityReport.totalPages}</span>
            </div>
            <div style={styles.statItem}>
              <span style={styles.statLabel}>Processed:</span>
              <span style={styles.statValue}>{qualityReport.processedPages}</span>
            </div>
            {qualityReport.failedPages > 0 && (
              <div style={styles.statItem}>
                <span style={styles.statLabel}>Failed Pages:</span>
                <span style={{ ...styles.statValue, color: '#ef4444' }}>{qualityReport.failedPages}</span>
              </div>
            )}
            <div style={styles.statItem}>
              <span style={styles.statLabel}>OCR Used:</span>
              <span style={styles.statValue}>{qualityReport.ocrUsed ? `Yes (${qualityReport.ocrPages} pages)` : 'No (direct text)'}</span>
            </div>
          </div>

          {qualityReport.warnings && qualityReport.warnings.length > 0 && (
            <div style={styles.warningList}>
              <div style={styles.warningTitle}>Extraction Warnings:</div>
              {qualityReport.warnings.slice(0, 3).map((w, idx) => (
                <div key={idx} style={styles.warningItem}>• {w}</div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Error Message */}
      {errorMessage && (
        <div style={styles.errorBanner}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="2">
            <circle cx="12" cy="12" r="10"/>
            <line x1="12" y1="8" x2="12" y2="12"/>
            <line x1="12" y1="16" x2="12.01" y2="16"/>
          </svg>
          <span>{errorMessage}</span>
        </div>
      )}
    </div>
  );
}

const styles = {
  container: {
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
  },
  dropZone: {
    border: '2px dashed var(--color-border)',
    borderRadius: '14px',
    padding: '36px 20px',
    textAlign: 'center',
    cursor: 'pointer',
    background: 'rgba(255,255,255,0.01)',
    transition: 'all 0.2s',
  },
  dropZoneActive: {
    borderColor: '#3b82f6',
    background: 'rgba(59,130,246,0.05)',
  },
  dropZoneHasFile: {
    borderColor: '#10b981',
    background: 'rgba(16,185,129,0.04)',
  },
  uploadIcon: {
    width: '54px',
    height: '54px',
    borderRadius: '14px',
    background: 'rgba(59,130,246,0.12)',
    color: '#60a5fa',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    margin: '0 auto 14px',
  },
  dropTitle: {
    fontSize: '15px',
    fontWeight: '600',
    color: 'var(--color-text)',
    marginBottom: '4px',
  },
  dropSub: {
    fontSize: '13px',
    color: 'var(--color-text-faint)',
    marginBottom: '16px',
  },
  fileInfo: {
    marginBottom: '16px',
  },
  fileName: {
    fontSize: '15px',
    fontWeight: '600',
    color: '#10b981',
  },
  fileSize: {
    fontSize: '12px',
    color: 'var(--color-text-muted)',
    marginTop: '2px',
  },
  badges: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '8px',
    flexWrap: 'wrap',
  },
  badge: {
    fontSize: '11px',
    fontWeight: '600',
    padding: '3px 8px',
    borderRadius: '6px',
    background: 'rgba(255,255,255,0.05)',
    border: '1px solid var(--color-border)',
    color: 'var(--color-text-muted)',
  },
  badgeLimit: {
    fontSize: '11px',
    padding: '3px 8px',
    borderRadius: '6px',
    background: 'rgba(59,130,246,0.1)',
    color: '#60a5fa',
    border: '1px solid rgba(59,130,246,0.2)',
  },
  progressContainer: {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
  },
  progressHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    fontSize: '12px',
    color: 'var(--color-text-muted)',
  },
  progressText: {},
  progressPercent: {
    fontWeight: '600',
    color: 'var(--color-primary-400)',
  },
  progressBarBg: {
    height: '6px',
    borderRadius: '3px',
    background: 'rgba(255,255,255,0.06)',
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    borderRadius: '3px',
    background: 'linear-gradient(90deg, #2563eb, #7c3aed)',
    transition: 'width 0.3s ease',
  },
  processingCard: {
    padding: '16px 20px',
    borderRadius: '12px',
    border: '1px solid var(--color-border)',
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
  },
  processingHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
  },
  spinner: {
    width: '20px',
    height: '20px',
    border: '2px solid rgba(59,130,246,0.3)',
    borderTop: '2px solid #3b82f6',
    borderRadius: '50%',
    animation: 'spin 0.8s linear infinite',
    flexShrink: 0,
  },
  processingTextGroup: {
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
  },
  processingStepTitle: {
    fontSize: '13px',
    fontWeight: '600',
    color: 'var(--color-text)',
  },
  processingMeta: {
    fontSize: '11px',
    color: 'var(--color-text-faint)',
  },
  qualityCard: {
    padding: '14px 18px',
    borderRadius: '10px',
    background: 'rgba(16,185,129,0.05)',
    border: '1px solid rgba(16,185,129,0.2)',
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
  },
  qualityHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
  },
  qualityTitle: {
    fontSize: '13px',
    fontWeight: '600',
    color: '#34d399',
  },
  qualityStats: {
    display: 'flex',
    gap: '18px',
    flexWrap: 'wrap',
  },
  statItem: {
    display: 'flex',
    gap: '6px',
    fontSize: '12px',
  },
  statLabel: {
    color: 'var(--color-text-faint)',
  },
  statValue: {
    color: 'var(--color-text)',
    fontWeight: '600',
  },
  warningList: {
    marginTop: '4px',
    fontSize: '11px',
    color: '#fbbf24',
  },
  warningTitle: {
    fontWeight: '600',
    marginBottom: '2px',
  },
  warningItem: {
    lineHeight: '1.4',
  },
  errorBanner: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    padding: '12px 16px',
    borderRadius: '8px',
    background: 'rgba(239,68,68,0.1)',
    border: '1px solid rgba(239,68,68,0.25)',
    color: '#f87171',
    fontSize: '13px',
  },
};

