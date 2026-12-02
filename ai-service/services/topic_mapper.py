"""
Topic Mapper — Algorithm 1, Step 2.

Takes extracted text chunks and uses the LLM to identify:
- Unit names
- Topics and subtopics
- Learning objectives

This is AI-assisted mapping, not pure rule-based parsing.
"""

import json
import logging
from typing import List, Dict, Any, Optional
from config.llm_provider import get_llm_provider
from config.settings import settings

logger = logging.getLogger(__name__)


TOPIC_MAPPING_SYSTEM_PROMPT = """You are an expert curriculum analyst specialising in identifying and 
structuring educational content from syllabus documents.

Your task is to analyse the provided extracted text and identify the curriculum structure:
- Units (major topic groupings, chapters, or modules)
- Topics (key content areas within each unit)
- Subtopics (specific details within topics)
- Learning objectives (what students should know/be able to do)

Return ONLY a valid JSON object with no additional text."""


def _build_mapping_prompt(class_name: str, subject: str, text_sample: str) -> str:
    return f"""Analyse the following syllabus content for Class/Grade: {class_name}, Subject: {subject}.

Extract and structure the curriculum into units, topics, subtopics, and learning objectives.

SYLLABUS CONTENT:
{text_sample}

Return a JSON object with EXACTLY this structure:
{{
  "units": [
    {{
      "name": "Unit name exactly as it appears or inferred",
      "description": "brief description",
      "learning_objectives": ["objective 1", "objective 2"],
      "topics": [
        {{
          "name": "Topic name",
          "description": "brief description",
          "learning_objectives": ["objective"],
          "subtopics": [
            {{
              "name": "Subtopic name",
              "description": "brief description"
            }}
          ]
        }}
      ]
    }}
  ]
}}

Rules:
- Use actual unit/topic names from the document, not generic labels.
- Include all identifiable units. If unclear, make reasonable inferences.
- Do not invent content that is not present or implied in the text.
- Return only the JSON object, no explanation text."""


async def map_topics_from_chunks(
    chunks: list,
    class_name: str,
    subject: str,
    max_chunks_for_mapping: int = 15,
    chapters_result: Any = None,
) -> Dict[str, Any]:
    """
    Extract syllabus structure (units, topics, learning objectives).
    
    1. If chapters_result contains reliably detected chapters (from TOC or body headings),
       use them directly — guaranteeing actual chapter names and page references.
    2. Otherwise, fall back to LLM-assisted extraction from text chunks.
    3. If all methods fail, return an empty structure with _requires_teacher_review: True.
       NEVER invent generic placeholder units.
    """
    # ── Stage 1: Document chapter extraction (TOC / Headings) ──
    if chapters_result and getattr(chapters_result, "chapters", None) and len(chapters_result.chapters) >= 1:
        conf_score = getattr(chapters_result, "confidence_score", 0.90)
        logger.info(
            f"Using {len(chapters_result.chapters)} chapters detected via "
            f"{chapters_result.detection_method} (confidence: {chapters_result.confidence_level}, score: {conf_score})"
        )
        units = []
        for ch in chapters_result.chapters:
            desc = ch.title
            if ch.book_page_start and ch.book_page_end:
                desc = f"{ch.title} (Pages {ch.book_page_start}-{ch.book_page_end})"

            units.append({
                "name": ch.title,
                "unit_number": ch.chapter_number,
                "part": ch.part,
                "description": desc,
                "learning_objectives": ch.learning_objectives,
                "pdf_page_start": ch.pdf_page_start,
                "pdf_page_end": ch.pdf_page_end,
                "boundary_type": getattr(ch, "boundary_type", "explicit"),
                "book_page_start": ch.book_page_start,
                "book_page_end": ch.book_page_end,
                "topics": ch.topics,
                "subsections": getattr(ch, "subsections", []),
            })

        return {
            "units": units,
            "_confidence": chapters_result.confidence_level,
            "_confidence_score": conf_score,
            "_detection_method": chapters_result.detection_method,
            "_requires_teacher_review": chapters_result.requires_review,
        }

    # ── Stage 2: LLM-assisted extraction from text sample ─────
    logger.info("Attempting LLM-assisted topic mapping from text chunks …")
    sample_chunks = chunks[:max_chunks_for_mapping]
    combined_text = "\n\n---\n\n".join(c.text for c in sample_chunks)

    if len(combined_text) > 12000:
        combined_text = combined_text[:12000] + "\n\n[... content truncated for analysis ...]"

    provider = get_llm_provider()
    prompt = _build_mapping_prompt(class_name, subject, combined_text)

    last_error = None
    for attempt in range(1, settings.MAX_GENERATION_RETRIES + 1):
        try:
            logger.info(f"Topic mapping attempt {attempt}/{settings.MAX_GENERATION_RETRIES}")
            result = await provider.generate_structured(
                system_prompt=TOPIC_MAPPING_SYSTEM_PROMPT,
                user_prompt=prompt,
                response_schema={"type": "object"},
                temperature=0.3,
                max_tokens=3000,
            )

            if "units" not in result or not isinstance(result["units"], list):
                raise ValueError("Response missing 'units' array")

            valid_units = [u for u in result["units"] if "name" in u and u["name"].strip()]
            if not valid_units:
                raise ValueError("No valid units with non-empty 'name' field")

            result["units"] = valid_units
            result["_confidence"] = "medium"
            result["_detection_method"] = "llm"
            result["_requires_teacher_review"] = False
            logger.info(f"LLM topic mapping succeeded: {len(valid_units)} units identified.")
            return result

        except Exception as e:
            last_error = e
            logger.warning(f"Topic mapping attempt {attempt} failed: {e}")

    # ── Stage 3: Extraction failed — do not invent generic units ─
    logger.error(f"Topic mapping could not detect chapters: {last_error}")
    return {
        "units": [],
        "_mapping_failed": True,
        "_requires_teacher_review": True,
        "_confidence": "low",
        "_error": "No chapter or unit structure could be reliably detected from document. Please review and define units manually.",
    }


