const express = require('express');
const router = express.Router();
const { authenticate } = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');
const {
  createUnit,
  listUnits,
  updateUnit,
  deleteUnit,
  createTopic,
  listTopics,
  updateTopic,
  deleteTopic,
  batchCreateUnitsTopics,
} = require('../controllers/units.controller');

router.use(authenticate, authorize('teacher'));

// Units
router.post('/:syllabusId/units', createUnit);
router.get('/:syllabusId/units', listUnits);
router.put('/:syllabusId/units/:unitId', updateUnit);
router.delete('/:syllabusId/units/:unitId', deleteUnit);

// Batch create (used after extraction approval)
router.post('/:syllabusId/units/batch', batchCreateUnitsTopics);

// Topics
router.post('/:syllabusId/units/:unitId/topics', createTopic);
router.get('/:syllabusId/units/:unitId/topics', listTopics);
router.put('/:syllabusId/units/:unitId/topics/:topicId', updateTopic);
router.delete('/:syllabusId/units/:unitId/topics/:topicId', deleteTopic);

module.exports = router;
