"""
Syllabus Extraction Router — Algorithm 1.

POST /syllabus/extract  — accepts a multipart file and triggers extraction
GET  /syllabus/status/{job_id} — returns job status from MongoDB
"""

import asyncio
import logging
import os
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, UploadFile, File, Form, HTTPException, BackgroundTasks
from motor.motor_asyncio import AsyncIOMotorClient
from bson import ObjectId

from config.settings import settings
from services.document_extractor import extract_document, chunk_pages, extract_chapter_headings
from services.topic_mapper import map_topics_from_chunks, assign_chunks_to_topics

logger = logging.getLogger(__name__)
router = APIRouter()


# ── MongoDB connection ────────────────────────────────────────

def get_db():
    """Return async MongoDB database handle."""
    if not settings.MONGODB_URI:
        raise HTTPException(status_code=500, detail="MONGODB_URI not configured in AI service.")
    client = AsyncIOMotorClient(settings.MONGODB_URI)
    return client.get_default_database()


# ── Helpers ───────────────────────────────────────────────────

async def _update_job(db, job_id: str, updates: dict):
    """Atomically update an ExtractionJob document."""
    try:
        await db.extractionjobs.update_one(
            {"_id": ObjectId(job_id)},
            {"$set": updates},
        )
    except Exception as e:
        logger.error(f"Failed to update job {job_id}: {e}")


# ── Background extraction task ────────────────────────────────