async def assign_chunks_to_topics(
    chunks: list,
    structure: Dict[str, Any],
) -> list:
    """
    Assign chunks to units and topics:
    1. If units contain PDF page ranges (pdf_page_start, pdf_page_end),
       use the chunk's page_number for exact unit attribution.
    2. Within the assigned unit, match best topic via keyword overlap.
    3. Fallback to global keyword matching if page ranges are not available.
    """
    units = structure.get("units", [])
    if not units:
        annotated = []
        for chunk in chunks:
            annotated.append({
                "text": chunk.text,
                "chunk_index": chunk.chunk_index,
                "source_document": chunk.source_document,
                "page_number": chunk.page_number,
                "page_end": chunk.page_end,
                "word_count": chunk.word_count,
                "unit_name": None,
                "topic_name": None,
                "subtopic_name": None,
                "learning_objective": None,
            })
        return annotated

    # Build page-range index for units
    page_range_units = []
    for unit in units:
        p_start = unit.get("pdf_page_start")
        p_end = unit.get("pdf_page_end")
        if p_start is not None and p_end is not None:
            page_range_units.append((p_start, p_end, unit))

    # Build keyword indices
    unit_keywords: Dict[str, str] = {}
    topic_keywords_by_unit: Dict[str, Dict[str, str]] = {}
    global_topic_keywords: Dict[str, tuple] = {}

    for unit in units:
        u_name = unit.get("name", "")
        topic_keywords_by_unit[u_name] = {}
        for word in u_name.lower().split():
            if len(word) > 3:
                unit_keywords[word] = u_name

        for topic in unit.get("topics", []):
            t_name = topic.get("name", "")
            for word in t_name.lower().split():
                if len(word) > 3:
                    topic_keywords_by_unit[u_name][word] = t_name
                    global_topic_keywords[word] = (u_name, t_name)

    annotated = []
    for chunk in chunks:
        chunk_words = set(chunk.text.lower().split())
        best_unit = None
        best_topic = None

        # 1. Page range matching (preferred)
        chunk_page = chunk.page_number
        if chunk_page is not None and page_range_units:
            for p_start, p_end, unit in page_range_units:
                if p_start <= chunk_page <= p_end:
                    best_unit = unit.get("name")
                    # Match subtopic within this unit
                    u_topics = topic_keywords_by_unit.get(best_unit, {})
                    best_t_count = 0
                    for word in chunk_words:
                        if word in u_topics:
                            t = u_topics[word]
                            best_topic = t
                            break
                    if not best_topic and unit.get("topics"):
                        best_topic = unit["topics"][0].get("name")
                    break

        # 2. Fallback to keyword matching only if not matched by page and threshold is met
        if not best_unit:
            topic_hits: Dict[tuple, int] = {}
            for word in chunk_words:
                if word in global_topic_keywords:
                    key = global_topic_keywords[word]
                    topic_hits[key] = topic_hits.get(key, 0) + 1

            if topic_hits and max(topic_hits.values()) >= 2:
                best_key = max(topic_hits, key=topic_hits.get)
                best_unit, best_topic = best_key
            else:
                unit_hits: Dict[str, int] = {}
                for word in chunk_words:
                    if word in unit_keywords:
                        u = unit_keywords[word]
                        unit_hits[u] = unit_hits.get(u, 0) + 1
                if unit_hits and max(unit_hits.values()) >= 3:
                    best_unit = max(unit_hits, key=unit_hits.get)

        annotated.append({
            "text": chunk.text,
            "chunk_index": chunk.chunk_index,
            "source_document": chunk.source_document,
            "page_number": chunk.page_number,
            "page_end": chunk.page_end,
            "word_count": chunk.word_count,
            "unit_name": best_unit,
            "topic_name": best_topic,
            "subtopic_name": None,
            "learning_objective": None,
        })

    return annotated
