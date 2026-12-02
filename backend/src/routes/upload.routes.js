const express = require('express');
const router = express.Router();
const { authenticate } = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');
const { uploadSyllabus, getExtractionStatus, uploadUnitMaterial } = require('../controllers/upload.controller');

router.use(authenticate, authorize('teacher'));

// Upload full syllabus document
router.post('/syllabus', uploadSyllabus);

// Upload unit-specific learning material
router.post('/unit-material', uploadUnitMaterial);

// Poll extraction job status
router.get('/status/:jobId', getExtractionStatus);

module.exports = router;
