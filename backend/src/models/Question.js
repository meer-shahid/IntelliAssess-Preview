const mongoose = require('mongoose');

/**
 * Question – a generated question in draft state.
 * Questions remain as drafts until teacher approves them.
 * Provides a clean interface for Algorithm 3 (validation pipeline).
 */
const questionSchema = new mongoose.Schema(
  {
    genRequestId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'QuestionGenRequest',
      required: true,
      index: true,
    },
    syllabusId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Syllabus',
      required: true,
    },
    teacherId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    /** Sequential question ID within the request (e.g., MCQ_1, SA_2) */
    questionRef: {
      type: String,
      required: true,
    },
    /** Core content */
    questionText: {
      type: String,
      required: [true, 'Question text is required'],
    },
    questionType: {
      type: String,
      enum: ['mcq', 'short_answer', 'long_answer'],
      required: true,
    },
    /** Curriculum metadata (denormalised) */
    class: { type: String, required: true },
    subject: { type: String, required: true },
    unitId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Unit',
      default: null,
    },
    unitName: { type: String, default: null },
    topicId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Topic',
      default: null,
    },
    topicName: { type: String, default: null },
    learningObjective: { type: String, default: null },
    difficulty: {
      type: String,
      enum: ['easy', 'medium', 'hard'],
      required: true,
    },
    marks: {
      type: Number,
      required: true,
      min: [0.5, 'Marks must be at least 0.5'],
    },
    /** MCQ options — only populated for mcq type */
    options: [
      {
        key: { type: String }, // 'A', 'B', 'C', 'D'
        text: { type: String },
        _id: false,
      },
    ],
    correctAnswer: {
      type: String,
      default: null,
    },
    answerGuidance: {
      type: String,
      default: null,
    },
    explanation: {
      type: String,
      default: null,
    },
    /** Source traceability */
    sourceDocument: { type: String, default: null },
    sourcePageNumber: { type: Number, default: null },
    sourceSegmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ContentSegment',
      default: null,
    },
    /** Lifecycle state */
    status: {
      type: String,
      enum: ['draft', 'approved', 'rejected'],
      default: 'draft',
      index: true,
    },
    /** Teacher edit history */
    editHistory: [
      {
        editedAt: { type: Date, default: Date.now },
        previousText: { type: String },
        previousAnswer: { type: String },
        _id: false,
      },
    ],
    /** INTERFACE for Algorithm 3 – semantic validation.
     *  Algorithm 3 will populate these fields. */
    validationResult: {
      isDuplicate: { type: Boolean, default: null },
      similarQuestionId: { type: mongoose.Schema.Types.ObjectId, default: null },
      similarityScore: { type: Number, default: null },
      validationNotes: { type: String, default: null },
      validatedAt: { type: Date, default: null },
    },
    /** Whether this question was AI-regenerated after initial generation */
    isRegenerated: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

questionSchema.index({ genRequestId: 1, questionType: 1 });
questionSchema.index({ syllabusId: 1, status: 1 });
questionSchema.index({ teacherId: 1, status: 1 });

module.exports = mongoose.model('Question', questionSchema);
