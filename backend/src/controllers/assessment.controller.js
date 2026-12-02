const QuestionGenRequest = require('../models/QuestionGenRequest');
const Question = require('../models/Question');
const Syllabus = require('../models/Syllabus');
const Unit = require('../models/Unit');
const Topic = require('../models/Topic');
const ContentSegment = require('../models/ContentSegment');
const { createError } = require('../middleware/errorHandler');
const axios = require('axios');
const env = require('../config/env');

/**
 * POST /api/assessments/generate
 * Submit question generation config → proxy to AI service → save questions as draft.
 */
const generateQuestions = async (req, res, next) => {
  try {
    const {
      syllabusId,
      assessmentTitle,
      selectedUnitIds,
      selectedTopicIds,
      difficulty,
      difficultyDistribution,
      sections, // [{ questionType, count, marksPerQuestion }]
    } = req.body;

    // ── Validate input ───────────────────────────────────────
    if (!syllabusId) return next(createError(400, 'syllabusId is required.'));
    if (!difficulty) return next(createError(400, 'difficulty is required.'));
    if (!sections || !Array.isArray(sections) || sections.length === 0) {
      return next(createError(400, 'At least one section configuration is required.'));
    }

    const validTypes = ['mcq', 'short_answer', 'long_answer'];
    for (const sec of sections) {
      if (!validTypes.includes(sec.questionType)) {
        return next(createError(400, `Invalid questionType: ${sec.questionType}`));
      }
      if (!sec.count || sec.count < 1) {
        return next(createError(400, `Section count must be at least 1.`));
      }
      if (!sec.marksPerQuestion || sec.marksPerQuestion < 0.5) {
        return next(createError(400, `marksPerQuestion must be at least 0.5.`));
      }
      sec.totalMarks = sec.count * sec.marksPerQuestion;
    }

    const totalMarks = sections.reduce((sum, s) => sum + s.totalMarks, 0);

    if (difficulty === 'mixed') {
      const dist = difficultyDistribution || {};
      const total = (dist.easy || 0) + (dist.medium || 0) + (dist.hard || 0);
      if (Math.abs(total - 100) > 0.1) {
        return next(createError(400, 'Mixed difficulty percentages must sum to 100.'));
      }
    }

    // ── Verify syllabus ownership ────────────────────────────
    const syllabus = await Syllabus.findOne({
      _id: syllabusId,
      teacherId: req.user._id,
      isActive: true,
    });
    if (!syllabus) return next(createError(404, 'Syllabus not found.'));

    // ── Resolve selected units/topics ────────────────────────
    const unitFilter = { syllabusId: syllabus._id };
    if (selectedUnitIds && selectedUnitIds.length > 0) {
      unitFilter._id = { $in: selectedUnitIds };
    }
    const units = await Unit.find(unitFilter).lean();
    if (units.length === 0) return next(createError(400, 'No units found for the selection.'));

    const unitIds = units.map(u => u._id);
    const topicFilter = { syllabusId: syllabus._id, unitId: { $in: unitIds } };
    if (selectedTopicIds && selectedTopicIds.length > 0) {
      topicFilter._id = { $in: selectedTopicIds };
    }
    const topics = await Topic.find(topicFilter).lean();

    // ── Retrieve content segments ────────────────────────────
    const segmentFilter = { syllabusId: syllabus._id, unitId: { $in: unitIds } };
    if (selectedTopicIds && selectedTopicIds.length > 0) {
      segmentFilter.topicId = { $in: selectedTopicIds };
    }
    let segments = await ContentSegment.find(segmentFilter)
      .sort({ chunkIndex: 1 })
      .select('text unitName topicName subtopicName learningObjective sourceDocument pageNumber')
      .lean();

    // Fallback to unit-level segments if topic filter matched 0 chunks
    if (segments.length === 0 && selectedTopicIds && selectedTopicIds.length > 0) {
      segments = await ContentSegment.find({ syllabusId: syllabus._id, unitId: { $in: unitIds } })
        .sort({ chunkIndex: 1 })
        .select('text unitName topicName subtopicName learningObjective sourceDocument pageNumber')
        .lean();
    }

    // ── Create generation request record ─────────────────────
    const genRequest = await QuestionGenRequest.create({
      teacherId: req.user._id,
      syllabusId: syllabus._id,
      class: syllabus.class,
      subject: syllabus.subject,
      assessmentTitle: assessmentTitle || null,
      selectedUnits: units.map(u => ({ unitId: u._id, unitName: u.name })),
      selectedTopics: topics.map(t => ({ topicId: t._id, topicName: t.name, unitId: t.unitId })),
      difficulty,
      difficultyDistribution: difficulty === 'mixed' ? difficultyDistribution : {},
      sections: sections.map(s => ({
        questionType: s.questionType,
        count: s.count,
        marksPerQuestion: s.marksPerQuestion,
        totalMarks: s.totalMarks,
      })),
      totalMarks,
      generationStatus: 'generating',
    });

    // ── Build payload for AI service ─────────────────────────
    const aiPayload = {
      gen_request_id: genRequest._id.toString(),
      class: syllabus.class,
      subject: syllabus.subject,
      difficulty,
      difficulty_distribution: difficulty === 'mixed' ? difficultyDistribution : null,
      sections: sections.map(s => ({
        question_type: s.questionType,
        count: s.count,
        marks_per_question: s.marksPerQuestion,
      })),
      units: units.map(u => ({
        unit_id: u._id.toString(),
        unit_name: u.name,
        learning_objectives: u.learningObjectives || [],
      })),
      topics: topics.map(t => ({
        topic_id: t._id.toString(),
        topic_name: t.name,
        unit_id: t.unitId.toString(),
        learning_objectives: t.learningObjectives || [],
      })),
      content_segments: segments.map(s => ({
        text: s.text,
        unit_name: s.unitName,
        topic_name: s.topicName,
        subtopic_name: s.subtopicName,
        learning_objective: s.learningObjective,
        source_document: s.sourceDocument,
        page_number: s.pageNumber,
      })),
    };

    // ── Call AI service ──────────────────────────────────────
    let aiResponse;
    try {
      const response = await axios.post(
        `${env.AI_SERVICE_URL}/generate/questions`,
        aiPayload,
        {
          timeout: 120000, // 2 minutes for generation
          headers: { 'Content-Type': 'application/json' },
        }
      );
      aiResponse = response.data;
    } catch (aiErr) {
      await QuestionGenRequest.findByIdAndUpdate(genRequest._id, {
        generationStatus: 'failed',
        generationError: aiErr.response?.data?.detail || aiErr.message,
      });
      return next(createError(502, `AI service error: ${aiErr.response?.data?.detail || aiErr.message}`));
    }

    // ── Save generated questions ─────────────────────────────
    const { questions } = aiResponse;
    if (!Array.isArray(questions) || questions.length === 0) {
      await QuestionGenRequest.findByIdAndUpdate(genRequest._id, {
        generationStatus: 'failed',
        generationError: 'AI service returned no questions.',
      });
      return next(createError(502, 'AI service returned no questions.'));
    }

    // Map unit/topic names to IDs
    const unitNameToId = {};
    units.forEach(u => { unitNameToId[u.name.toLowerCase()] = u._id; });
    const topicNameToId = {};
    topics.forEach(t => { topicNameToId[t.name.toLowerCase()] = { id: t._id, unitId: t.unitId }; });

    // Enforce exact requested section counts (prevent silent extra questions)
    const sectionLimits = {};
    sections.forEach(s => {
      sectionLimits[s.questionType] = s.count;
    });
    const typeCountTracker = {};
    const filteredQuestions = [];
    for (const q of questions) {
      const qtype = q.question_type;
      const limit = sectionLimits[qtype] !== undefined ? sectionLimits[qtype] : Infinity;
      typeCountTracker[qtype] = typeCountTracker[qtype] || 0;
      if (typeCountTracker[qtype] < limit) {
        filteredQuestions.push(q);
        typeCountTracker[qtype]++;
      }
    }

    const questionsToInsert = filteredQuestions.map((q, idx) => {
      const unitRef = unitNameToId[q.unit_name?.toLowerCase()] || (units[0]?._id || null);
      const topicRef = topicNameToId[q.topic_name?.toLowerCase()]?.id || null;

      return {
        genRequestId: genRequest._id,
        syllabusId: syllabus._id,
        teacherId: req.user._id,
        questionRef: q.question_ref || `Q${idx + 1}`,
        questionText: q.question_text,
        questionType: q.question_type,
        class: syllabus.class,
        subject: syllabus.subject,
        unitId: unitRef,
        unitName: q.unit_name || null,
        topicId: topicRef,
        topicName: q.topic_name || null,
        learningObjective: q.learning_objective || null,
        difficulty: q.difficulty,
        marks: q.marks,
        options: q.options || [],
        correctAnswer: q.correct_answer || null,
        answerGuidance: q.answer_guidance || null,
        explanation: q.explanation || null,
        sourceDocument: q.source_document || null,
        sourcePageNumber: q.source_page_number || null,
        status: 'draft',
      };
    });

    await Question.insertMany(questionsToInsert);

    await QuestionGenRequest.findByIdAndUpdate(genRequest._id, {
      generationStatus: 'completed',
      generatedCount: questionsToInsert.length,
      validationStatus: 'awaiting_review',
    });

    res.status(201).json({
      success: true,
      message: `${questionsToInsert.length} questions generated successfully as drafts.`,
      data: {
        genRequestId: genRequest._id,
        totalGenerated: questionsToInsert.length,
        totalMarks,
      },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/assessments/:requestId/questions
 * Retrieve all generated questions for a request, grouped by type.
 */
const getGeneratedQuestions = async (req, res, next) => {
  try {
    const genRequest = await QuestionGenRequest.findOne({
      _id: req.params.requestId,
      teacherId: req.user._id,
    }).lean();
    if (!genRequest) return next(createError(404, 'Generation request not found.'));

    const questions = await Question.find({
      genRequestId: req.params.requestId,
    }).sort({ questionType: 1, questionRef: 1 }).lean();

    const grouped = {
      mcq: questions.filter(q => q.questionType === 'mcq'),
      short_answer: questions.filter(q => q.questionType === 'short_answer'),
      long_answer: questions.filter(q => q.questionType === 'long_answer'),
    };

    res.json({
      success: true,
      data: {
        genRequest,
        questions: grouped,
        totalQuestions: questions.length,
      },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/assessments
 * List teacher's generation requests.
 */
const listGenRequests = async (req, res, next) => {
  try {
    const requests = await QuestionGenRequest.find({ teacherId: req.user._id })
      .sort({ createdAt: -1 })
      .populate('syllabusId', 'title class subject')
      .lean();
    res.json({ success: true, data: { requests } });
  } catch (err) {
    next(err);
  }
};

/**
 * PATCH /api/assessments/questions/:questionId
 * Edit a draft question (teacher edit).
 */
const editQuestion = async (req, res, next) => {
  try {
    const question = await Question.findOne({
      _id: req.params.questionId,
      teacherId: req.user._id,
      status: 'draft',
    });
    if (!question) return next(createError(404, 'Draft question not found.'));

    // Save edit history
    question.editHistory.push({
      editedAt: new Date(),
      previousText: question.questionText,
      previousAnswer: question.correctAnswer || question.answerGuidance,
    });

    const allowed = ['questionText', 'options', 'correctAnswer', 'answerGuidance', 'explanation', 'difficulty', 'marks'];
    allowed.forEach(f => { if (req.body[f] !== undefined) question[f] = req.body[f]; });

    await question.save();
    res.json({ success: true, message: 'Question updated.', data: { question } });
  } catch (err) {
    next(err);
  }
};

/**
 * DELETE /api/assessments/questions/:questionId
 * Delete a draft question.
 */
const deleteQuestion = async (req, res, next) => {
  try {
    const question = await Question.findOneAndDelete({
      _id: req.params.questionId,
      teacherId: req.user._id,
      status: 'draft',
    });
    if (!question) return next(createError(404, 'Draft question not found.'));
    res.json({ success: true, message: 'Question deleted.' });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/assessments/questions/:questionId/regenerate
 * Regenerate a single question via AI service.
 */
const regenerateQuestion = async (req, res, next) => {
  try {
    const question = await Question.findOne({
      _id: req.params.questionId,
      teacherId: req.user._id,
      status: 'draft',
    }).lean();
    if (!question) return next(createError(404, 'Draft question not found.'));

    // Get syllabus content for context
    const segments = await ContentSegment.find({
      syllabusId: question.syllabusId,
      ...(question.unitId ? { unitId: question.unitId } : {}),
    }).select('text unitName topicName learningObjective sourceDocument pageNumber').limit(20).lean();

    const aiPayload = {
      question_type: question.questionType,
      class: question.class,
      subject: question.subject,
      unit_name: question.unitName,
      topic_name: question.topicName,
      difficulty: question.difficulty,
      marks: question.marks,
      content_segments: segments.map(s => ({
        text: s.text,
        unit_name: s.unitName,
        topic_name: s.topicName,
        learning_objective: s.learningObjective,
        source_document: s.sourceDocument,
        page_number: s.pageNumber,
      })),
      existing_question_text: question.questionText,
    };

    let aiResponse;
    try {
      const response = await axios.post(
        `${env.AI_SERVICE_URL}/generate/regenerate-question`,
        aiPayload,
        { timeout: 60000, headers: { 'Content-Type': 'application/json' } }
      );
      aiResponse = response.data;
    } catch (aiErr) {
      return next(createError(502, `AI service error: ${aiErr.response?.data?.detail || aiErr.message}`));
    }

    const { question: newQ } = aiResponse;
    if (!newQ) return next(createError(502, 'AI service returned no question.'));

    // Update the question
    const updated = await Question.findByIdAndUpdate(
      question._id,
      {
        questionText: newQ.question_text,
        options: newQ.options || [],
        correctAnswer: newQ.correct_answer || null,
        answerGuidance: newQ.answer_guidance || null,
        explanation: newQ.explanation || null,
        isRegenerated: true,
        $push: {
          editHistory: {
            editedAt: new Date(),
            previousText: question.questionText,
            previousAnswer: question.correctAnswer || question.answerGuidance,
          },
        },
      },
      { new: true }
    );

    res.json({ success: true, message: 'Question regenerated.', data: { question: updated } });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/assessments/:requestId/regenerate-section
 * Regenerate all questions of a specific type in a request.
 */
const regenerateSection = async (req, res, next) => {
  try {
    const { questionType } = req.body;
    if (!['mcq', 'short_answer', 'long_answer'].includes(questionType)) {
      return next(createError(400, 'Invalid questionType.'));
    }

    const genRequest = await QuestionGenRequest.findOne({
      _id: req.params.requestId,
      teacherId: req.user._id,
    }).lean();
    if (!genRequest) return next(createError(404, 'Generation request not found.'));

    const section = genRequest.sections.find(s => s.questionType === questionType);
    if (!section) return next(createError(404, 'Section not found in this request.'));

    // Delete existing questions of this type
    await Question.deleteMany({ genRequestId: genRequest._id, questionType, status: 'draft' });

    // Get syllabus content
    const unitIds = genRequest.selectedUnits.map(u => u.unitId);
    const topicIds = genRequest.selectedTopics.map(t => t.topicId);
    const segments = await ContentSegment.find({
      syllabusId: genRequest.syllabusId,
      unitId: { $in: unitIds },
    }).select('text unitName topicName subtopicName learningObjective sourceDocument pageNumber').lean();

    const aiPayload = {
      gen_request_id: genRequest._id.toString(),
      class: genRequest.class,
      subject: genRequest.subject,
      difficulty: genRequest.difficulty,
      difficulty_distribution: genRequest.difficulty === 'mixed' ? genRequest.difficultyDistribution : null,
      sections: [{ question_type: questionType, count: section.count, marks_per_question: section.marksPerQuestion }],
      units: genRequest.selectedUnits.map(u => ({ unit_id: u.unitId.toString(), unit_name: u.unitName })),
      topics: genRequest.selectedTopics.map(t => ({ topic_id: t.topicId.toString(), topic_name: t.topicName, unit_id: t.unitId.toString() })),
      content_segments: segments.map(s => ({
        text: s.text, unit_name: s.unitName, topic_name: s.topicName,
        learning_objective: s.learningObjective, source_document: s.sourceDocument, page_number: s.pageNumber,
      })),
    };

    let aiResponse;
    try {
      const response = await axios.post(`${env.AI_SERVICE_URL}/generate/questions`, aiPayload, {
        timeout: 120000, headers: { 'Content-Type': 'application/json' },
      });
      aiResponse = response.data;
    } catch (aiErr) {
      return next(createError(502, `AI service error: ${aiErr.response?.data?.detail || aiErr.message}`));
    }

    const { questions } = aiResponse;
    if (!Array.isArray(questions) || questions.length === 0) {
      return next(createError(502, 'AI service returned no questions.'));
    }

    const syllabusDoc = await require('../models/Syllabus').findById(genRequest.syllabusId).lean();
    const questionsToInsert = questions.map((q, idx) => ({
      genRequestId: genRequest._id,
      syllabusId: genRequest.syllabusId,
      teacherId: req.user._id,
      questionRef: q.question_ref || `${questionType.toUpperCase()}_${idx + 1}`,
      questionText: q.question_text,
      questionType: q.question_type,
      class: syllabusDoc?.class || genRequest.class,
      subject: syllabusDoc?.subject || genRequest.subject,
      unitName: q.unit_name || null,
      topicName: q.topic_name || null,
      learningObjective: q.learning_objective || null,
      difficulty: q.difficulty,
      marks: q.marks,
      options: q.options || [],
      correctAnswer: q.correct_answer || null,
      answerGuidance: q.answer_guidance || null,
      explanation: q.explanation || null,
      sourceDocument: q.source_document || null,
      sourcePageNumber: q.source_page_number || null,
      status: 'draft',
      isRegenerated: true,
    }));

    await Question.insertMany(questionsToInsert);

    res.json({
      success: true,
      message: `Section regenerated with ${questionsToInsert.length} new questions.`,
      data: { count: questionsToInsert.length },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/assessments/:requestId/save-draft
 * Confirm that all questions in the request are saved as drafts (no-op if already saved).
 * Teacher must explicitly approve individual questions separately.
 */
const saveDraft = async (req, res, next) => {
  try {
    const genRequest = await QuestionGenRequest.findOne({
      _id: req.params.requestId,
      teacherId: req.user._id,
    });
    if (!genRequest) return next(createError(404, 'Generation request not found.'));

    const count = await Question.countDocuments({
      genRequestId: req.params.requestId,
      status: 'draft',
    });

    res.json({
      success: true,
      message: `${count} questions saved as drafts. Review and approve individually.`,
      data: { draftCount: count },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/assessments/:requestId
 * Get a single generation request.
 */
const getGenRequest = async (req, res, next) => {
  try {
    const genRequest = await QuestionGenRequest.findOne({
      _id: req.params.requestId,
      teacherId: req.user._id,
    }).populate('syllabusId', 'title class subject').lean();
    if (!genRequest) return next(createError(404, 'Generation request not found.'));
    res.json({ success: true, data: { genRequest } });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  generateQuestions,
  getGeneratedQuestions,
  listGenRequests,
  getGenRequest,
  editQuestion,
  deleteQuestion,
  regenerateQuestion,
  regenerateSection,
  saveDraft,
};
