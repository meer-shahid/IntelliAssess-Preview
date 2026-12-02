const axios = require('axios');
const dns = require('node:dns');
dns.setServers(['8.8.8.8', '8.8.4.4']);

const API_BASE = 'http://localhost:5000/api';

const JARGON_WORDS = [
  'critically evaluate',
  'boundary conditions',
  'underlying mechanisms',
  'exogenous factors',
  'theoretical framework',
  'empirical calibration',
  'epistemological',
];

const PROMPT_LEAK_WORDS = [
  '(use only this content',
  'use only this content to generate',
  'return a json object',
  'based on this content:',
];

async function runAlgo2Verification() {
  console.log('===============================================================');
  console.log('   Algorithm 2 Real Verification: Class 5 Mathematics Exam');
  console.log('===============================================================\n');

  let passedTests = 0;
  let totalTests = 0;

  function assert(condition, message) {
    totalTests++;
    if (condition) {
      console.log(`  ✅ [PASS] ${message}`);
      passedTests++;
    } else {
      console.error(`  ❌ [FAIL] ${message}`);
    }
  }

  // 1. Login as Teacher
  console.log('Step 1: Authenticating Teacher...');
  let token;
  try {
    const loginRes = await axios.post(`${API_BASE}/auth/login`, {
      email: 'teacher1@intelliassess.com',
      password: 'Teacher@123456',
    });
    token = loginRes.data.data.token;
    assert(token && token.length > 20, 'Teacher authenticated successfully.');
  } catch (err) {
    console.error('Login failed:', err.response?.data || err.message);
    process.exit(1);
  }

  const authHeaders = {
    headers: { Authorization: `Bearer ${token}` },
  };

  // 2. Fetch Syllabus for Class 5 Mathematics
  console.log('\nStep 2: Retrieving Extracted Class 5 Mathematics Syllabus...');
  const syllabiRes = await axios.get(`${API_BASE}/syllabus`, authHeaders);
  const syllabi = syllabiRes.data.data.syllabi || syllabiRes.data.data || [];

  // Find a Class 5 Mathematics syllabus that has extracted units
  let mathSyllabus = null;
  for (const s of syllabi) {
    if ((s.title?.includes('Class 5') || s.class === 'Class 5') && s.subject?.toLowerCase().includes('math')) {
      const detailRes = await axios.get(`${API_BASE}/syllabus/${s._id}`, authHeaders);
      const detail = detailRes.data.data.syllabus || detailRes.data.data;
      if (detail.units && detail.units.length >= 10) {
        mathSyllabus = detail;
        break;
      }
    }
  }

  if (!mathSyllabus) {
    // Fallback to explicit ID known to have 10 units and 67 topics
    const detailRes = await axios.get(`${API_BASE}/syllabus/6af2e420aac69acb5fd4e78f`, authHeaders);
    mathSyllabus = detailRes.data.data.syllabus || detailRes.data.data;
  }

  assert(mathSyllabus, `Found syllabus: "${mathSyllabus?.title || mathSyllabus?.subject}" (ID: ${mathSyllabus?._id})`);

  const units = mathSyllabus.units || [];
  const topics = mathSyllabus.topics || [];

  assert(units.length >= 10, `Extracted Units verified: found ${units.length} units.`);
  console.log(`     Units present: ${units.map(u => u.name).slice(0, 5).join(', ')}...`);

  // ── TEST 1: 5 MCQs Only ──────────────────────────────────────
  console.log('\nStep 3: Test 1 — Generating 5 MCQs Only...');
  const test1Payload = {
    syllabusId: mathSyllabus._id,
    assessmentTitle: 'Class 5 Math - 5 MCQs Test',
    difficulty: 'easy',
    sections: [
      { questionType: 'mcq', count: 5, marksPerQuestion: 1, totalMarks: 5 }
    ],
    selectedUnitIds: units.slice(0, 3).map(u => u._id),
  };

  const test1Res = await axios.post(`${API_BASE}/assessments/generate`, test1Payload, authHeaders);
  const test1ReqId = test1Res.data.data.genRequestId;
  const test1Total = test1Res.data.data.totalGenerated;
  assert(test1Total === 5, `Test 1: Requested 5 MCQs -> API returned totalGenerated = ${test1Total}`);

  const test1QuestionsRes = await axios.get(`${API_BASE}/assessments/${test1ReqId}/questions`, authHeaders);
  const mcqsOnly = test1QuestionsRes.data.data.questions.mcq || [];
  assert(mcqsOnly.length === 5, `Test 1: Database has exactly ${mcqsOnly.length} MCQs`);
  assert(
    (test1QuestionsRes.data.data.questions.short_answer || []).length === 0 &&
    (test1QuestionsRes.data.data.questions.long_answer || []).length === 0,
    'Test 1: Zero short/long answers generated.'
  );

  // Check quality of MCQs
  let t1OptionsValid = true;
  let t1JargonFree = true;
  let t1LeakFree = true;
  for (const q of mcqsOnly) {
    if (!q.options || q.options.length !== 4) t1OptionsValid = false;
    if (!['A', 'B', 'C', 'D'].includes(q.correctAnswer)) t1OptionsValid = false;
    const allText = `${q.questionText} ${q.options?.map(o => o.text).join(' ')} ${q.explanation || ''}`.toLowerCase();
    for (const j of JARGON_WORDS) {
      if (allText.includes(j)) t1JargonFree = false;
    }
    for (const l of PROMPT_LEAK_WORDS) {
      if (allText.includes(l)) t1LeakFree = false;
    }
  }
  assert(t1OptionsValid, 'Test 1: Every MCQ has exactly 4 options (A, B, C, D) with 1 valid correct answer.');
  assert(t1JargonFree, 'Test 1: No university-level jargon found in questions or options.');
  assert(t1LeakFree, 'Test 1: No prompt instructions leaked into question text.');

  // Sample MCQ output
  console.log(`     Sample MCQ: "${mcqsOnly[0].questionText}"`);
  console.log(`     Options: ${mcqsOnly[0].options.map(o => `${o.key}: ${o.text}`).join(' | ')}`);
  console.log(`     Correct: ${mcqsOnly[0].correctAnswer} | Unit: ${mcqsOnly[0].unitName}`);

  // ── TEST 2: 3 Short Answers Only ─────────────────────────────
  console.log('\nStep 4: Test 2 — Generating 3 Short Answers Only...');
  const test2Payload = {
    syllabusId: mathSyllabus._id,
    assessmentTitle: 'Class 5 Math - 3 Short Answers Test',
    difficulty: 'medium',
    sections: [
      { questionType: 'short_answer', count: 3, marksPerQuestion: 2, totalMarks: 6 }
    ],
    selectedUnitIds: units.slice(1, 4).map(u => u._id),
  };

  const test2Res = await axios.post(`${API_BASE}/assessments/generate`, test2Payload, authHeaders);
  const test2ReqId = test2Res.data.data.genRequestId;
  const test2Total = test2Res.data.data.totalGenerated;
  assert(test2Total === 3, `Test 2: Requested 3 Short Answers -> API returned totalGenerated = ${test2Total}`);

  const test2QuestionsRes = await axios.get(`${API_BASE}/assessments/${test2ReqId}/questions`, authHeaders);
  const saOnly = test2QuestionsRes.data.data.questions.short_answer || [];
  assert(saOnly.length === 3, `Test 2: Database has exactly ${saOnly.length} Short Answers`);

  let t2ValidGuidance = true;
  let t2CompleteSentences = true;
  for (const q of saOnly) {
    if (!q.answerGuidance || q.answerGuidance.trim().length < 10) t2ValidGuidance = false;
    if (q.questionText.length < 15 || !/[?.!]$/.test(q.questionText.trim())) t2CompleteSentences = false;
  }
  assert(t2ValidGuidance, 'Test 2: Every Short Answer question has step-by-step answer guidance.');
  assert(t2CompleteSentences, 'Test 2: All questions are complete, grammatical sentences ending properly.');
  console.log(`     Sample SA: "${saOnly[0].questionText}" (Marks: ${saOnly[0].marks})`);
  console.log(`     Guidance: "${saOnly[0].answerGuidance}"`);

  // ── TEST 3: 2 Long Answers Only ──────────────────────────────
  console.log('\nStep 5: Test 3 — Generating 2 Long Answers Only...');
  const test3Payload = {
    syllabusId: mathSyllabus._id,
    assessmentTitle: 'Class 5 Math - 2 Long Answers Test',
    difficulty: 'hard',
    sections: [
      { questionType: 'long_answer', count: 2, marksPerQuestion: 5, totalMarks: 10 }
    ],
    selectedUnitIds: units.slice(0, 4).map(u => u._id),
  };

  const test3Res = await axios.post(`${API_BASE}/assessments/generate`, test3Payload, authHeaders);
  const test3ReqId = test3Res.data.data.genRequestId;
  const test3Total = test3Res.data.data.totalGenerated;
  assert(test3Total === 2, `Test 3: Requested 2 Long Answers -> API returned totalGenerated = ${test3Total}`);

  const test3QuestionsRes = await axios.get(`${API_BASE}/assessments/${test3ReqId}/questions`, authHeaders);
  const laOnly = test3QuestionsRes.data.data.questions.long_answer || [];
  assert(laOnly.length === 2, `Test 3: Database has exactly ${laOnly.length} Long Answers`);
  console.log(`     Sample LA: "${laOnly[0].questionText}" (Marks: ${laOnly[0].marks})`);
  console.log(`     Rubric: "${laOnly[0].answerGuidance}"`);

  // ── TEST 4: Full Combined Assessment (5 MCQ + 3 SA + 2 LA = 10 Total) ──
  console.log('\nStep 6: Test 4 — Full Blueprint (5 MCQ + 3 SA + 2 LA = 10 Total)...');
  const test4Payload = {
    syllabusId: mathSyllabus._id,
    assessmentTitle: 'Class 5 Mathematics Term Exam (Comprehensive)',
    difficulty: 'mixed',
    difficultyDistribution: { easy: 40, medium: 40, hard: 20 },
    sections: [
      { questionType: 'mcq', count: 5, marksPerQuestion: 1, totalMarks: 5 },
      { questionType: 'short_answer', count: 3, marksPerQuestion: 2, totalMarks: 6 },
      { questionType: 'long_answer', count: 2, marksPerQuestion: 5, totalMarks: 10 }
    ],
    selectedUnitIds: units.map(u => u._id),
  };

  const test4Res = await axios.post(`${API_BASE}/assessments/generate`, test4Payload, authHeaders);
  const test4ReqId = test4Res.data.data.genRequestId;
  const test4Total = test4Res.data.data.totalGenerated;
  assert(test4Total === 10, `Test 4: Exact count returned: totalGenerated = ${test4Total} (expected 10)`);

  const test4QuestionsRes = await axios.get(`${API_BASE}/assessments/${test4ReqId}/questions`, authHeaders);
  const qGroup = test4QuestionsRes.data.data.questions;
  const allTest4Q = [
    ...(qGroup.mcq || []),
    ...(qGroup.short_answer || []),
    ...(qGroup.long_answer || [])
  ];

  assert(qGroup.mcq.length === 5, `Test 4: Exactly 5 MCQs in preview (got ${qGroup.mcq.length})`);
  assert(qGroup.short_answer.length === 3, `Test 4: Exactly 3 Short Answers in preview (got ${qGroup.short_answer.length})`);
  assert(qGroup.long_answer.length === 2, `Test 4: Exactly 2 Long Answers in preview (got ${qGroup.long_answer.length})`);
  assert(allTest4Q.length === 10, `Test 4: Total questions in preview is exactly 10 (got ${allTest4Q.length})`);

  // Verify Unit Grounding: No Addition questions under Data Handling
  let noCrossContamination = true;
  for (const q of allTest4Q) {
    const qLower = q.questionText.toLowerCase();
    const uLower = (q.unitName || '').toLowerCase();
    if (uLower.includes('data handling') && (qLower.includes('addition') || qLower.includes('sum of') || qLower.includes('add '))) {
      noCrossContamination = false;
      console.error(`Cross contamination detected: Question "${q.questionText}" tagged under "${q.unitName}"`);
    }
  }
  assert(noCrossContamination, 'Test 4: Zero cross-unit contamination detected.');

  // Verify Draft Status
  const allDraft = allTest4Q.every(q => q.status === 'draft');
  assert(allDraft, 'Test 4: All generated candidate questions are in DRAFT status.');

  // ── TEST 5: Single Question AI Regeneration ──────────────────
  console.log('\nStep 7: Test 5 — Single Question Regeneration Interface...');
  const firstMcqId = qGroup.mcq[0]._id;
  const regenRes = await axios.post(`${API_BASE}/assessments/questions/${firstMcqId}/regenerate`, {}, authHeaders);
  const regeneratedQ = regenRes.data.data.question;
  assert(regeneratedQ && regeneratedQ._id === firstMcqId, 'Test 5: Successfully regenerated single question in-place.');
  assert(regeneratedQ.options && regeneratedQ.options.length === 4, 'Test 5: Regenerated question has 4 valid options.');
  console.log(`     Regenerated Question: "${regeneratedQ.questionText}"`);

  console.log('\n===============================================================');
  console.log(`   Verification Finished: ${passedTests}/${totalTests} Tests Passed`);
  console.log('===============================================================\n');

  if (passedTests === totalTests) {
    process.exit(0);
  } else {
    process.exit(1);
  }
}

runAlgo2Verification().catch(err => {
  console.error('Test execution failed with unhandled error:', err.response?.data || err.message);
  process.exit(1);
});
