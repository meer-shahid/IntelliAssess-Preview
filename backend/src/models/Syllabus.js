const mongoose = require('mongoose');

/**
 * Syllabus – stores syllabus metadata for a class/subject.
 * Actual content is stored in ContentSegment and Unit/Topic collections.
 */
const syllabusSchema = new mongoose.Schema(
  {
    teacherId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: [true, 'Syllabus title is required'],
      trim: true,
      maxlength: [200, 'Title cannot exceed 200 characters'],
    },
    class: {
      type: String,
      required: [true, 'Class/Grade is required'],
      trim: true,
    },
    subject: {
      type: String,
      required: [true, 'Subject is required'],
      trim: true,
    },
    academicYear: {
      type: String,
      trim: true,
      default: null,
    },
    /** 'manual' — teacher defined units; 'upload' — extracted from document */
    mode: {
      type: String,
      enum: ['manual', 'upload'],
      required: true,
    },
    /** Processing status for upload mode */
    status: {
      type: String,
      enum: ['draft', 'processing', 'extraction_complete', 'verified', 'active'],
      default: 'draft',
    },
    /** Metadata of the uploaded file (no binary content stored here) */
    uploadedFile: {
      originalName: { type: String, default: null },
      mimeType: { type: String, default: null },
      sizeBytes: { type: Number, default: null },
      storedPath: { type: String, default: null }, // temp/cloud path, not the binary
    },
    /** Extraction job reference */
    extractionJobId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ExtractionJob',
      default: null,
    },
    /** Summary stats after extraction */
    extractionSummary: {
      totalPages: { type: Number, default: 0 },
      processedPages: { type: Number, default: 0 },
      failedPages: { type: Number, default: 0 },
      ocrUsed: { type: Boolean, default: false },
      segmentCount: { type: Number, default: 0 },
      confidence: { type: String, enum: ['high', 'medium', 'low', null], default: null },
      requiresReview: { type: Boolean, default: false },
    },
    /** Teacher-approved / manually entered description */
    description: {
      type: String,
      default: null,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
  }
);

syllabusSchema.index({ teacherId: 1, class: 1, subject: 1 });
syllabusSchema.index({ status: 1 });

module.exports = mongoose.model('Syllabus', syllabusSchema);