async def _run_extraction(
    job_id: str,
    syllabus_id: str,
    teacher_id: str,
    file_path: str,
    file_name: str,
    mime_type: str,
):
    """
    Full extraction pipeline (runs in background).
    1. Extract text from document
    2. Chunk text
    3. AI topic mapping
    4. Annotate chunks with unit/topic
    5. Save ContentSegments to MongoDB
    6. Update job status
    """
    db = get_db()

    try:
        # ── Step 1: Mark as processing ────────────────────────
        await _update_job(db, job_id, {
            "status": "processing",
            "startedAt": datetime.utcnow(),
            "progress.currentStep": "extracting_text",
            "progress.percentComplete": 5,
        })

        # ── Step 2: Extract text ──────────────────────────────
        logger.info(f"[Job {job_id}] Extracting text from {file_name}")
        extraction_result = extract_document(file_path, file_name, mime_type)

        if not extraction_result.pages:
            raise ValueError(
                f"No text could be extracted. Errors: {'; '.join(extraction_result.errors[:3])}"
            )

        await _update_job(db, job_id, {
            "progress.totalPages": extraction_result.total_pages,
            "progress.processedPages": extraction_result.processed_pages,
            "progress.currentStep": "chunking",
            "progress.percentComplete": 30,
            "qualityReport.totalPages": extraction_result.total_pages,
            "qualityReport.processedPages": extraction_result.processed_pages,
            "qualityReport.failedPages": extraction_result.failed_pages,
            "qualityReport.ocrUsed": extraction_result.ocr_used,
            "qualityReport.ocrPages": extraction_result.ocr_pages,
            "qualityReport.warnings": extraction_result.warnings[:20],
            "qualityReport.errors": extraction_result.errors[:10],
        })

        # ── Step 3: Chunk text ────────────────────────────────
        logger.info(f"[Job {job_id}] Chunking text")
        chunks = chunk_pages(extraction_result.pages)

        # ── Step 3b: Extract chapter structure & headings ─────
        logger.info(f"[Job {job_id}] Extracting chapter headings and structure")
        chapter_headings_res = extract_chapter_headings(extraction_result.pages, file_path=file_path)

        await _update_job(db, job_id, {
            "progress.currentStep": "mapping_topics",
            "progress.percentComplete": 50,
        })

        # ── Step 4: Get syllabus metadata for AI mapping ──────
        syllabus = await db.syllabuses.find_one({"_id": ObjectId(syllabus_id)})
        class_name = syllabus.get("class", "Unknown") if syllabus else "Unknown"
        subject = syllabus.get("subject", "Unknown") if syllabus else "Unknown"

        # ── Step 5: AI topic mapping ──────────────────────────
        logger.info(f"[Job {job_id}] Running topic mapping")
        structure = await map_topics_from_chunks(
            chunks,
            class_name,
            subject,
            chapters_result=chapter_headings_res,
        )

        mapping_confidence = structure.get("_confidence", "medium")
        requires_review = structure.get("_requires_teacher_review", False)

        await _update_job(db, job_id, {
            "progress.currentStep": "annotating_chunks",
            "progress.percentComplete": 70,
            "extractedStructure": structure,
            "qualityReport.confidence": mapping_confidence,
            "qualityReport.requiresReview": requires_review,
        })

        # ── Step 5b: Persist extracted units & topics to MongoDB ─
        units_data = structure.get("units", [])
        unit_map = {}
        topic_map = {}

        # Clear any prior units/topics for this syllabus
        await db.units.delete_many({"syllabusId": ObjectId(syllabus_id)})
        await db.topics.delete_many({"syllabusId": ObjectId(syllabus_id)})

        for u_idx, u in enumerate(units_data, 1):
            u_name = u.get("name", f"Unit {u_idx}").strip()
            unit_doc = {
                "syllabusId": ObjectId(syllabus_id),
                "teacherId": ObjectId(teacher_id),
                "name": u_name,
                "order": int(u.get("unit_number")) if str(u.get("unit_number", "")).isdigit() else u_idx,
                "part": u.get("part"),
                "learningObjectives": u.get("learning_objectives", []),
                "description": u.get("description"),
                "isExtracted": True,
                "isVerified": False,
                "pageStart": u.get("book_page_start") or u.get("pdf_page_start"),
                "pageEnd": u.get("book_page_end") or u.get("pdf_page_end"),
                "pdfPageStart": u.get("pdf_page_start"),
                "pdfPageEnd": u.get("pdf_page_end"),
                "createdAt": datetime.utcnow(),
                "updatedAt": datetime.utcnow(),
            }
            res_u = await db.units.insert_one(unit_doc)
            unit_id = res_u.inserted_id
            unit_map[u_name.lower()] = unit_id

            for t_idx, t in enumerate(u.get("topics", []), 1):
                t_name = t.get("name", f"Topic {t_idx}").strip()
                topic_doc = {
                    "syllabusId": ObjectId(syllabus_id),
                    "unitId": unit_id,
                    "teacherId": ObjectId(teacher_id),
                    "name": t_name,
                    "order": t_idx,
                    "learningObjectives": t.get("learning_objectives", []),
                    "description": t.get("description"),
                    "isExtracted": True,
                    "isVerified": False,
                    "createdAt": datetime.utcnow(),
                    "updatedAt": datetime.utcnow(),
                }
                res_t = await db.topics.insert_one(topic_doc)
                topic_map[(u_name.lower(), t_name.lower())] = res_t.inserted_id

        # ── Step 6: Annotate chunks with topics ───────────────
        annotated_chunks = await assign_chunks_to_topics(chunks, structure)

        await _update_job(db, job_id, {
            "progress.currentStep": "saving_segments",
            "progress.percentComplete": 80,
        })

        # ── Step 7: Save ContentSegments ──────────────────────
        logger.info(f"[Job {job_id}] Saving {len(annotated_chunks)} content segments")

        # Clear any existing segments for this syllabus
        await db.contentsegments.delete_many({"syllabusId": ObjectId(syllabus_id)})

        segments_to_insert = []
        for chunk in annotated_chunks:
            u_name = chunk.get("unit_name") or (units_data[0].get("name") if units_data else "General")
            t_name = chunk.get("topic_name") or "Overview"
            matched_u_id = unit_map.get(u_name.lower()) if u_name else None
            matched_t_id = topic_map.get((u_name.lower(), t_name.lower())) if u_name and t_name else None

            seg = {
                "syllabusId": ObjectId(syllabus_id),
                "unitId": matched_u_id,
                "topicId": matched_t_id,
                "teacherId": ObjectId(teacher_id),
                "class": class_name,
                "subject": subject,
                "unitName": u_name,
                "topicName": t_name,
                "subtopicName": chunk.get("subtopic_name"),
                "learningObjective": chunk.get("learning_objective"),
                "text": chunk.get("text", ""),
                "wordCount": chunk.get("word_count", 0),
                "sourceDocument": chunk.get("source_document"),
                "pageNumber": chunk.get("page_number"),
                "pageEnd": chunk.get("page_end"),
                "chunkIndex": chunk.get("chunk_index", 0),
                "ocrExtracted": False,
                "confidence": mapping_confidence,
                "createdAt": datetime.utcnow(),
                "updatedAt": datetime.utcnow(),
            }
            segments_to_insert.append(seg)

        if segments_to_insert:
            await db.contentsegments.insert_many(segments_to_insert)

        # ── Step 8: Update syllabus and job status ────────────
        await db.syllabuses.update_one(
            {"_id": ObjectId(syllabus_id)},
            {"$set": {
                "status": "extraction_complete",
                "extractionSummary.totalPages": extraction_result.total_pages,
                "extractionSummary.processedPages": extraction_result.processed_pages,
                "extractionSummary.failedPages": extraction_result.failed_pages,
                "extractionSummary.ocrUsed": extraction_result.ocr_used,
                "extractionSummary.segmentCount": len(segments_to_insert),
                "extractionSummary.confidence": mapping_confidence,
                "extractionSummary.requiresReview": requires_review,
            }}
        )

        await _update_job(db, job_id, {
            "status": "completed",
            "progress.segmentsCreated": len(segments_to_insert),
            "progress.currentStep": "completed",
            "progress.percentComplete": 100,
            "completedAt": datetime.utcnow(),
        })

        logger.info(f"[Job {job_id}] Extraction completed: {len(segments_to_insert)} segments created.")

        # ── Step 9: Cleanup temp file ─────────────────────────
        try:
            if os.path.exists(file_path):
                os.remove(file_path)
                logger.info(f"[Job {job_id}] Temp file removed: {file_path}")
        except Exception as cleanup_err:
            logger.warning(f"[Job {job_id}] Could not remove temp file: {cleanup_err}")

    except Exception as e:
        logger.error(f"[Job {job_id}] Extraction failed: {e}", exc_info=True)
        await _update_job(db, job_id, {
            "status": "failed",
            "errorMessage": str(e)[:500],
            "completedAt": datetime.utcnow(),
            "progress.currentStep": "failed",
        })
        await db.syllabuses.update_one(
            {"_id": ObjectId(syllabus_id)},
            {"$set": {"status": "draft"}}
        )


