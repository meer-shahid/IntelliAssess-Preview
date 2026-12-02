const mongoose = require('mongoose');

/**
 * Unit – a curriculum unit belonging to a Syllabus.
 * Can be teacher-defined or AI-extracted.
 */
const unitSchema = new mongoose.Schema(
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
    name: {
      type: String,
      required: [true, 'Unit name is required'],
      trim: true,
      maxlength: [300, 'Unit name cannot exceed 300 characters'],
    },
    /** Order within the syllabus */
    order: {
      type: Number,
      default: 0,
    },
    /** Learning objectives for the entire unit */
    learningObjectives: [{ type: String, trim: true }],
    description: {
      type: String,
      default: null,
    },
    /** Whether this unit was AI-extracted (vs. manually entered) */
    isExtracted: {
      type: Boolean,
      default: false,
    },
    /** Teacher has verified/approved this unit */
    isVerified: {
      type: Boolean,
      default: false,
    },
    /** Uploaded learning material specific to this unit */
    materialFile: {
      originalName: { type: String, default: null },
      mimeType: { type: String, default: null },
      sizeBytes: { type: Number, default: null },
      storedPath: { type: String, default: null },
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
  }
);

unitSchema.index({ syllabusId: 1, order: 1 });

module.exports = mongoose.model('Unit', unitSchema);
