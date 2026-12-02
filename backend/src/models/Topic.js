const mongoose = require('mongoose');

/**
 * Topic – a topic (and optional subtopic) within a Unit.
 */
const topicSchema = new mongoose.Schema(
  {
    syllabusId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Syllabus',
      required: true,
      index: true,
    },
    unitId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Unit',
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
      required: [true, 'Topic name is required'],
      trim: true,
      maxlength: [300, 'Topic name cannot exceed 300 characters'],
    },
    /** Optional parent topic — null if this is a top-level topic */
    parentTopicId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Topic',
      default: null,
    },
    order: {
      type: Number,
      default: 0,
    },
    learningObjectives: [{ type: String, trim: true }],
    description: {
      type: String,
      default: null,
    },
    isExtracted: {
      type: Boolean,
      default: false,
    },
    isVerified: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
  }
);

topicSchema.index({ unitId: 1, order: 1 });
topicSchema.index({ syllabusId: 1 });

module.exports = mongoose.model('Topic', topicSchema);
