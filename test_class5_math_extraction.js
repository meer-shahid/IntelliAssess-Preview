/**
 * Verification Script: Test Algorithm 1 Syllabus Extraction with Karnataka Class 5 Math PDF
 */
const axios = require('axios');
const FormData = require('form-data');
const fs = require('fs');
const mongoose = require('mongoose');
const dns = require('dns');

try {
  dns.setServers(['8.8.8.8', '1.1.1.1']);
} catch (e) {}

const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:5000';
const PDF_PATH = process.env.PDF_PATH || 'D:\\Major Project\\Sources\\class 5.pdf';
const MONGODB_URI = process.env.MONGODB_URI || '';

const EXPECTED_CHAPTERS = [
  '5-digit numbers',
  'Addition',
  'Subtraction',
  'Factors and multiples',
  'Fractions',
  'Angles',
  'Circles',
  'Length',
  'Perimeter and Area',
  'Data Handling',
];

async function runTest() {
  const existingSyllabusId = process.argv[2] || null;
  console.log('================================================================');
  console.log('   Algorithm 1: Karnataka Class 5 Mathematics Extraction Test');
  console.log('================================================================\n');

  if (!fs.existsSync(PDF_PATH)) {
    console.error(`ERROR: PDF not found at ${PDF_PATH}`);
    process.exit(1);
  }

  const fileStats = fs.statSync(PDF_PATH);
  console.log(`Document: ${PDF_PATH}`);
  console.log(`Size: ${(fileStats.size / 1024 / 1024).toFixed(2)} MB\n`);

  // Step 1: Login
  console.log('Step 1: Logging in as teacher...');
  const loginRes = await axios.post(`${BACKEND_URL}/api/auth/login`, {
    email: 'teacher1@intelliassess.com',
    password: 'Teacher@123456',
  });
  const token = loginRes.data.data.token;
  console.log('   Login successful. JWT token acquired.\n');

  const authHeaders = { Authorization: `Bearer ${token}` };

  let syllabusId = existingSyllabusId;

  if (!syllabusId) {
    // Step 2: Create Syllabus Record
    console.log('Step 2: Creating Class 5 Mathematics syllabus record...');
    const sylRes = await axios.post(
      `${BACKEND_URL}/api/syllabus`,
      {
        title: 'Class 5 Mathematics (Karnataka State)',
        class: 'Class 5',
        subject: 'Mathematics',
        structureMode: 'upload',
        academicYear: '2026-2027',
      },
      { headers: authHeaders }
    );

    syllabusId = sylRes.data.data.syllabus._id;
    console.log(`   Syllabus created with ID: ${syllabusId}\n`);

    // Step 3: Upload Document
    console.log('Step 3: Uploading textbook PDF to /api/upload/syllabus...');
    const form = new FormData();
    form.append('file', fs.createReadStream(PDF_PATH));
    form.append('syllabusId', syllabusId);

    const uploadRes = await axios.post(`${BACKEND_URL}/api/upload/syllabus`, form, {
      headers: {
        ...authHeaders,
        ...form.getHeaders(),
      },
      maxContentLength: Infinity,
      maxBodyLength: Infinity,
    });

    const jobId = uploadRes.data.data.jobId;
    console.log(`   Upload accepted (Status 202). Extraction Job ID: ${jobId}\n`);

    // Step 4: Poll Extraction Job
    console.log('Step 4: Polling background extraction job status...');
    let jobStatus = null;
    let attempts = 0;
    const maxAttempts = 60; // Up to 3 minutes for 160-page PDF

    while (attempts < maxAttempts) {
      attempts++;
      await new Promise((r) => setTimeout(r, 2500));

      const statusRes = await axios.get(
        `${BACKEND_URL}/api/upload/status/${jobId}`,
        { headers: authHeaders }
      );
      jobStatus = statusRes.data.data.job;
      const progress = jobStatus.progress || {};
      console.log(
        `   [Poll ${attempts}] Status: ${jobStatus.status} | Step: ${progress.currentStep} | Progress: ${progress.percentComplete || 0}% | Processed: ${progress.processedPages || 0}/${progress.totalPages || 0} pages`
      );

      if (jobStatus.status === 'completed' || jobStatus.status === 'failed') {
        break;
      }
    }

    if (jobStatus.status !== 'completed') {
      console.error(`\nExtraction failed or timed out: ${jobStatus.errorMessage || 'Timeout'}`);
      process.exit(1);
    }

    console.log('\n   Extraction completed successfully!\n');
  } else {
    console.log(`   Using existing completed syllabus ID: ${syllabusId}\n`);
  }

  // Step 5: Fetch Full Syllabus Details via API
  console.log('Step 5: Fetching syllabus details and unit hierarchy from API...');
  const detailRes = await axios.get(`${BACKEND_URL}/api/syllabus/${syllabusId}`, {
    headers: authHeaders,
  });

  const syllabus = detailRes.data.data.syllabus;
  const units = detailRes.data.data.units || [];

  console.log(`   Status: ${syllabus.status}`);
  console.log(`   Confidence: ${syllabus.extractionSummary?.confidence}`);
  console.log(`   Requires Review: ${syllabus.extractionSummary?.requiresReview}`);
  console.log(`   Total Pages: ${syllabus.extractionSummary?.totalPages}`);
  console.log(`   Segments Created: ${syllabus.extractionSummary?.segmentCount}`);
  console.log(`   Total Units Extracted: ${units.length}\n`);

  // Step 6: Verify MongoDB Persistence Directly
  console.log('Step 6: Verifying MongoDB persistent storage...');
  await mongoose.connect(MONGODB_URI);
  const db = mongoose.connection.db;

  const dbUnits = await db
    .collection('units')
    .find({ syllabusId: new mongoose.Types.ObjectId(syllabusId) })
    .sort({ order: 1 })
    .toArray();

  const dbTopics = await db
    .collection('topics')
    .find({ syllabusId: new mongoose.Types.ObjectId(syllabusId) })
    .sort({ order: 1 })
    .toArray();

  const dbSegments = await db
    .collection('contentsegments')
    .find({ syllabusId: new mongoose.Types.ObjectId(syllabusId) })
    .toArray();

  console.log(`   MongoDB units count: ${dbUnits.length}`);
  console.log(`   MongoDB topics count: ${dbTopics.length}`);
  console.log(`   MongoDB content segments count: ${dbSegments.length}\n`);

  // Step 7: Check Extracted Chapters against Expected
  console.log('Step 7: Validating Extracted Chapters against Curriculum Requirements:');
  console.log('----------------------------------------------------------------');

  let allExpectedFound = true;
  EXPECTED_CHAPTERS.forEach((expectedTitle, idx) => {
    const matchedUnit = units.find(
      (u) =>
        u.name.toLowerCase().includes(expectedTitle.toLowerCase()) ||
        expectedTitle.toLowerCase().includes(u.name.toLowerCase())
    );

    if (matchedUnit) {
      const topicNames = (matchedUnit.topics || []).map((t) => t.name).slice(0, 3);
      console.log(
        `   [PASS] Chapter ${idx + 1}: "${matchedUnit.name}" (Order: ${matchedUnit.order}, Topics: ${matchedUnit.topics?.length || 0})`
      );
      if (topicNames.length > 0) {
        console.log(`          Subtopics: ${topicNames.join(' | ')}`);
      }
    } else {
      console.log(`   [FAIL] Chapter ${idx + 1}: "${expectedTitle}" NOT FOUND`);
      allExpectedFound = false;
    }
  });

  // Check for generic topics
  const hasGenericUnits = units.some(
    (u) =>
      u.name.includes('Core Curriculum Concepts') ||
      u.name.includes('Comprehensive syllabus')
  );
  const hasGenericTopics = dbTopics.some(
    (t) =>
      t.name.includes('Foundational Principles') ||
      t.name.includes('Applied Concepts')
  );

  console.log('\nStep 8: Checking for Generic Fallback Absence:');
  console.log(
    `   Generic "Core Curriculum Concepts" unit present: ${hasGenericUnits ? 'YES (FAIL)' : 'NO (PASS)'}`
  );
  console.log(
    `   Generic "Foundational Principles" topic present: ${hasGenericTopics ? 'YES (FAIL)' : 'NO (PASS)'}`
  );

  // Check Source Traceability
  console.log('\nStep 9: Checking Page Reference & Source Traceability:');
  const sampleSegment = dbSegments[0];
  if (sampleSegment) {
    console.log(`   Sample segment unit: "${sampleSegment.unitName}"`);
    console.log(`   Sample segment topic: "${sampleSegment.topicName}"`);
    console.log(`   Sample segment page: ${sampleSegment.pageNumber}`);
    console.log(`   Sample segment document: "${sampleSegment.sourceDocument}"`);
    console.log(`   Sample segment text: "${sampleSegment.text.slice(0, 80)}..."`);
  }

  await mongoose.disconnect();

  console.log('\n================================================================');
  if (allExpectedFound && !hasGenericUnits && !hasGenericTopics) {
    console.log('   RESULT: ALGORITHM 1 VERIFICATION PASSED SUCCESSFULLY!   ');
  } else {
    console.log('   RESULT: ALGORITHM 1 VERIFICATION FAILED.               ');
  }
  console.log('================================================================\n');
}

runTest().catch((err) => {
  console.error('Test execution error:', err.response?.data || err.message);
  process.exit(1);
});
