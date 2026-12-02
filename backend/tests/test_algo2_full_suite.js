/**
 * Backend Integration Test for Algorithm 2 Database Persistence & Lifecycle.
 * Tests:
 * 1. MongoDB Connection
 * 2. Retrieval of Syllabus & Units
 * 3. QuestionGenRequest creation (status: draft / generating -> completed)
 * 4. Question insertion with draft status, exact counts, source citations
 * 5. Draft question editing & edit history tracking
 * 6. Single question regeneration simulation
 * 7. Draft question deletion
 * 8. Validation of draft persistence and status
 */

const dns = require('node:dns');
dns.setServers(['8.8.8.8', '8.8.4.4']);

const mongoose = require('mongoose');
const env = require('../src/config/env');
const Syllabus = require('../src/models/Syllabus');
const Unit = require('../src/models/Unit');
const Topic = require('../src/models/Topic');
const QuestionGenRequest = require('../src/models/QuestionGenRequest');
const Question = require('../src/models/Question');
const User = require('../src/models/User');

let totalTests = 0;
let passedTests = 0;

function assert(cond, msg) {
  totalTests++;
  if (cond) {
    console.log(`  ✅ [PASS] ${msg}`);
    passedTests++;
  } else {
    console.error(`  ❌ [FAIL] ${msg}`);
  }
}

