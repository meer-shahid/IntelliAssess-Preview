const Unit = require('../models/Unit');
const Topic = require('../models/Topic');
const Syllabus = require('../models/Syllabus');
const { createError } = require('../middleware/errorHandler');

/* ── UNITS ──────────────────────────────────────────────── */

/**
 * POST /api/syllabus/:syllabusId/units
 */
const createUnit = async (req, res, next) => {
  try {
    const syllabus = await Syllabus.findOne({
      _id: req.params.syllabusId,
      teacherId: req.user._id,
    });
    if (!syllabus) return next(createError(404, 'Syllabus not found.'));

    const { name, description, learningObjectives, order } = req.body;
    if (!name) return next(createError(400, 'Unit name is required.'));

    // Auto-determine order if not provided
    const existingCount = await Unit.countDocuments({ syllabusId: syllabus._id });

    const unit = await Unit.create({
      syllabusId: syllabus._id,
      teacherId: req.user._id,
      name,
      description: description || null,
      learningObjectives: learningObjectives || [],
      order: order !== undefined ? order : existingCount,
      isVerified: true,
    });

    res.status(201).json({ success: true, message: 'Unit created.', data: { unit } });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/syllabus/:syllabusId/units
 */
const listUnits = async (req, res, next) => {
  try {
    const syllabus = await Syllabus.findOne({
      _id: req.params.syllabusId,
      teacherId: req.user._id,
    });
    if (!syllabus) return next(createError(404, 'Syllabus not found.'));

    const units = await Unit.find({ syllabusId: syllabus._id }).sort({ order: 1 }).lean();

    // Attach topic count
    const unitIds = units.map(u => u._id);
    const topicCounts = await Topic.aggregate([
      { $match: { unitId: { $in: unitIds } } },
      { $group: { _id: '$unitId', count: { $sum: 1 } } },
    ]);
    const topicCountMap = {};
    topicCounts.forEach(t => { topicCountMap[t._id.toString()] = t.count; });

    const result = units.map(u => ({
      ...u,
      topicCount: topicCountMap[u._id.toString()] || 0,
    }));

    res.json({ success: true, data: { units: result } });
  } catch (err) {
    next(err);
  }
};

/**
 * PUT /api/syllabus/:syllabusId/units/:unitId
 */
const updateUnit = async (req, res, next) => {
  try {
    const allowed = ['name', 'description', 'learningObjectives', 'order', 'isVerified'];
    const updates = {};
    allowed.forEach(f => { if (req.body[f] !== undefined) updates[f] = req.body[f]; });

    const unit = await Unit.findOneAndUpdate(
      { _id: req.params.unitId, syllabusId: req.params.syllabusId, teacherId: req.user._id },
      updates,
      { new: true, runValidators: true }
    );
    if (!unit) return next(createError(404, 'Unit not found.'));
    res.json({ success: true, message: 'Unit updated.', data: { unit } });
  } catch (err) {
    next(err);
  }
};

/**
 * DELETE /api/syllabus/:syllabusId/units/:unitId
 */
const deleteUnit = async (req, res, next) => {
  try {
    const unit = await Unit.findOneAndDelete({
      _id: req.params.unitId,
      syllabusId: req.params.syllabusId,
      teacherId: req.user._id,
    });
    if (!unit) return next(createError(404, 'Unit not found.'));

    // Cascade delete topics
    await Topic.deleteMany({ unitId: req.params.unitId });

    res.json({ success: true, message: 'Unit and its topics deleted.' });
  } catch (err) {
    next(err);
  }
};

/* ── TOPICS ─────────────────────────────────────────────── */

/**
 * POST /api/syllabus/:syllabusId/units/:unitId/topics
 */
const createTopic = async (req, res, next) => {
  try {
    const unit = await Unit.findOne({
      _id: req.params.unitId,
      syllabusId: req.params.syllabusId,
      teacherId: req.user._id,
    });
    if (!unit) return next(createError(404, 'Unit not found.'));

    const { name, description, learningObjectives, parentTopicId, order } = req.body;
    if (!name) return next(createError(400, 'Topic name is required.'));

    const existingCount = await Topic.countDocuments({ unitId: unit._id });

    const topic = await Topic.create({
      syllabusId: req.params.syllabusId,
      unitId: unit._id,
      teacherId: req.user._id,
      name,
      description: description || null,
      learningObjectives: learningObjectives || [],
      parentTopicId: parentTopicId || null,
      order: order !== undefined ? order : existingCount,
      isVerified: true,
    });

    res.status(201).json({ success: true, message: 'Topic created.', data: { topic } });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/syllabus/:syllabusId/units/:unitId/topics
 */
const listTopics = async (req, res, next) => {
  try {
    const topics = await Topic.find({
      unitId: req.params.unitId,
      syllabusId: req.params.syllabusId,
    }).sort({ order: 1 }).lean();
    res.json({ success: true, data: { topics } });
  } catch (err) {
    next(err);
  }
};

/**
 * PUT /api/syllabus/:syllabusId/units/:unitId/topics/:topicId
 */
const updateTopic = async (req, res, next) => {
  try {
    const allowed = ['name', 'description', 'learningObjectives', 'parentTopicId', 'order', 'isVerified'];
    const updates = {};
    allowed.forEach(f => { if (req.body[f] !== undefined) updates[f] = req.body[f]; });

    const topic = await Topic.findOneAndUpdate(
      {
        _id: req.params.topicId,
        unitId: req.params.unitId,
        syllabusId: req.params.syllabusId,
      },
      updates,
      { new: true, runValidators: true }
    );
    if (!topic) return next(createError(404, 'Topic not found.'));
    res.json({ success: true, message: 'Topic updated.', data: { topic } });
  } catch (err) {
    next(err);
  }
};

/**
 * DELETE /api/syllabus/:syllabusId/units/:unitId/topics/:topicId
 */
const deleteTopic = async (req, res, next) => {
  try {
    const topic = await Topic.findOneAndDelete({
      _id: req.params.topicId,
      unitId: req.params.unitId,
      syllabusId: req.params.syllabusId,
    });
    if (!topic) return next(createError(404, 'Topic not found.'));
    res.json({ success: true, message: 'Topic deleted.' });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/syllabus/:syllabusId/units/batch
 * Create multiple units + topics at once (used after extraction approval).
 */
const batchCreateUnitsTopics = async (req, res, next) => {
  try {
    const syllabus = await Syllabus.findOne({
      _id: req.params.syllabusId,
      teacherId: req.user._id,
    });
    if (!syllabus) return next(createError(404, 'Syllabus not found.'));

    const { units } = req.body; // [{ name, learningObjectives, topics: [{ name, learningObjectives }] }]
    if (!Array.isArray(units) || units.length === 0) {
      return next(createError(400, 'units array is required.'));
    }

    // Clear existing extracted units/topics first
    const existingUnits = await Unit.find({ syllabusId: syllabus._id, isExtracted: true });
    const existingUnitIds = existingUnits.map(u => u._id);
    await Topic.deleteMany({ unitId: { $in: existingUnitIds }, syllabusId: syllabus._id });
    await Unit.deleteMany({ syllabusId: syllabus._id, isExtracted: true });

    const createdUnits = [];
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      const unit = await Unit.create({
        syllabusId: syllabus._id,
        teacherId: req.user._id,
        name: u.name,
        learningObjectives: u.learningObjectives || [],
        description: u.description || null,
        order: i,
        isExtracted: true,
        isVerified: true,
      });

      const createdTopics = [];
      if (Array.isArray(u.topics)) {
        for (let j = 0; j < u.topics.length; j++) {
          const t = u.topics[j];
          const topic = await Topic.create({
            syllabusId: syllabus._id,
            unitId: unit._id,
            teacherId: req.user._id,
            name: t.name,
            learningObjectives: t.learningObjectives || [],
            description: t.description || null,
            order: j,
            isExtracted: true,
            isVerified: true,
          });
          createdTopics.push(topic);
        }
      }
      createdUnits.push({ ...unit.toObject(), topics: createdTopics });
    }

    // Mark syllabus as verified
    await Syllabus.findByIdAndUpdate(syllabus._id, { status: 'verified' });

    res.status(201).json({
      success: true,
      message: `Created ${createdUnits.length} units with topics.`,
      data: { units: createdUnits },
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  createUnit,
  listUnits,
  updateUnit,
  deleteUnit,
  createTopic,
  listTopics,
  updateTopic,
  deleteTopic,
  batchCreateUnitsTopics,
};
