const mongoose = require('mongoose');

/**
 * ExtractionJob – tracks the state of an async document extraction job.
 * Persisted in MongoDB so jobs are recoverable across AI service restarts.
 */
const extractionJobSchema = new mongoose.Schema(
  {
    syllabusId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Syllabus',
      required: true,
      index: true,
    },
    teacherId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    /** Job lifecycle: uploaded → processing → completed | failed */
    status: {
      type: String,
      enum: ['uploaded', 'processing', 'completed', 'failed'],
      default: 'uploaded',
      index: true,
    },
    /** File info for the AI service to locate the file */
    filePath: {
      type: String,
      required: true,
    },
    fileName: {
      type: String,
      required: true,
    },
    mimeType: {
      type: String,
      required: true,
    },
    fileSizeBytes: {
      type: Number,
      default: 0,
    },
    /** Progress tracking */
    progress: {
      totalPages: { type: Number, default: 0 },
      processedPages: { type: Number, default: 0 },
      segmentsCreated: { type: Number, default: 0 },
      currentStep: { type: String, default: 'queued' },
      percentComplete: { type: Number, default: 0 },
    },
    /** Quality report */
    qualityReport: {
      totalPages: { type: Number, default: 0 },
      processedPages: { type: Number, default: 0 },
      failedPages: { type: Number, default: 0 },
      ocrUsed: { type: Boolean, default: false },
      ocrPages: { type: Number, default: 0 },
      warnings: [{ type: String }],
      errors: [{ type: String }],
    },
    /** Error message if failed */
    errorMessage: {
      type: String,
      default: null,
    },
    /** Extracted structure summary (units/topics) */
    extractedStructure: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
  }
);

extractionJobSchema.index({ status: 1, createdAt: 1 });

module.exports = mongoose.model('ExtractionJob', extractionJobSchema);
