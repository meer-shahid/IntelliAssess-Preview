const mongoose = require('mongoose');

/**
 * ContentSegment – a normalised, tagged text chunk extracted from a syllabus document.
 * These segments are retrieved by the AI service to ground question generation.
 */
const contentSegmentSchema = new mongoose.Schema(
  {
    syllabusId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Syllabus',
      required: true,
    },
    unitId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Unit',
      default: null,
    },
    topicId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Topic',
      default: null,
    },
    teacherId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    /** Curriculum metadata (denormalised for fast retrieval) */
    class: { type: String, required: true },
    subject: { type: String, required: true },
    unitName: { type: String, default: null },
    topicName: { type: String, default: null },
    subtopicName: { type: String, default: null },
    learningObjective: { type: String, default: null },

    /** The actual text content of this segment */
    text: {
      type: String,
      required: true,
    },
    /** Word count of this segment */
    wordCount: {
      type: Number,
      default: 0,
    },

    /** Source tracking */
    sourceDocument: { type: String, default: null },
    pageNumber: { type: Number, default: null },
    pageEnd: { type: Number, default: null },
    chunkIndex: { type: Number, default: 0 },

    /** Was this segment extracted via OCR? */
    ocrExtracted: {
      type: Boolean,
      default: false,
    },
    /** Extraction confidence (0–1); null if not applicable */
    confidence: {
      type: Number,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

contentSegmentSchema.index({ syllabusId: 1, unitId: 1, topicId: 1 });
contentSegmentSchema.index({ syllabusId: 1, chunkIndex: 1 });

module.exports = mongoose.model('ContentSegment', contentSegmentSchema);
