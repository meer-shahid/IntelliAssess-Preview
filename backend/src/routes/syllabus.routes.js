const express = require('express');
const router = express.Router();
const { authenticate } = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');
const {
  createSyllabus,
  listSyllabi,
  getSyllabus,
  updateSyllabus,
  deleteSyllabus,
  verifySyllabus,
  getContentSegments,
} = require('../controllers/syllabus.controller');

router.use(authenticate, authorize('teacher'));

router.post('/', createSyllabus);
router.get('/', listSyllabi);
router.get('/:id', getSyllabus);
router.patch('/:id', updateSyllabus);
router.delete('/:id', deleteSyllabus);
router.post('/:id/verify', verifySyllabus);
router.get('/:id/segments', getContentSegments);

module.exports = router;
