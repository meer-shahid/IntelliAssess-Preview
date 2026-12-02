"""
Question Generation Router — Algorithm 2.

POST /generate/questions           — generate a full question set
POST /generate/regenerate-question — regenerate a single question
"""

import logging
from fastapi import APIRouter, HTTPException
from schemas.generation_schemas import (
    GenerationRequest,
    GenerationResponse,
    GeneratedQuestion,
    RegenerateQuestionRequest,
    RegenerateQuestionResponse,
)
from services.question_generator import generate_questions, regenerate_single_question

logger = logging.getLogger(__name__)
router = APIRouter()


@router.post("/questions", response_model=GenerationResponse)
async def generate_questions_endpoint(request: GenerationRequest):
    """
    Generate a full question set from syllabus content.
    Validates the response schema and retries on failure.
    """
    if not request.content_segments:
        raise HTTPException(
            status_code=400,
            detail="No content segments provided. Upload and process a syllabus first.",
        )

    try:
        result = await generate_questions(
            gen_request_id=request.gen_request_id,
            class_name=request.class_name,
            subject=request.subject,
            difficulty=request.difficulty,
            difficulty_distribution=request.difficulty_distribution,
            sections=[s.model_dump() for s in request.sections],
            units=[u.model_dump() for u in request.units],
            topics=[t.model_dump() for t in request.topics],
            content_segments=[s.model_dump() for s in request.content_segments],
        )
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    except Exception as e:
        logger.error(f"Generation error: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Generation failed: {str(e)}")

    raw_questions = result.get("questions", [])
    warnings = result.get("_generation_warnings", [])

    # Parse into schema
    questions_out = []
    for q in raw_questions:
        try:
            questions_out.append(GeneratedQuestion(
                question_ref=q.get("question_ref", ""),
                question_text=q.get("question_text", ""),
                question_type=q.get("question_type", ""),
                unit_name=q.get("unit_name"),
                topic_name=q.get("topic_name"),
                learning_objective=q.get("learning_objective"),
                difficulty=q.get("difficulty", "medium"),
                marks=float(q.get("marks", 1)),
                options=q.get("options", []),
                correct_answer=q.get("correct_answer"),
                answer_guidance=q.get("answer_guidance"),
                explanation=q.get("explanation"),
                source_document=q.get("source_document"),
                source_page_number=q.get("source_page_number"),
            ))
        except Exception as parse_err:
            logger.warning(f"Skipping malformed question: {parse_err}")
            warnings.append(f"Skipped malformed question: {parse_err}")

    if not questions_out:
        raise HTTPException(
            status_code=422,
            detail="No valid questions could be parsed from the AI response.",
        )

    return GenerationResponse(
        gen_request_id=request.gen_request_id,
        questions=questions_out,
        total_generated=len(questions_out),
        generation_notes=result.get("generation_notes"),
        warnings=warnings,
    )


@router.post("/regenerate-question", response_model=RegenerateQuestionResponse)
async def regenerate_question_endpoint(request: RegenerateQuestionRequest):
    """
    Regenerate a single question on the same topic with different content.
    """
    if not request.content_segments:
        raise HTTPException(status_code=400, detail="No content segments provided.")

    try:
        result = await regenerate_single_question(
            question_type=request.question_type,
            class_name=request.class_name,
            subject=request.subject,
            unit_name=request.unit_name,
            topic_name=request.topic_name,
            difficulty=request.difficulty,
            marks=request.marks,
            content_segments=[s.model_dump() for s in request.content_segments],
            existing_question_text=request.existing_question_text,
        )
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    except Exception as e:
        logger.error(f"Regeneration error: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Regeneration failed: {str(e)}")

    raw_q = result.get("question", {})
    try:
        question_out = GeneratedQuestion(
            question_ref=raw_q.get("question_ref", "REGEN"),
            question_text=raw_q.get("question_text", ""),
            question_type=raw_q.get("question_type", request.question_type),
            unit_name=raw_q.get("unit_name"),
            topic_name=raw_q.get("topic_name"),
            learning_objective=raw_q.get("learning_objective"),
            difficulty=raw_q.get("difficulty", request.difficulty),
            marks=float(raw_q.get("marks", request.marks)),
            options=raw_q.get("options", []),
            correct_answer=raw_q.get("correct_answer"),
            answer_guidance=raw_q.get("answer_guidance"),
            explanation=raw_q.get("explanation"),
            source_document=raw_q.get("source_document"),
            source_page_number=raw_q.get("source_page_number"),
        )
    except Exception as e:
        raise HTTPException(status_code=422, detail=f"Could not parse regenerated question: {e}")

    return RegenerateQuestionResponse(question=question_out)
