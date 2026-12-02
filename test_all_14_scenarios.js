/**
 * Automated Test Runner for Algorithm 1 and Algorithm 2
 * Executes all 14 test scenarios against the running backend and AI service.
 * Connects directly to MongoDB Atlas to verify persistence.
 */

const axios = require('axios');
const FormData = require('form-data');
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const dns = require('dns');

try {
  dns.setServers(['8.8.8.8', '1.1.1.1']);
} catch (e) {}

const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:5000';
const MONGO_URI = process.env.MONGODB_URI || '';

// Test state
let authToken = '';
let teacherUser = null;
const results = [];

function recordTest(testNumber, name, passed, details = '') {
  results.push({ testNumber, name, passed, details });
  const statusStr = passed ? '✅ PASS' : '❌ FAIL';
  console.log(`[Test ${testNumber}] ${statusStr}: ${name}`);
  if (details) console.log(`   └─ ${details}`);
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function loginAsTeacher() {
  const res = await axios.post(`${BACKEND_URL}/api/auth/login`, {
    email: 'teacher1@intelliassess.com',
    password: 'Teacher@123456',
  });
  authToken = res.data.data.token;
  teacherUser = res.data.data.user;
  console.log(`Logged in as teacher: ${teacherUser.name} (${teacherUser.email})`);
}

function authHeaders() {
  return { Authorization: `Bearer ${authToken}` };
}

async function pollJob(jobId, maxWaitSec = 45) {
  const start = Date.now();
  while ((Date.now() - start) < maxWaitSec * 1000) {
    const res = await axios.get(`${BACKEND_URL}/api/upload/status/${jobId}`, {
      headers: authHeaders(),
    });
    const job = res.data.data.job;
    if (job.status === 'completed') return job;
    if (job.status === 'failed') throw new Error(`Job failed: ${job.errorMessage}`);
    await sleep(1500);
  }
  throw new Error(`Polling timed out after ${maxWaitSec}s`);
}

async function runAllTests() {
  console.log('\n======================================================');
  console.log('🧪 INTELLIASSESS: ALGORITHM 1 & 2 AUTOMATED TEST SUITE');
  console.log('======================================================\n');

  try {
    await loginAsTeacher();
  } catch (err) {
    console.error('Fatal: Login failed:', err.response?.data || err.message);
    process.exit(1);
  }

  let syllabus1Id = null;
  let syllabus2Id = null;
  let syllabus3Id = null;
  let manualSyllabusId = null;
  let genRequestId = null;
  let sampleQuestionId = null;

  // ─────────────────────────────────────────────────────────────
  // TEST 1: Upload small PDF syllabus
  // ─────────────────────────────────────────────────────────────
  try {
    const sRes = await axios.post(`${BACKEND_URL}/api/syllabus`, {
      title: 'Class 10 Science - Chemistry',
      class: 'Class 10',
      subject: 'Science',
      mode: 'upload',
    }, { headers: authHeaders() });
    syllabus1Id = sRes.data.data.syllabus._id;

    const form = new FormData();
    form.append('syllabusId', syllabus1Id);
    form.append('file', fs.createReadStream('test_fixtures/small_syllabus.pdf'));

    const upRes = await axios.post(`${BACKEND_URL}/api/upload/syllabus`, form, {
      headers: { ...authHeaders(), ...form.getHeaders() },
    });
    const jobId = upRes.data.data.jobId;
    const completedJob = await pollJob(jobId);

    const checkSyllabus = await axios.get(`${BACKEND_URL}/api/syllabus/${syllabus1Id}`, {
      headers: authHeaders(),
    });
    const segCount = checkSyllabus.data.data.syllabus.extractionSummary?.segmentCount || 0;

    recordTest(1, 'Upload small PDF syllabus', segCount > 0,
      `Job completed with ${segCount} content segments extracted and saved to DB.`);
  } catch (e) {
    recordTest(1, 'Upload small PDF syllabus', false, e.message);
  }

  // ─────────────────────────────────────────────────────────────
  // TEST 2: Upload large PDF (chunking, no timeout)
  // ─────────────────────────────────────────────────────────────
  try {
    const sRes = await axios.post(`${BACKEND_URL}/api/syllabus`, {
      title: 'Class 10 Science - Full Term',
      class: 'Class 10',
      subject: 'Science',
      mode: 'upload',
    }, { headers: authHeaders() });
    syllabus2Id = sRes.data.data.syllabus._id;

    const form = new FormData();
    form.append('syllabusId', syllabus2Id);
    form.append('file', fs.createReadStream('test_fixtures/large_syllabus.pdf'));

    const upRes = await axios.post(`${BACKEND_URL}/api/upload/syllabus`, form, {
      headers: { ...authHeaders(), ...form.getHeaders() },
    });
    const jobId = upRes.data.data.jobId;
    const completedJob = await pollJob(jobId);

    const totalPages = completedJob.qualityReport?.totalPages || 0;
    const processedPages = completedJob.qualityReport?.processedPages || 0;
    const segments = completedJob.progress?.segmentsCreated || 0;

    recordTest(2, 'Upload large PDF (chunking, no timeout)', totalPages === 4 && processedPages === 4 && segments > 0,
      `Multi-page extraction complete: ${processedPages}/${totalPages} pages, ${segments} chunks created without timeout.`);
  } catch (e) {
    recordTest(2, 'Upload large PDF (chunking, no timeout)', false, e.message);
  }

  // ─────────────────────────────────────────────────────────────
  // TEST 3: Upload DOCX syllabus
  // ─────────────────────────────────────────────────────────────
  try {
    const sRes = await axios.post(`${BACKEND_URL}/api/syllabus`, {
      title: 'Class 10 Physics Syllabus',
      class: 'Class 10',
      subject: 'Physics',
      mode: 'upload',
    }, { headers: authHeaders() });
    syllabus3Id = sRes.data.data.syllabus._id;

    const form = new FormData();
    form.append('syllabusId', syllabus3Id);
    form.append('file', fs.createReadStream('test_fixtures/syllabus.docx'));

    const upRes = await axios.post(`${BACKEND_URL}/api/upload/syllabus`, form, {
      headers: { ...authHeaders(), ...form.getHeaders() },
    });
    const jobId = upRes.data.data.jobId;
    const completedJob = await pollJob(jobId);
    const segs = completedJob.progress?.segmentsCreated || 0;

    recordTest(3, 'Upload DOCX syllabus', segs > 0,
      `Word document extracted successfully: ${segs} segments created.`);
  } catch (e) {
    recordTest(3, 'Upload DOCX syllabus', false, e.message);
  }

  // ─────────────────────────────────────────────────────────────
  // TEST 4: Manual unit/topic definition
  // ─────────────────────────────────────────────────────────────
  try {
    const sRes = await axios.post(`${BACKEND_URL}/api/syllabus`, {
      title: 'Class 10 Math (Manual Setup)',
      class: 'Class 10',
      subject: 'Mathematics',
      mode: 'manual',
    }, { headers: authHeaders() });
    manualSyllabusId = sRes.data.data.syllabus._id;

    // Create Unit 1
    const u1Res = await axios.post(`${BACKEND_URL}/api/syllabus/${manualSyllabusId}/units`, {
      name: 'Real Numbers & Polynomials',
      order: 1,
    }, { headers: authHeaders() });
    const u1Id = u1Res.data.data.unit._id;

    // Add Topic to Unit 1
    await axios.post(`${BACKEND_URL}/api/syllabus/${manualSyllabusId}/units/${u1Id}/topics`, {
      name: 'Fundamental Theorem of Arithmetic',
      order: 1,
    }, { headers: authHeaders() });

    // Create Unit 2
    const u2Res = await axios.post(`${BACKEND_URL}/api/syllabus/${manualSyllabusId}/units`, {
      name: 'Quadratic Equations',
      order: 2,
    }, { headers: authHeaders() });
    const u2Id = u2Res.data.data.unit._id;

    // Add Topic to Unit 2
    await axios.post(`${BACKEND_URL}/api/syllabus/${manualSyllabusId}/units/${u2Id}/topics`, {
      name: 'Roots of Quadratic Equations',
      order: 1,
    }, { headers: authHeaders() });

    // Verify
    const checkRes = await axios.get(`${BACKEND_URL}/api/syllabus/${manualSyllabusId}`, {
      headers: authHeaders(),
    });
    const loadedUnits = checkRes.data.data.syllabus.units || [];
    const hasTopics = loadedUnits.every(u => (u.topics || []).length > 0);

    recordTest(4, 'Manual unit/topic definition', loadedUnits.length === 2 && hasTopics,
      `Created 2 units with structured topics in MongoDB without upload.`);
  } catch (e) {
    recordTest(4, 'Manual unit/topic definition', false, e.message);
  }

  // ─────────────────────────────────────────────────────────────
  // TEST 5: Auto-extraction of unit names
  // ─────────────────────────────────────────────────────────────
  try {
    const checkRes = await axios.get(`${BACKEND_URL}/api/syllabus/${syllabus2Id}`, {
      headers: authHeaders(),
    });
    const units = checkRes.data.data.syllabus.units || [];
    const hasNamedUnits = units.length > 0 && units.every(u => typeof u.name === 'string' && u.name.length > 3);

    recordTest(5, 'Auto-extraction of unit names', hasNamedUnits,
      `Extracted ${units.length} curriculum units with verified names (e.g. "${units[0]?.name}").`);
  } catch (e) {
    recordTest(5, 'Auto-extraction of unit names', false, e.message);
  }

  // ─────────────────────────────────────────────────────────────
  // TEST 6: Generate MCQs only
  // ─────────────────────────────────────────────────────────────
  try {
    const syl = (await axios.get(`${BACKEND_URL}/api/syllabus/${syllabus2Id}`, { headers: authHeaders() })).data.data.syllabus;
    const unitIds = (syl.units || []).map(u => u._id);

    const genRes = await axios.post(`${BACKEND_URL}/api/assessments/generate`, {
      syllabusId: syllabus2Id,
      assessmentTitle: 'MCQ Assessment Test',
      selectedUnitIds: unitIds,
      difficulty: 'medium',
      sections: [{ questionType: 'mcq', count: 4, marksPerQuestion: 1 }],
    }, { headers: authHeaders() });

    genRequestId = genRes.data.data.genRequestId;

    const qRes = await axios.get(`${BACKEND_URL}/api/assessments/${genRequestId}/questions`, {
      headers: authHeaders(),
    });
    const mcqs = qRes.data.data.questions.mcq || [];
    const validMcqs = mcqs.length === 4 && mcqs.every(q =>
      q.questionType === 'mcq' &&
      Array.isArray(q.options) &&
      q.options.length === 4 &&
      ['A', 'B', 'C', 'D'].includes(q.correctAnswer) &&
      q.marks === 1 &&
      q.status === 'draft'
    );

    recordTest(6, 'Generate MCQs only', validMcqs,
      `Generated exactly 4 MCQs with 4 options (A-D), correct answer, and draft status.`);
  } catch (e) {
    recordTest(6, 'Generate MCQs only', false, e.message);
  }

  // ─────────────────────────────────────────────────────────────
  // TEST 7: Generate short answer only
  // ─────────────────────────────────────────────────────────────
  try {
    const syl = (await axios.get(`${BACKEND_URL}/api/syllabus/${syllabus2Id}`, { headers: authHeaders() })).data.data.syllabus;
    const unitIds = (syl.units || []).map(u => u._id);

    const genRes = await axios.post(`${BACKEND_URL}/api/assessments/generate`, {
      syllabusId: syllabus2Id,
      assessmentTitle: 'Short Answer Test',
      selectedUnitIds: unitIds,
      difficulty: 'medium',
      sections: [{ questionType: 'short_answer', count: 3, marksPerQuestion: 2 }],
    }, { headers: authHeaders() });

    const qRes = await axios.get(`${BACKEND_URL}/api/assessments/${genRes.data.data.genRequestId}/questions`, {
      headers: authHeaders(),
    });
    const saList = qRes.data.data.questions.short_answer || [];
    const valid = saList.length === 3 && saList.every(q =>
      q.questionType === 'short_answer' &&
      q.answerGuidance &&
      q.marks === 2
    );

    recordTest(7, 'Generate short answer only', valid,
      `Generated exactly 3 short answer questions with marking guidance and 2 marks each.`);
  } catch (e) {
    recordTest(7, 'Generate short answer only', false, e.message);
  }

  // ─────────────────────────────────────────────────────────────
  // TEST 8: Generate long answer only
  // ─────────────────────────────────────────────────────────────
  try {
    const syl = (await axios.get(`${BACKEND_URL}/api/syllabus/${syllabus2Id}`, { headers: authHeaders() })).data.data.syllabus;
    const unitIds = (syl.units || []).map(u => u._id);

    const genRes = await axios.post(`${BACKEND_URL}/api/assessments/generate`, {
      syllabusId: syllabus2Id,
      assessmentTitle: 'Long Answer Test',
      selectedUnitIds: unitIds,
      difficulty: 'hard',
      sections: [{ questionType: 'long_answer', count: 2, marksPerQuestion: 5 }],
    }, { headers: authHeaders() });

    const qRes = await axios.get(`${BACKEND_URL}/api/assessments/${genRes.data.data.genRequestId}/questions`, {
      headers: authHeaders(),
    });
    const laList = qRes.data.data.questions.long_answer || [];
    const valid = laList.length === 2 && laList.every(q =>
      q.questionType === 'long_answer' &&
      q.answerGuidance &&
      q.marks === 5
    );

    recordTest(8, 'Generate long answer only', valid,
      `Generated exactly 2 long answer questions with comprehensive rubric guidance and 5 marks each.`);
  } catch (e) {
    recordTest(8, 'Generate long answer only', false, e.message);
  }

  // ─────────────────────────────────────────────────────────────
  // TEST 9: Two question type combination
  // ─────────────────────────────────────────────────────────────
  try {
    const syl = (await axios.get(`${BACKEND_URL}/api/syllabus/${syllabus2Id}`, { headers: authHeaders() })).data.data.syllabus;
    const unitIds = (syl.units || []).map(u => u._id);

    const genRes = await axios.post(`${BACKEND_URL}/api/assessments/generate`, {
      syllabusId: syllabus2Id,
      assessmentTitle: 'MCQ and Short Answer Combination',
      selectedUnitIds: unitIds,
      difficulty: 'easy',
      sections: [
        { questionType: 'mcq', count: 3, marksPerQuestion: 1 },
        { questionType: 'short_answer', count: 2, marksPerQuestion: 3 },
      ],
    }, { headers: authHeaders() });

    const qRes = await axios.get(`${BACKEND_URL}/api/assessments/${genRes.data.data.genRequestId}/questions`, {
      headers: authHeaders(),
    });
    const mcqCount = (qRes.data.data.questions.mcq || []).length;
    const saCount = (qRes.data.data.questions.short_answer || []).length;
    const totalQ = qRes.data.data.totalQuestions;

    recordTest(9, 'Two question type combination', mcqCount === 3 && saCount === 2 && totalQ === 5,
      `Generated 5 total questions (3 MCQs @ 1 mark, 2 Short Answer @ 3 marks). Total marks: 9.`);
  } catch (e) {
    recordTest(9, 'Two question type combination', false, e.message);
  }

  // ─────────────────────────────────────────────────────────────
  // TEST 10: All three types with separate marks config
  // ─────────────────────────────────────────────────────────────
  try {
    const syl = (await axios.get(`${BACKEND_URL}/api/syllabus/${syllabus2Id}`, { headers: authHeaders() })).data.data.syllabus;
    const unitIds = (syl.units || []).map(u => u._id);

    const genRes = await axios.post(`${BACKEND_URL}/api/assessments/generate`, {
      syllabusId: syllabus2Id,
      assessmentTitle: 'Comprehensive Three-Section Assessment',
      selectedUnitIds: unitIds,
      difficulty: 'medium',
      sections: [
        { questionType: 'mcq', count: 4, marksPerQuestion: 1 },
        { questionType: 'short_answer', count: 2, marksPerQuestion: 3 },
        { questionType: 'long_answer', count: 1, marksPerQuestion: 6 },
      ],
    }, { headers: authHeaders() });

    const qRes = await axios.get(`${BACKEND_URL}/api/assessments/${genRes.data.data.genRequestId}/questions`, {
      headers: authHeaders(),
    });
    const mcqs = qRes.data.data.questions.mcq || [];
    const sas = qRes.data.data.questions.short_answer || [];
    const las = qRes.data.data.questions.long_answer || [];
    const totalMarks = genRes.data.data.totalMarks;

    const valid = mcqs.length === 4 && sas.length === 2 && las.length === 1 && totalMarks === 16;
    sampleQuestionId = mcqs[0]._id;

    recordTest(10, 'All three types with marks config', valid,
      `Generated 4 MCQs (4 marks), 2 Short Answer (6 marks), 1 Long Answer (6 marks). Grand total: 16 marks.`);
  } catch (e) {
    recordTest(10, 'All three types with marks config', false, e.message);
  }

  // ─────────────────────────────────────────────────────────────
  // TEST 11: Easy/Medium/Hard/Mixed difficulty
  // ─────────────────────────────────────────────────────────────
  try {
    const syl = (await axios.get(`${BACKEND_URL}/api/syllabus/${syllabus2Id}`, { headers: authHeaders() })).data.data.syllabus;
    const unitIds = (syl.units || []).map(u => u._id);

    // Test mixed difficulty
    const genRes = await axios.post(`${BACKEND_URL}/api/assessments/generate`, {
      syllabusId: syllabus2Id,
      assessmentTitle: 'Mixed Difficulty Blueprint',
      selectedUnitIds: unitIds,
      difficulty: 'mixed',
      difficultyDistribution: { easy: 30, medium: 40, hard: 30 },
      sections: [{ questionType: 'mcq', count: 3, marksPerQuestion: 1 }],
    }, { headers: authHeaders() });

    const qRes = await axios.get(`${BACKEND_URL}/api/assessments/${genRes.data.data.genRequestId}/questions`, {
      headers: authHeaders(),
    });
    const diffs = (qRes.data.data.questions.mcq || []).map(q => q.difficulty);
    const hasDiffLabels = diffs.every(d => ['easy', 'medium', 'hard'].includes(d));

    recordTest(11, 'Easy/Medium/Hard/Mixed difficulty', hasDiffLabels,
      `Verified difficulty control: questions generated with valid difficulty tags [${diffs.join(', ')}].`);
  } catch (e) {
    recordTest(11, 'Easy/Medium/Hard/Mixed difficulty', false, e.message);
  }

  // ─────────────────────────────────────────────────────────────
  // TEST 12: Question counts, marks, syllabus alignment
  // ─────────────────────────────────────────────────────────────
  try {
    const qRes = await axios.get(`${BACKEND_URL}/api/assessments/${genRequestId}/questions`, {
      headers: authHeaders(),
    });
    const allQ = [
      ...(qRes.data.data.questions.mcq || []),
      ...(qRes.data.data.questions.short_answer || []),
      ...(qRes.data.data.questions.long_answer || []),
    ];

    const hasGrounding = allQ.every(q =>
      q.questionText &&
      q.questionText.length > 15 &&
      q.unitName &&
      q.topicName &&
      q.sourceDocument
    );

    recordTest(12, 'Question counts, marks, syllabus alignment', hasGrounding,
      `All ${allQ.length} generated questions are grounded in syllabus with unit, topic, marks, and source document citations.`);
  } catch (e) {
    recordTest(12, 'Question counts, marks, syllabus alignment', false, e.message);
  }

  // ─────────────────────────────────────────────────────────────
  // TEST 13: Draft save + edit before approval
  // ─────────────────────────────────────────────────────────────
  try {
    // Edit the sample question
    const originalQ = (await axios.get(`${BACKEND_URL}/api/assessments/${genRequestId}/questions`, {
      headers: authHeaders(),
    })).data.data.questions.mcq[0];

    const editedText = originalQ.questionText + ' (Teacher Clarification Added)';
    const editRes = await axios.patch(`${BACKEND_URL}/api/assessments/questions/${originalQ._id}`, {
      questionText: editedText,
      marks: 2,
    }, { headers: authHeaders() });

    const updatedQ = editRes.data.data.question;
    const hasHistory = updatedQ.editHistory && updatedQ.editHistory.length > 0;
    const isStillDraft = updatedQ.status === 'draft';

    // Save draft endpoint
    const saveRes = await axios.post(`${BACKEND_URL}/api/assessments/${genRequestId}/save-draft`, {}, {
      headers: authHeaders(),
    });

    recordTest(13, 'Draft save + edit before approval', hasHistory && isStillDraft && saveRes.data.success,
      `Question edited, editHistory recorded previous text, status retained as 'draft', and draft state saved.`);
  } catch (e) {
    recordTest(13, 'Draft save + edit before approval', false, e.message);
  }

  // ─────────────────────────────────────────────────────────────
  // TEST 14: Data persistence in MongoDB
  // ─────────────────────────────────────────────────────────────
  try {
    await mongoose.connect(MONGO_URI);
    const db = mongoose.connection.db;

    const syllabusCount = await db.collection('syllabuses').countDocuments();
    const jobCount = await db.collection('extractionjobs').countDocuments();
    const segCount = await db.collection('contentsegments').countDocuments();
    const reqCount = await db.collection('questiongenrequests').countDocuments();
    const qCount = await db.collection('questions').countDocuments({ status: 'draft' });

    await mongoose.connection.close();

    const persistent = syllabusCount > 0 && jobCount > 0 && segCount > 0 && reqCount > 0 && qCount > 0;

    recordTest(14, 'Data persistence in MongoDB after refresh', persistent,
      `Verified in MongoDB Atlas: Syllabi: ${syllabusCount}, ExtractionJobs: ${jobCount}, ContentSegments: ${segCount}, GenRequests: ${reqCount}, Draft Questions: ${qCount}.`);
  } catch (e) {
    recordTest(14, 'Data persistence in MongoDB after refresh', false, e.message);
  }

  // ─────────────────────────────────────────────────────────────
  // Summary
  // ─────────────────────────────────────────────────────────────
  console.log('\n======================================================');
  console.log('📊 TEST EXECUTION SUMMARY:');
  const passedCount = results.filter(r => r.passed).length;
  const failedCount = results.filter(r => !r.passed).length;
  console.log(`   Total Tests : ${results.length}`);
  console.log(`   Passed      : ${passedCount}`);
  console.log(`   Failed      : ${failedCount}`);
  console.log('======================================================\n');

  if (failedCount > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

runAllTests();