async function run() {
  console.log('===============================================================');
  console.log('   Algorithm 2 Backend & Database Test: Persistence & Drafts');
  console.log('===============================================================\n');

  try {
    // 1. Connect DB
    console.log('Step 1: Connecting to MongoDB Atlas...');
    await mongoose.connect(env.MONGODB_URI);
    assert(mongoose.connection.readyState === 1, 'Connected to MongoDB Atlas');

    // 2. Find Teacher user
    console.log('\nStep 2: Resolving Teacher User...');
    let teacher = await User.findOne({ role: 'teacher' });
    if (!teacher) {
      teacher = await User.create({
        name: 'Test Teacher',
        email: `test_teacher_${Date.now()}@intelliassess.com`,
        password: 'Password@123',
        role: 'teacher',
      });
    }
    assert(teacher && teacher._id, `Teacher resolved: ${teacher.email}`);

    // 3. Find Syllabus with Units
    console.log('\nStep 3: Resolving Active Syllabus & Units...');
    let syllabus = await Syllabus.findOne({ isActive: true });
    if (!syllabus) {
      syllabus = await Syllabus.create({
        title: 'Class 5 Mathematics',
        class: 'Class 5',
        subject: 'Mathematics',
        teacherId: teacher._id,
        isActive: true,
      });
    }
    assert(syllabus && syllabus._id, `Syllabus resolved: "${syllabus.title}" (ID: ${syllabus._id})`);

    let units = await Unit.find({ syllabusId: syllabus._id });
    if (units.length === 0) {
      // Create test unit
      const u = await Unit.create({
        syllabusId: syllabus._id,
        teacherId: teacher._id,
        name: 'Unit 1: 5-digit numbers',
        unitNumber: 1,
        learningObjectives: ['Understand place value of 5-digit numbers'],
      });
      units = [u];
    }
    assert(units.length > 0, `Found ${units.length} curriculum units`);

    // 4. Create QuestionGenRequest
    console.log('\nStep 4: Creating QuestionGenRequest Record...');
    const sectionsConfig = [
      { questionType: 'mcq', count: 5, marksPerQuestion: 1.0, totalMarks: 5.0 },
      { questionType: 'short_answer', count: 3, marksPerQuestion: 2.0, totalMarks: 6.0 },
      { questionType: 'long_answer', count: 2, marksPerQuestion: 5.0, totalMarks: 10.0 },
    ];
    const totalMarks = sectionsConfig.reduce((sum, s) => sum + s.totalMarks, 0);

    const genRequest = await QuestionGenRequest.create({
      teacherId: teacher._id,
      syllabusId: syllabus._id,
      class: syllabus.class,
      subject: syllabus.subject,
      assessmentTitle: 'Class 5 Math Term 1 Draft Assessment',
      selectedUnits: units.map(u => ({ unitId: u._id, unitName: u.name })),
      selectedTopics: [],
      difficulty: 'mixed',
      difficultyDistribution: { easy: 40, medium: 40, hard: 20 },
      sections: sectionsConfig,
      totalMarks,
      generationStatus: 'generating',
      validationStatus: 'not_started',
    });

    assert(genRequest && genRequest._id, `QuestionGenRequest created with ID: ${genRequest._id}`);
    assert(genRequest.generationStatus === 'generating', 'Initial generationStatus is "generating"');

    // 5. Insert Draft Questions
    console.log('\nStep 5: Inserting Candidate Questions with Draft Status...');
    const questionsToInsert = [];

    // 5 MCQs
    for (let i = 1; i <= 5; i++) {
      questionsToInsert.push({
        genRequestId: genRequest._id,
        syllabusId: syllabus._id,
        teacherId: teacher._id,
        questionRef: `MCQ_${i}`,
        questionText: `What is the place value of digit ${i} in 46,782?`,
        questionType: 'mcq',
        class: syllabus.class,
        subject: syllabus.subject,
        unitId: units[0]._id,
        unitName: units[0].name,
        difficulty: i <= 2 ? 'easy' : (i <= 4 ? 'medium' : 'hard'),
        marks: 1.0,
        options: [
          { key: 'A', text: `${i * 1000}` },
          { key: 'B', text: `${i * 100}` },
          { key: 'C', text: `${i * 10}` },
          { key: 'D', text: `${i}` },
        ],
        correctAnswer: 'A',
        explanation: `The place value is calculated by multiplying digit ${i} by its positional value.`,
        sourceDocument: 'class 5.pdf',
        sourcePageNumber: 11,
        status: 'draft',
      });
    }

    // 3 Short Answers
    for (let i = 1; i <= 3; i++) {
      questionsToInsert.push({
        genRequestId: genRequest._id,
        syllabusId: syllabus._id,
        teacherId: teacher._id,
        questionRef: `SA_${i}`,
        questionText: `Solve the following addition problem ${i}: 34,215 + ${i * 1000}.`,
        questionType: 'short_answer',
        class: syllabus.class,
        subject: syllabus.subject,
        unitId: units[0]._id,
        unitName: units[0].name,
        difficulty: 'medium',
        marks: 2.0,
        options: [],
        correctAnswer: null,
        answerGuidance: `1. Column-wise addition (1 mark). 2. Final answer = ${34215 + i * 1000} (1 mark).`,
        sourceDocument: 'class 5.pdf',
        sourcePageNumber: 26,
        status: 'draft',
      });
    }

    // 2 Long Answers
    for (let i = 1; i <= 2; i++) {
      questionsToInsert.push({
        genRequestId: genRequest._id,
        syllabusId: syllabus._id,
        teacherId: teacher._id,
        questionRef: `LA_${i}`,
        questionText: `A school library received ${14000 + i * 500} textbooks. (a) Write in words. (b) Find difference with 10,000.`,
        questionType: 'long_answer',
        class: syllabus.class,
        subject: syllabus.subject,
        unitId: units[0]._id,
        unitName: units[0].name,
        difficulty: 'hard',
        marks: 5.0,
        options: [],
        correctAnswer: null,
        answerGuidance: `Marking Scheme: (a) In words (2.5 marks). (b) Difference = ${4000 + i * 500} (2.5 marks).`,
        sourceDocument: 'class 5.pdf',
        sourcePageNumber: 35,
        status: 'draft',
      });
    }

    const insertedDocs = await Question.insertMany(questionsToInsert);
    assert(insertedDocs.length === 10, `Successfully inserted exactly 10 questions into MongoDB`);

    // Update Request to completed
    await QuestionGenRequest.findByIdAndUpdate(genRequest._id, {
      generationStatus: 'completed',
      generatedCount: insertedDocs.length,
      validationStatus: 'awaiting_review',
    });

    const updatedGenRequest = await QuestionGenRequest.findById(genRequest._id);
    assert(updatedGenRequest.generationStatus === 'completed', 'QuestionGenRequest status updated to "completed"');
    assert(updatedGenRequest.validationStatus === 'awaiting_review', 'Validation status set to "awaiting_review" (draft)');

    // 6. Query Questions Grouped
    console.log('\nStep 6: Querying Draft Questions by Section...');
    const allQuestions = await Question.find({ genRequestId: genRequest._id });
    const mcqs = allQuestions.filter(q => q.questionType === 'mcq');
    const sas = allQuestions.filter(q => q.questionType === 'short_answer');
    const las = allQuestions.filter(q => q.questionType === 'long_answer');

    assert(mcqs.length === 5, `Database contains exactly 5 MCQs (got ${mcqs.length})`);
    assert(sas.length === 3, `Database contains exactly 3 Short Answers (got ${sas.length})`);
    assert(las.length === 2, `Database contains exactly 2 Long Answers (got ${las.length})`);
    assert(allQuestions.every(q => q.status === 'draft'), 'All 10 questions have status === "draft"');

    // 7. Test Editing a Question
    console.log('\nStep 7: Testing Teacher Inline Edit on Draft Question...');
    const targetQ = mcqs[0];
    const originalText = targetQ.questionText;
    const editedText = 'What is the face value of digit 6 in 46,782?';

    targetQ.editHistory.push({
      editedAt: new Date(),
      previousText: originalText,
      previousAnswer: targetQ.correctAnswer,
    });
    targetQ.questionText = editedText;
    await targetQ.save();

    const verifiedEditQ = await Question.findById(targetQ._id);
    assert(verifiedEditQ.questionText === editedText, 'Question text updated successfully in MongoDB');
    assert(verifiedEditQ.editHistory.length === 1, 'Edit history recorded previous question text');
    assert(verifiedEditQ.editHistory[0].previousText === originalText, 'Edit history matches original text');

    // 8. Test Regenerating a Single Question
    console.log('\nStep 8: Testing Single Question Regeneration Simulation...');
    const regenTarget = sas[0];
    const prevSaText = regenTarget.questionText;
    const regeneratedSaText = 'Solve the following subtraction problem: 50,000 - 14,250.';

    const updatedRegen = await Question.findByIdAndUpdate(
      regenTarget._id,
      {
        questionText: regeneratedSaText,
        answerGuidance: '1. Subtract with borrowing (1 mark). 2. Answer = 35,750 (1 mark).',
        isRegenerated: true,
        $push: {
          editHistory: {
            editedAt: new Date(),
            previousText: prevSaText,
            previousAnswer: regenTarget.answerGuidance,
          },
        },
      },
      { new: true }
    );

    assert(updatedRegen.isRegenerated === true, 'Question marked with isRegenerated === true');
    assert(updatedRegen.questionText === regeneratedSaText, 'Question text updated with regenerated content');

    // 9. Test Deleting a Draft Question
    console.log('\nStep 9: Testing Deleting a Question...');
    const deleteTarget = las[1];
    await Question.findByIdAndDelete(deleteTarget._id);

    const remainingCount = await Question.countDocuments({ genRequestId: genRequest._id });
    assert(remainingCount === 9, `Question deleted successfully (remaining in draft: ${remainingCount})`);

    // Clean up test data
    console.log('\nStep 10: Cleaning up test records...');
    await Question.deleteMany({ genRequestId: genRequest._id });
    await QuestionGenRequest.findByIdAndDelete(genRequest._id);
    console.log('  Cleaned up temporary test questions and request.');

    console.log('\n===============================================================');
    console.log(`   Backend Persistence Verification: ${passedTests}/${totalTests} Tests Passed`);
    console.log('===============================================================\n');

    await mongoose.connection.close();
    process.exit(passedTests === totalTests ? 0 : 1);
  } catch (err) {
    console.error('Test failed with exception:', err);
    process.exit(1);
  }
}

run();
