const Syllabus = require('../models/Syllabus');
const Unit = require('../models/Unit');
const Topic = require('../models/Topic');
const ContentSegment = require('../models/ContentSegment');
const ExtractionJob = require('../models/ExtractionJob');
const { createError } = require('../middleware/errorHandler');
const axios = require('axios');
const env = require('../config/env');

/**
 * POST /api/syllabus
 * Create a new syllabus record (manual or upload mode).
 */
const createSyllabus = async (req, res, next) => {
  try {
    const { title, subject, academicYear, description } = req.body;
    const classGrade = req.body.class || req.body.className;
    const mode = req.body.mode || req.body.structureMode;

    if (!title || !classGrade || !subject || !mode) {
      return next(createError(400, 'title, class, subject, and mode are required.'));
    }
    if (!['manual', 'upload'].includes(mode)) {
      return next(createError(400, 'mode must be "manual" or "upload".'));
    }

    const syllabus = await Syllabus.create({
      teacherId: req.user._id,
      title,
      class: classGrade,
      subject,
      academicYear: academicYear || null,
      mode,
      description: description || null,
      status: 'draft',
    });

    res.status(201).json({
      success: true,
      message: 'Syllabus created successfully.',
      data: { syllabus },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/syllabus
 * List teacher's syllabi with unit/topic counts.
 */
const listSyllabi = async (req, res, next) => {
  try {
    const syllabi = await Syllabus.find({ teacherId: req.user._id, isActive: true })
      .sort({ createdAt: -1 })
      .lean();

    // Attach unit count for each syllabus
    const syllabusIds = syllabi.map(s => s._id);
    const unitCounts = await Unit.aggregate([
      { $match: { syllabusId: { $in: syllabusIds } } },
      { $group: { _id: '$syllabusId', count: { $sum: 1 } } },
    ]);
    const unitCountMap = {};
    unitCounts.forEach(u => { unitCountMap[u._id.toString()] = u.count; });

    const result = syllabi.map(s => ({
      ...s,
      unitCount: unitCountMap[s._id.toString()] || 0,
    }));

    res.json({ success: true, data: { syllabi: result } });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/syllabus/:id
 * Get a syllabus with its full unit/topic tree.
 */
const getSyllabus = async (req, res, next) => {
  try {
    const syllabus = await Syllabus.findOne({
      _id: req.params.id,
      teacherId: req.user._id,
    }).lean();

    if (!syllabus) return next(createError(404, 'Syllabus not found.'));

    const units = await Unit.find({ syllabusId: syllabus._id }).sort({ order: 1 }).lean();
    const topics = await Topic.find({ syllabusId: syllabus._id }).sort({ order: 1 }).lean();

    // Nest topics under their units
    const topicsByUnit = {};
    topics.forEach(t => {
      const key = t.unitId.toString();
      if (!topicsByUnit[key]) topicsByUnit[key] = [];
      topicsByUnit[key].push(t);
    });

    const unitsWithTopics = units.map(u => ({
      ...u,
      topics: topicsByUnit[u._id.toString()] || [],
    }));

    // Attach extraction job if present
    let extractionJob = null;
    if (syllabus.extractionJobId) {
      extractionJob = await ExtractionJob.findById(syllabus.extractionJobId).lean();
    }

    syllabus.units = unitsWithTopics;

    res.json({
      success: true,
      data: { syllabus, units: unitsWithTopics, extractionJob },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * PATCH /api/syllabus/:id
 * Update syllabus metadata / status.
 */
const updateSyllabus = async (req, res, next) => {
  try {
    const allowed = ['title', 'class', 'subject', 'academicYear', 'description', 'status'];
    const updates = {};
    allowed.forEach(f => {
      if (req.body[f] !== undefined) updates[f] = req.body[f];
    });

    const syllabus = await Syllabus.findOneAndUpdate(
      { _id: req.params.id, teacherId: req.user._id },
      updates,
      { new: true, runValidators: true }
    );
    if (!syllabus) return next(createError(404, 'Syllabus not found.'));

    res.json({ success: true, message: 'Syllabus updated.', data: { syllabus } });
  } catch (err) {
    next(err);
  }
};

/**
 * DELETE /api/syllabus/:id
 * Soft-delete a syllabus.
 */
const deleteSyllabus = async (req, res, next) => {
  try {
    const syllabus = await Syllabus.findOneAndUpdate(
      { _id: req.params.id, teacherId: req.user._id },
      { isActive: false },
      { new: true }
    );
    if (!syllabus) return next(createError(404, 'Syllabus not found.'));
    res.json({ success: true, message: 'Syllabus deleted.' });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/syllabus/:id/verify
 * Mark syllabus as verified after teacher reviews extraction results.
 */
const verifySyllabus = async (req, res, next) => {
  try {
    const syllabus = await Syllabus.findOneAndUpdate(
      { _id: req.params.id, teacherId: req.user._id },
      { status: 'verified' },
      { new: true }
    );
    if (!syllabus) return next(createError(404, 'Syllabus not found.'));
    res.json({ success: true, message: 'Syllabus verified.', data: { syllabus } });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/syllabus/:id/segments
 * Retrieve content segments for a syllabus (for AI service retrieval).
 */
const getContentSegments = async (req, res, next) => {
  try {
    const { unitId, topicId } = req.query;
    const filter = { syllabusId: req.params.id };
    if (unitId) filter.unitId = unitId;
    if (topicId) filter.topicId = topicId;

    const segments = await ContentSegment.find(filter)
      .sort({ chunkIndex: 1 })
      .select('text unitName topicName subtopicName learningObjective sourceDocument pageNumber chunkIndex')
      .lean();

    res.json({ success: true, data: { segments, count: segments.length } });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  createSyllabus,
  listSyllabi,
  getSyllabus,
  updateSyllabus,
  deleteSyllabus,
  verifySyllabus,
  getContentSegments,
};
