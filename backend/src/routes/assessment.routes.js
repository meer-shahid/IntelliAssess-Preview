const express = require('express');
const router = express.Router();
const { authenticate } = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');
const {
  generateQuestions,
  getGeneratedQuestions,
  listGenRequests,
  getGenRequest,
  editQuestion,
  deleteQuestion,
  regenerateQuestion,
  regenerateSection,
  saveDraft,
} = require('../controllers/assessment.controller');

router.use(authenticate, authorize('teacher'));

// Generation requests
router.post('/generate', generateQuestions);
router.get('/', listGenRequests);
router.get('/:requestId', getGenRequest);
router.get('/:requestId/questions', getGeneratedQuestions);
router.post('/:requestId/regenerate-section', regenerateSection);
router.post('/:requestId/save-draft', saveDraft);

// Individual question operations
router.patch('/questions/:questionId', editQuestion);
router.delete('/questions/:questionId', deleteQuestion);
router.post('/questions/:questionId/regenerate', regenerateQuestion);

module.exports = router;