async def recover_interrupted_jobs():
    """
    Algorithm 1 Recovery:
    Finds jobs in 'uploaded' or 'processing' state when service starts.
    If the temp file exists, resumes extraction.
    If the file is missing, marks job as failed with actionable error.
    """
    if not settings.MONGODB_URI:
        return 0
    recovered_count = 0
    try:
        db = get_db()
        cursor = db.extractionjobs.find({"status": {"$in": ["uploaded", "processing"]}})
        jobs = await cursor.to_list(length=100)
        for job in jobs:
            job_id = str(job["_id"])
            file_path = job.get("filePath")
            if file_path and os.path.exists(file_path):
                logger.info(f"[Recovery] Resuming interrupted extraction job {job_id}")
                asyncio.create_task(
                    _run_extraction(
                        job_id=job_id,
                        syllabus_id=str(job["syllabusId"]),
                        teacher_id=str(job["teacherId"]),
                        file_path=file_path,
                        file_name=job.get("fileName", "document"),
                        mime_type=job.get("mimeType", "application/pdf"),
                    )
                )
                recovered_count += 1
            else:
                logger.warning(f"[Recovery] Marking orphaned job {job_id} as failed")
                await _update_job(db, job_id, {
                    "status": "failed",
                    "errorMessage": "Extraction interrupted by service restart. File not found; please re-upload.",
                    "completedAt": datetime.utcnow(),
                    "progress.currentStep": "failed_restart",
                })
        return recovered_count
    except Exception as e:
        logger.error(f"[Recovery] Error recovering jobs: {e}")
        return 0


# ── Routes ────────────────────────────────────────────────────

@router.post("/extract")
async def extract_syllabus(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    job_id: str = Form(...),
    syllabus_id: str = Form(...),
    teacher_id: str = Form(...),
    mime_type: str = Form(...),
):
    """
    Receive an uploaded syllabus file from the backend.
    Save it to a temp location, then run extraction in the background.
    """
    # Validate file size
    max_bytes = settings.MAX_FILE_SIZE_MB * 1024 * 1024

    # Save to temp file
    import tempfile
    suffix = os.path.splitext(file.filename or "file")[1] or ".bin"
    temp_dir = os.path.join(os.path.dirname(__file__), "..", "data", "temp")
    os.makedirs(temp_dir, exist_ok=True)

    temp_path = os.path.join(temp_dir, f"extract_{job_id}{suffix}")

    try:
        total_bytes = 0
        with open(temp_path, "wb") as f:
            while chunk := await file.read(65536):  # 64KB chunks
                total_bytes += len(chunk)
                if total_bytes > max_bytes:
                    os.remove(temp_path)
                    raise HTTPException(
                        status_code=413,
                        detail=f"File too large. Max {settings.MAX_FILE_SIZE_MB} MB."
                    )
                f.write(chunk)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to save uploaded file: {e}")

    file_name = file.filename or f"document{suffix}"

    # Schedule background extraction
    background_tasks.add_task(
        _run_extraction,
        job_id=job_id,
        syllabus_id=syllabus_id,
        teacher_id=teacher_id,
        file_path=temp_path,
        file_name=file_name,
        mime_type=mime_type,
    )

    return {
        "success": True,
        "message": "Extraction started in background.",
        "job_id": job_id,
    }


@router.get("/status/{job_id}")
async def get_job_status(job_id: str):
    """Return extraction job status from MongoDB."""
    db = get_db()
    try:
        job = await db.extractionjobs.find_one({"_id": ObjectId(job_id)})
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid job ID.")

    if not job:
        raise HTTPException(status_code=404, detail="Job not found.")

    return {
        "job_id": job_id,
        "status": job.get("status"),
        "progress": job.get("progress", {}),
        "quality_report": job.get("qualityReport"),
        "extracted_structure": job.get("extractedStructure"),
        "error_message": job.get("errorMessage"),
        "started_at": job.get("startedAt").isoformat() if job.get("startedAt") else None,
        "completed_at": job.get("completedAt").isoformat() if job.get("completedAt") else None,
    }


@router.post("/recover")
async def trigger_recovery():
    """Manual trigger to recover interrupted extraction jobs."""
    count = await recover_interrupted_jobs()
    return {"success": True, "recovered_jobs": count}
