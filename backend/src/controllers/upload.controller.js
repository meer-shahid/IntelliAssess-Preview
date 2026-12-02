const path = require('path');
const fs = require('fs');
const multer = require('multer');
const axios = require('axios');
const FormData = require('form-data');
const Syllabus = require('../models/Syllabus');
const ExtractionJob = require('../models/ExtractionJob');
const ContentSegment = require('../models/ContentSegment');
const { createError } = require('../middleware/errorHandler');
const env = require('../config/env');
const { getStorageProvider } = require('../services/storage.service');

/* ── Storage abstraction: temp disk storage with size limit ─────────── */
const storageProvider = getStorageProvider();
const uploadDir = storageProvider.getDestinationDir ? storageProvider.getDestinationDir() : (env.UPLOAD_DIR || path.join(__dirname, '..', '..', 'uploads'));

const MAX_SIZE_BYTES = (env.MAX_UPLOAD_SIZE_MB || 100) * 1024 * 1024;

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => {
    const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    const ext = path.extname(file.originalname);
    cb(null, `syllabus-${unique}${ext}`);
  },
});

const ALLOWED_MIME_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/msword',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
];

const fileFilter = (_req, file, cb) => {
  if (ALLOWED_MIME_TYPES.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(
      createError(
        415,
        `Unsupported file type: ${file.mimetype}. Allowed: PDF, DOCX, PPTX, TXT.`
      ),
      false
    );
  }
};

const uploadMiddleware = multer({
  storage,
  fileFilter,
  limits: { fileSize: MAX_SIZE_BYTES },
}).single('file');

/* ── Controllers ─────────────────────────────────────────── */

/**
 * POST /api/upload/syllabus
 * Accept a file upload, create an ExtractionJob, then trigger AI service.
 */
const uploadSyllabus = async (req, res, next) => {
  // Run multer first
  uploadMiddleware(req, res, async (multerErr) => {
    if (multerErr) {
      if (multerErr.code === 'LIMIT_FILE_SIZE') {
        return next(
          createError(413, `File too large. Maximum allowed size is ${env.MAX_UPLOAD_SIZE_MB || 100} MB.`)
        );
      }
      return next(multerErr);
    }

    if (!req.file) {
      return next(createError(400, 'No file uploaded.'));
    }

    const { syllabusId } = req.body;
    if (!syllabusId) {
      fs.unlinkSync(req.file.path);
      return next(createError(400, 'syllabusId is required in request body.'));
    }

    try {
      const syllabus = await Syllabus.findOne({
        _id: syllabusId,
        teacherId: req.user._id,
      });
      if (!syllabus) {
        fs.unlinkSync(req.file.path);
        return next(createError(404, 'Syllabus not found.'));
      }

      // Create extraction job record
      const job = await ExtractionJob.create({
        syllabusId: syllabus._id,
        teacherId: req.user._id,
        status: 'uploaded',
        filePath: req.file.path,
        fileName: req.file.originalname,
        mimeType: req.file.mimetype,
        fileSizeBytes: req.file.size,
      });

      // Update syllabus with file metadata and job reference
      await Syllabus.findByIdAndUpdate(syllabus._id, {
        status: 'processing',
        extractionJobId: job._id,
        uploadedFile: {
          originalName: req.file.originalname,
          mimeType: req.file.mimetype,
          sizeBytes: req.file.size,
          storedPath: req.file.path,
        },
      });

      // Trigger AI service asynchronously — don't await
      triggerExtraction(job._id.toString(), syllabus._id.toString(), req.file.path, req.file.mimetype, req.user._id.toString()).catch(err => {
        console.error(`Extraction trigger failed for job ${job._id}: ${err.message}`);
      });

      res.status(202).json({
        success: true,
        message: 'File uploaded successfully. Extraction started.',
        data: {
          jobId: job._id,
          fileName: req.file.originalname,
          fileSizeBytes: req.file.size,
          status: 'processing',
        },
      });
    } catch (err) {
      // Cleanup uploaded file on error
      if (req.file?.path && fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }
      next(err);
    }
  });
};

/**
 * Trigger AI service extraction job.
 * This runs in background — errors are logged not thrown.
 */
async function triggerExtraction(jobId, syllabusId, filePath, mimeType, teacherId) {
  try {
    const form = new FormData();
    form.append('file', fs.createReadStream(filePath));
    form.append('job_id', jobId);
    form.append('syllabus_id', syllabusId);
    form.append('teacher_id', teacherId);
    form.append('mime_type', mimeType);

    await axios.post(
      `${env.AI_SERVICE_URL}/syllabus/extract`,
      form,
      {
        headers: form.getHeaders(),
        timeout: 300000, // 5 minute timeout for large files
        maxContentLength: Infinity,
        maxBodyLength: Infinity,
      }
    );
  } catch (err) {
    console.error(`AI extraction request failed: ${err.message}`);
    // Mark job as failed in DB
    await ExtractionJob.findByIdAndUpdate(jobId, {
      status: 'failed',
      errorMessage: `AI service error: ${err.message}`,
      completedAt: new Date(),
    });
    await Syllabus.findByIdAndUpdate(syllabusId, { status: 'draft' });
  }
}

/**
 * GET /api/upload/status/:jobId
 * Poll extraction job status.
 */
const getExtractionStatus = async (req, res, next) => {
  try {
    const job = await ExtractionJob.findOne({
      _id: req.params.jobId,
      teacherId: req.user._id,
    }).lean();

    if (!job) return next(createError(404, 'Extraction job not found.'));

    res.json({ success: true, data: { job } });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/upload/unit-material
 * Upload a learning material for a specific unit.
 */
const uploadUnitMaterial = async (req, res, next) => {
  uploadMiddleware(req, res, async (multerErr) => {
    if (multerErr) {
      if (multerErr.code === 'LIMIT_FILE_SIZE') {
        return next(createError(413, `File too large. Max ${env.MAX_UPLOAD_SIZE_MB || 100} MB.`));
      }
      return next(multerErr);
    }
    if (!req.file) return next(createError(400, 'No file uploaded.'));

    const { unitId } = req.body;
    if (!unitId) {
      fs.unlinkSync(req.file.path);
      return next(createError(400, 'unitId is required.'));
    }

    try {
      const Unit = require('../models/Unit');
      const unit = await Unit.findOneAndUpdate(
        { _id: unitId, teacherId: req.user._id },
        {
          materialFile: {
            originalName: req.file.originalname,
            mimeType: req.file.mimetype,
            sizeBytes: req.file.size,
            storedPath: req.file.path,
          },
        },
        { new: true }
      );
      if (!unit) {
        fs.unlinkSync(req.file.path);
        return next(createError(404, 'Unit not found.'));
      }
      res.json({ success: true, message: 'Unit material uploaded.', data: { unit } });
    } catch (err) {
      if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      next(err);
    }
  });
};

module.exports = { uploadSyllabus, getExtractionStatus, uploadUnitMaterial };
