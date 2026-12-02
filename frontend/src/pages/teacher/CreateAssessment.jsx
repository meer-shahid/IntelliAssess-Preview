import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import StepIndicator from '../../components/assessment/StepIndicator';
import AcademicInfoStep from '../../components/assessment/AcademicInfoStep';
import SyllabusStep from '../../components/assessment/SyllabusStep';
import AssessmentConfigStep from '../../components/assessment/AssessmentConfigStep';
import assessmentService from '../../services/assessmentService';
import toast from 'react-hot-toast';

export default function CreateAssessment() {
  const navigate = useNavigate();
  const [currentStep, setCurrentStep] = useState(1);
  const [syllabusId, setSyllabusId] = useState(null);
  const [isGenerating, setIsGenerating] = useState(false);

  // Form State
  const [academicInfo, setAcademicInfo] = useState({
    className: 'Class 10',
    subject: 'Science',
    title: '',
    structureMode: 'upload',
  });

  const handleAcademicInfoNext = (data) => {
    setAcademicInfo(data);
    setCurrentStep(2);
  };

  const handleSyllabusCreated = (newSyllabusId) => {
    setSyllabusId(newSyllabusId);
  };

  const handleSyllabusNext = () => {
    setCurrentStep(3);
  };

  const handleGenerateQuestions = async (blueprintPayload) => {
    try {
      setIsGenerating(true);
      const res = await assessmentService.generateQuestions(blueprintPayload);
      if (res.success && res.data?.genRequestId) {
        toast.success(`Generated ${res.data.totalGenerated} candidate questions.`);
        navigate(`/teacher/assessments/${res.data.genRequestId}/preview`);
      } else {
        toast.error(res.message || 'Generation failed.');
      }
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Question generation failed.';
      toast.error(msg);
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div style={styles.container}>
      {/* Top Banner */}
      <div style={styles.topBanner}>
        <div style={styles.breadcrumb}>
          <span style={styles.breadItem}>Teacher Portal</span>
          <span style={styles.breadDivider}>/</span>
          <span style={styles.breadItem}>Assessments</span>
          <span style={styles.breadDivider}>/</span>
          <span style={styles.breadActive}>Create New Assessment</span>
        </div>
        <h1 style={styles.pageTitle}>Create New Assessment</h1>
        <p style={styles.pageSubtitle}>
          Pipeline combining Algorithm 1 (Syllabus & Material Ingestion) and Algorithm 2 (Curriculum-Aligned AI Question Generation)
        </p>
      </div>

      {/* Step Indicator */}
      <StepIndicator
        currentStep={currentStep}
        onStepClick={(step) => setCurrentStep(step)}
      />

      {/* Step Components */}
      {currentStep === 1 && (
        <AcademicInfoStep
          initialData={academicInfo}
          onNext={handleAcademicInfoNext}
        />
      )}

      {currentStep === 2 && (
        <SyllabusStep
          academicInfo={academicInfo}
          syllabusId={syllabusId}
          onSyllabusCreated={handleSyllabusCreated}
          onNext={handleSyllabusNext}
          onBack={() => setCurrentStep(1)}
        />
      )}

      {currentStep === 3 && (
        <AssessmentConfigStep
          syllabusId={syllabusId}
          academicInfo={academicInfo}
          onGenerate={handleGenerateQuestions}
          onBack={() => setCurrentStep(2)}
          isGenerating={isGenerating}
        />
      )}
    </div>
  );
}

const styles = {
  container: {
    maxWidth: '1100px',
    margin: '0 auto',
    padding: '24px 20px 60px',
  },
  topBanner: {
    marginBottom: '24px',
  },
  breadcrumb: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    fontSize: '12px',
    color: 'var(--color-text-faint)',
    marginBottom: '8px',
  },
  breadItem: {
    cursor: 'pointer',
  },
  breadDivider: {
    color: 'var(--color-text-faint)',
  },
  breadActive: {
    color: '#60a5fa',
    fontWeight: '600',
  },
  pageTitle: {
    fontSize: '28px',
    fontWeight: '800',
    color: 'var(--color-text)',
    letterSpacing: '-0.5px',
    marginBottom: '6px',
  },
  pageSubtitle: {
    fontSize: '14px',
    color: 'var(--color-text-muted)',
  },
};

