const mongoose = require('mongoose');

/**
 * QuestionGenRequest – records a question generation configuration.
 * Links a syllabus to a set of generated questions.
 */
const sectionConfigSchema = new mongoose.Schema(
  {
    questionType: {
      type: String,
      enum: ['mcq', 'short_answer', 'long_answer'],
      required: true,
    },
    count: {
      type: Number,
      required: true,
      min: [1, 'Must request at least 1 question'],
    },
    marksPerQuestion: {
      type: Number,
      required: true,
      min: [0.5, 'Marks must be at least 0.5'],
    },
    totalMarks: {
      type: Number,
      required: true,
    },
  },
  { _id: false }
);

const questionGenRequestSchema = new mongoose.Schema(
  {
    teacherId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    syllabusId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Syllabus',
      required: true,
    },
    /** Denormalised academic info */
    class: { type: String, required: true },
    subject: { type: String, required: true },
    /** Selected unit IDs and their resolved names */
    selectedUnits: [
      {
        unitId: { type: mongoose.Schema.Types.ObjectId, ref: 'Unit' },
        unitName: { type: String },
        _id: false,
      },
    ],
    /** Selected topic IDs and their resolved names */
    selectedTopics: [
      {
        topicId: { type: mongoose.Schema.Types.ObjectId, ref: 'Topic' },
        topicName: { type: String },
        unitId: { type: mongoose.Schema.Types.ObjectId, ref: 'Unit' },
        _id: false,
      },
    ],
    difficulty: {
      type: String,
      enum: ['easy', 'medium', 'hard', 'mixed'],
      required: true,
    },
    /** Only relevant when difficulty === 'mixed' */
    difficultyDistribution: {
      easy: { type: Number, default: 0 },
      medium: { type: Number, default: 0 },
      hard: { type: Number, default: 0 },
    },
    sections: [sectionConfigSchema],
    totalMarks: {
      type: Number,
      required: true,
    },
    /** Generation status */
    generationStatus: {
      type: String,
      enum: ['pending', 'generating', 'completed', 'failed'],
      default: 'pending',
      index: true,
    },
    generationError: {
      type: String,
      default: null,
    },
    /** How many questions were actually generated */
    generatedCount: {
      type: Number,
      default: 0,
    },
    /** Assessment title / name — optional */
    assessmentTitle: {
      type: String,
      default: null,
    },
    /** INTERFACE for Algorithm 3 – validation pipeline.
     *  When Algorithm 3 is implemented, set this to 'pending_validation'.
     *  Algorithm 2 only sets 'awaiting_review' (draft). */
    validationStatus: {
      type: String,
      enum: ['not_started', 'awaiting_review'],
      default: 'not_started',
    },
  },
  {
    timestamps: true,
  }
);

questionGenRequestSchema.index({ teacherId: 1, createdAt: -1 });
questionGenRequestSchema.index({ syllabusId: 1 });

module.exports = mongoose.model('QuestionGenRequest', questionGenRequestSchema);
