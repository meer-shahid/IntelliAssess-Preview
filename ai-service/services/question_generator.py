"""
Question Generator — Algorithm 2.

Takes the generation configuration (class, subject, units, topics,
difficulty, sections) plus the retrieved content segments and calls
the LLM to produce structured question JSON.

Validates the response schema strictly and retries on failure.
"""

import json
import logging
import re
from difflib import SequenceMatcher
from typing import List, Dict, Any, Optional, Tuple
from config.llm_provider import get_llm_provider, LLMUnavailableError, LLMResponseError
from config.settings import settings

logger = logging.getLogger(__name__)


# ── Quality, Sanitization & Jargon Cleaning ───────────────────

JARGON_PATTERNS = [
    r"critically evaluate",
    r"boundary conditions?",
    r"underlying mechanisms?",
    r"exogenous factors?",
    r"theoretical frameworks?",
    r"empirical calibrations?",
    r"epistemological",
    r"paradigmatic",
]

PROMPT_LEAK_PATTERNS = [
    r"\(use ONLY this content to generate questions\)",
    r"\(use only this content\.\.\.\)",
    r"\(use only this content to generate questions\):?",
    r"Return a JSON object with exactly this structure:?",
    r"Based on this content:?",
    r"CURRICULUM CONTENT BY UNIT:?",
]


def sanitize_text(text: str) -> str:
    """Strip prompt template leakage and trailing artifacts."""
    if not text:
        return ""
    cleaned = text
    for pattern in PROMPT_LEAK_PATTERNS:
        cleaned = re.sub(pattern, "", cleaned, flags=re.IGNORECASE)
    return cleaned.strip()


def compute_text_similarity(text1: str, text2: str) -> float:
    """
    Computes combined token Jaccard similarity and character sequence ratio.
    Returns a score between 0.0 (completely distinct) and 1.0 (identical).
    """
    if not text1 or not text2:
        return 0.0

    t1_clean = re.sub(r"[^\w\s]", "", text1.lower()).strip()
    t2_clean = re.sub(r"[^\w\s]", "", text2.lower()).strip()

    if not t1_clean or not t2_clean:
        return 0.0
    if t1_clean == t2_clean:
        return 1.0

    tokens1 = set(t1_clean.split())
    tokens2 = set(t2_clean.split())

    intersection = len(tokens1 & tokens2)
    union = len(tokens1 | tokens2)
    jaccard = (intersection / union) if union > 0 else 0.0

    seq_ratio = SequenceMatcher(None, t1_clean, t2_clean).ratio()

    # Blend token overlap and sequence similarity
    return max(jaccard, seq_ratio)


def find_duplicates(questions: List[Dict], threshold: float = 0.80) -> List[Dict[str, Any]]:
    """
    Identifies duplicate or near-duplicate questions in a question list.
    """
    duplicates = []
    n = len(questions)
    for i in range(n):
        for j in range(i + 1, n):
            q1 = questions[i]
            q2 = questions[j]
            t1 = q1.get("question_text", "")
            t2 = q2.get("question_text", "")
            sim = compute_text_similarity(t1, t2)
            if sim >= threshold:
                duplicates.append({
                    "idx_1": i + 1,
                    "idx_2": j + 1,
                    "ref_1": q1.get("question_ref", f"Q{i+1}"),
                    "ref_2": q2.get("question_ref", f"Q{j+1}"),
                    "similarity": round(sim, 3),
                    "text_1": t1,
                    "text_2": t2,
                })
    return duplicates


def distribute_mcq_options(q: Dict, seed: int = 0) -> Dict:
    """
    Ensures MCQ options are not uniformly set to option A.
    Rotates option order deterministically by seed while keeping correct_answer synced.
    """
    if q.get("question_type") != "mcq" or "options" not in q:
        return q

    opts = list(q.get("options", []))
    if len(opts) != 4:
        return q

    corr_key = str(q.get("correct_answer", "A")).strip().upper()
    corr_text = None
    for o in opts:
        if str(o.get("key", "")).strip().upper() == corr_key:
            corr_text = o.get("text")
            break
    if not corr_text:
        corr_text = opts[0].get("text")

    # Rotate options if all are defaulting to A
    target_keys = ["A", "B", "C", "D"]
    offset = seed % 4
    if offset > 0:
        opts = opts[offset:] + opts[:offset]

    new_opts = []
    new_corr_key = "A"
    for i, key in enumerate(target_keys):
        new_opts.append({"key": key, "text": opts[i].get("text", "")})
        if opts[i].get("text") == corr_text:
            new_corr_key = key

    q["options"] = new_opts
    q["correct_answer"] = new_corr_key
    return q


def sanitize_question(q: Dict, class_name: str = "Class 5", idx: int = 0) -> Dict:
    """
    Sanitizes question text, options, answer guidance, and explanations.
    Eliminates prompt template leakage and elementary school inappropriate jargon.
    """
    q = dict(q)
    q["question_text"] = sanitize_text(q.get("question_text", ""))

    # Age-appropriateness: for elementary classes, sanitize jargon
    # Word-boundary match: "class 1" must not match "class 10".
    is_elementary = bool(
        re.search(r"\b(?:class|grade)\s*[1-5]\b", class_name.lower()) or "primary" in class_name.lower()
    )
    if is_elementary:
        for pattern in JARGON_PATTERNS:
            if re.search(pattern, q["question_text"], re.IGNORECASE):
                q["question_text"] = re.sub(pattern, "solve or explain", q["question_text"], flags=re.IGNORECASE)

    # Sanitize MCQ options
    if q.get("question_type") == "mcq" and "options" in q:
        clean_opts = []
        for opt in q["options"]:
            clean_opts.append({
                "key": str(opt.get("key", "")).strip().upper(),
                "text": sanitize_text(str(opt.get("text", "")))
            })
        q["options"] = clean_opts
        if q.get("correct_answer"):
            q["correct_answer"] = str(q["correct_answer"]).strip().upper()
        # Ensure varied correct answer distribution across A, B, C, D
        q = distribute_mcq_options(q, seed=idx)

    if q.get("answer_guidance"):
        q["answer_guidance"] = sanitize_text(str(q["answer_guidance"]))
    if q.get("explanation"):
        q["explanation"] = sanitize_text(str(q["explanation"]))

    return q


def enforce_and_trim_section_counts(questions: List[Dict], sections: List[Dict]) -> List[Dict]:
    """
    Strictly enforce exact section question counts.
    Trims any surplus questions generated per question type to match requested count.
    Also ensures no duplicate questions remain in the trimmed list.
    """
    section_limits = {sec["question_type"]: sec["count"] for sec in sections}
    counts = {qt: 0 for qt in section_limits}
    trimmed = []
    seen_texts = []

    for q in questions:
        qt = q.get("question_type")
        q_text = q.get("question_text", "").strip().lower()

        # Check duplicate with already accepted questions
        is_dup = False
        for prev in seen_texts:
            if compute_text_similarity(q_text, prev) >= 0.85:
                is_dup = True
                break

        if is_dup:
            continue

        if qt in section_limits and counts[qt] < section_limits[qt]:
            trimmed.append(q)
            seen_texts.append(q_text)
            counts[qt] += 1

    return trimmed


# ── System prompt ─────────────────────────────────────────────

GENERATION_SYSTEM_PROMPT = """You are an expert educational assessment designer creating high-quality, 
curriculum-aligned exam questions for school students.

CRITICAL PEDAGOGICAL & QUALITY RULES:
1. CURRICULUM GROUNDING:
   - Generate questions STRICTLY grounded in the provided syllabus content for the specified unit and topic.
   - NEVER mix content across unrelated units (e.g., do not place addition questions under Data Handling).
   - Every question must accurately cite its unit_name, topic_name, source_document, and source_page_number.

2. GRADE-LEVEL & AGE APPROPRIATENESS:
   - For primary / elementary classes (e.g. Class 1 to 5, students aged 6–11):
     * Use simple, direct, grammatically correct language.
     * Focus on concrete numerical calculations, practical word problems, geometric shapes, and clear definitions.
     * NEVER use university-level or academic jargon (e.g. do NOT use "critically evaluate", "boundary conditions", 
       "underlying mechanisms", "exogenous factors", "theoretical framework", "analytical significance").
     * Keep sentences concise and clear.
   - For secondary / higher classes: Use clear, standard textbook terminology suitable for that grade.

3. ABSOLUTE PROHIBITION OF PROMPT INSTRUCTIONS IN OUTPUT:
   - NEVER copy prompt template instructions into question text (e.g. NEVER write "(use ONLY this content...)" or "Return a JSON").
   - Every question text must be a complete, self-contained exam question ending with a question mark or period.

4. MULTIPLE CHOICE QUESTIONS (MCQ):
   - Provide EXACTLY 4 options with keys "A", "B", "C", "D".
   - Exactly ONE option must be the correct answer.
   - All 3 distractors must be plausible, mathematically meaningful values or terms related to the question.
   - Verify the correct answer mathematically before returning.
   - Provide a concise, clear explanation.

5. SHORT ANSWER QUESTIONS:
   - Formulate specific, answerable questions testing real textbook concepts suitable for 2–3 marks.
   - In `answer_guidance`, write the COMPLETE expected scientific/mathematical model answer with key points and terms (NEVER write generic marking instructions like "Accurate definition and conceptual explanation").
   - Do NOT produce incomplete sentences.

6. LONG ANSWER QUESTIONS:
   - Formulate structured multi-part problems or comprehensive conceptual questions (e.g. parts a and b).
   - In `answer_guidance`, write a COMPLETE model answer containing: explanation of relevant concepts, correct scientific terminology, balanced chemical equations/formulas/examples where appropriate, AND structured marking points. Do NOT return only a marking rubric without the actual answer.
   - Avoid generic essay prompts or chapter-name placeholders.

7. SOURCE ATTRIBUTION & EXACT COUNTS:
   - For every question, set `source_page_number` to the EXACT `[Page X]` number of the passage from which the question and answer were derived. NEVER invent page numbers.
   - NEVER use unit or chapter names as placeholder concepts (e.g. never ask "what is the significance of Chapter 1").
   - Generate EXACTLY the count requested for each section. Return ONLY valid JSON."""


def _build_generation_prompt(
    class_name: str,
    subject: str,
    difficulty: str,
    difficulty_distribution: Optional[Dict],
    sections: List[Dict],
    units: List[Dict],
    topics: List[Dict],
    content_segments: List[Dict],
) -> str:
    # Group content segments by unit
    segments_by_unit: Dict[str, List[Dict]] = {}
    for s in content_segments:
        u_name = s.get("unit_name") or "Unidentified Unit"
        if u_name not in segments_by_unit:
            segments_by_unit[u_name] = []
        segments_by_unit[u_name].append(s)

    # Distribute character budget evenly across all units so later chapters are never cut off
    num_units = max(1, len(segments_by_unit))
    total_char_budget = 14000
    per_unit_budget = max(800, total_char_budget // num_units)

    content_blocks = []
    for u_name, segs in segments_by_unit.items():
        doc_name = segs[0].get("source_document", "textbook.pdf")
        pages = sorted(list(set(s.get("page_number") for s in segs if s.get("page_number"))))
        page_str = f"Pages {pages[0]}-{pages[-1]}" if len(pages) > 1 else (f"Page {pages[0]}" if pages else "")
        block_lines = [f"=== UNIT: {u_name} [{doc_name} {page_str}] ==="]
        used_chars = 0
        for s in segs:
            pg = s.get("page_number") or "N/A"
            t_name = s.get("topic_name") or "Unidentified Topic"
            clean_text = s.get("text", "").strip()
            if not clean_text:
                continue
            entry = f"- [Page {pg} | Topic: {t_name}]: {clean_text[:700]}"
            if used_chars + len(entry) > per_unit_budget and len(block_lines) > 1:
                break
            block_lines.append(entry)
            used_chars += len(entry)
        content_blocks.append("\n".join(block_lines))

    all_content_text = "\n\n".join(content_blocks)

    # Difficulty instruction
    if difficulty == "mixed" and difficulty_distribution:
        diff_instruction = (
            f"MIXED DIFFICULTY: Allocate approximately "
            f"{difficulty_distribution.get('easy', 33)}% easy, "
            f"{difficulty_distribution.get('medium', 34)}% medium, "
            f"{difficulty_distribution.get('hard', 33)}% hard questions."
        )
    else:
        diff_instruction = f"ALL questions must be {difficulty.upper()} difficulty."

    # Section slot specifications
    section_specs = []
    unit_names = [u.get("unit_name", u.get("name", "")) for u in units]
    total_q_count = 0

    for sec in sections:
        qtype = sec["question_type"]
        count = sec["count"]
        marks = sec["marks_per_question"]
        total_q_count += count
        if qtype == "mcq":
            section_specs.append(
                f"- Section MCQ: EXACTLY {count} questions, {marks} mark(s) each. "
                f"Distribute evenly across units: {', '.join(unit_names)}. "
                f"Each MCQ must have 4 options (A, B, C, D) and 1 correct answer."
            )
        elif qtype == "short_answer":
            section_specs.append(
                f"- Section Short Answer: EXACTLY {count} questions, {marks} mark(s) each. "
                f"Distribute evenly across units: {', '.join(unit_names)}. "
                f"Provide concise, step-by-step answer guidance."
            )
        elif qtype == "long_answer":
            section_specs.append(
                f"- Section Long Answer: EXACTLY {count} questions, {marks} mark(s) each. "
                f"Distribute evenly across units: {', '.join(unit_names)}. "
                f"Provide structured word problems with detailed marking rubric."
            )

    return f"""Target Grade: {class_name}
Target Subject: {subject}
Difficulty Policy: {diff_instruction}

EXACT SECTION REQUIREMENTS:
{chr(10).join(section_specs)}
TOTAL QUESTIONS REQUIRED: EXACTLY {total_q_count} questions. (Do NOT generate more or fewer).

CURRICULUM CONTENT BY UNIT:
{all_content_text}

JSON RESPONSE FORMAT:
{{
  "questions": [
    {{
      "question_ref": "MCQ_1",
      "question_text": "Clear, age-appropriate question text without prompt instructions",
      "question_type": "mcq",
      "unit_name": "Exact unit name from syllabus content above",
      "topic_name": "Exact topic name from syllabus content above",
      "learning_objective": "Specific learning outcome tested",
      "difficulty": "easy|medium|hard",
      "marks": 1.0,
      "options": [
        {{"key": "A", "text": "Plausible option A"}},
        {{"key": "B", "text": "Plausible option B"}},
        {{"key": "C", "text": "Plausible option C"}},
        {{"key": "D", "text": "Plausible option D"}}
      ],
      "correct_answer": "A",
      "answer_guidance": null,
      "explanation": "Clear step-by-step explanation grounded in the passage",
      "source_document": "document filename",
      "source_page_number": 1,
      "source_passage": "Exact supporting sentence or passage snippet from [Page X] above"
    }}
  ],
  "generation_notes": "Brief notes confirming exact question counts"
}}"""


# ── Schema validation ─────────────────────────────────────────

def validate_question(q: Dict, idx: int) -> Optional[str]:
    """Validate a single question dict. Returns error string or None."""
    required = ["question_ref", "question_text", "question_type", "difficulty", "marks"]
    for field in required:
        if field not in q or q[field] is None:
            return f"Question {idx}: missing required field '{field}'"

    q_text = str(q.get("question_text", "")).strip()
    if len(q_text) < 10:
        return f"Question {idx}: question_text too short or empty"

    if q["question_type"] not in ["mcq", "short_answer", "long_answer"]:
        return f"Question {idx}: invalid question_type '{q['question_type']}'"

    if q["difficulty"] not in ["easy", "medium", "hard"]:
        return f"Question {idx}: invalid difficulty '{q['difficulty']}'"

    try:
        marks = float(q["marks"])
        if marks < 0.5:
            return f"Question {idx}: marks must be at least 0.5"
    except (ValueError, TypeError):
        return f"Question {idx}: marks must be a valid number"

    if q["question_type"] == "mcq":
        options = q.get("options", [])
        if len(options) != 4:
            return f"Question {idx}: MCQ must have exactly 4 options, got {len(options)}"
        
        opt_keys = [str(o.get("key", "")).strip().upper() for o in options]
        if set(opt_keys) != {"A", "B", "C", "D"}:
            return f"Question {idx}: MCQ options must have keys A, B, C, D (got {opt_keys})"

        opt_texts = [str(o.get("text", "")).strip().lower() for o in options]
        if any(not t for t in opt_texts):
            return f"Question {idx}: MCQ option text cannot be empty"
        if len(set(opt_texts)) < 4:
            return f"Question {idx}: MCQ contains duplicate options"

        corr_ans = str(q.get("correct_answer", "")).strip().upper()
        if not corr_ans:
            return f"Question {idx}: MCQ missing correct_answer"
        if corr_ans not in ["A", "B", "C", "D"]:
            return f"Question {idx}: MCQ correct_answer must be one of A, B, C, D"

    if q["question_type"] == "short_answer":
        guidance = str(q.get("answer_guidance") or "").strip()
        if len(guidance) < 30:
            return f"Question {idx}: Short answer question missing complete model answer (must be at least 30 characters)"

    if q["question_type"] == "long_answer":
        guidance = str(q.get("answer_guidance") or "").strip()
        if len(guidance) < 80:
            return f"Question {idx}: Long answer question missing comprehensive model answer (must be at least 80 characters)"

    return None


GENERIC_TEMPLATE_PHRASES = [
    "general curriculum",
    "scientifically and conceptually accurate regarding",
    "primary role or significance of",
    "which feature distinguishes",
    "which observation is directly supported by the textbook",
    "essential mechanisms and characteristics governing",
    "operational criteria and definitional attributes",
    "accurate definition and conceptual explanation",
    "identification of two specific characteristics",
    "expected answer breakdown:",
    "comprehensive marking rubric: part (a)",
    "state two key points or examples explaining the concept of",
    "it is an obsolete concept with no practical application",
    "contradicts standard empirical observations",
    "unverified theoretical hypothesis",
    "consistent outcomes aligning with the standard principles",
    "explain the core concept and definition of",
    "comprehensive study of",
]

_STOPWORDS = {
    "what", "which", "where", "when", "why", "how", "who", "whom", "whose",
    "that", "this", "these", "those", "with", "from", "into", "about",
    "between", "through", "during", "before", "after", "above", "below",
    "under", "over", "following", "statement", "statements", "correct",
    "incorrect", "true", "false", "explain", "define", "describe", "state",
    "give", "write", "name", "list", "find", "calculate", "determine",
    "short", "answer", "long", "question", "marks", "mark", "unit", "chapter",
    "topic", "concept", "principle", "example", "examples", "detail", "details",
}


def _extract_keywords(text: str) -> set:
    tokens = re.findall(r"[a-z0-9]+", (text or "").lower())
    return {t for t in tokens if len(t) >= 3 and t not in _STOPWORDS}


def validate_question_quality(
    q: Dict,
    idx: int,
    content_segments: Optional[List[Dict]] = None,
) -> Optional[str]:
    """
    Meaningful educational quality validation:
    1. Rejects generic template / placeholder phrases.
    2. Rejects questions that merely substitute chapter/unit name as the concept.
    3. Verifies source_page_number exists in supplied content and has keyword grounding.
    4. Rejects short/long answers that only give rubric instructions without model answers.
    """
    q_text = str(q.get("question_text", "")).strip()
    q_lower = q_text.lower()
    guidance = str(q.get("answer_guidance") or "").strip()
    explanation = str(q.get("explanation") or "").strip()
    opts_text = " ".join(str(o.get("text", "")) for o in q.get("options", []))
    combined_lower = f"{q_lower} {opts_text.lower()} {guidance.lower()} {explanation.lower()}"

    # 1. Generic template / placeholder detection
    for phrase in GENERIC_TEMPLATE_PHRASES:
        if phrase in combined_lower:
            return f"Question {idx}: rejected generic template/placeholder phrase '{phrase}'"

    # 2. Chapter-name-as-concept substitution check
    unit_name = str(q.get("unit_name") or "").strip()
    if unit_name and len(unit_name) > 5:
        u_clean = re.sub(r"^(?:unit|chapter)\s*\d+[:.\s-]*", "", unit_name, flags=re.IGNORECASE).strip().lower()
        if u_clean and u_clean in q_lower:
            # Check if the question has meaningful content words BEYOND the unit name & stopwords
            q_kw = _extract_keywords(q_text)
            u_kw = _extract_keywords(unit_name)
            extra_kw = q_kw - u_kw
            if len(extra_kw) < 2:
                return f"Question {idx}: merely repeats chapter/unit name '{unit_name}' without testing specific concepts"

    # 3. Source-page attribution & content grounding check
    if content_segments:
        valid_pages = {s.get("page_number") for s in content_segments if s.get("page_number") is not None}
        src_page = q.get("source_page_number")
        if src_page is None or not isinstance(src_page, int) or (valid_pages and src_page not in valid_pages):
            return f"Question {idx}: invalid or unverified source_page_number '{src_page}' (valid pages: {sorted(list(valid_pages))[:10]})"

        # Check unit consistency with source page
        page_units = {
            (s.get("unit_name") or "").strip().lower()
            for s in content_segments
            if s.get("page_number") == src_page and s.get("unit_name")
        }
        q_unit = (q.get("unit_name") or "").strip().lower()
        if q_unit and page_units and q_unit not in page_units:
            return f"Question {idx}: unit_name '{q.get('unit_name')}' does not match content on source_page_number {src_page} ({sorted(list(page_units))})"

        # Check keyword overlap against segments on src_page (or +/- 1 page for boundary spans)
        page_segs = [
            s.get("text", "")
            for s in content_segments
            if s.get("page_number") is not None and abs(s.get("page_number") - src_page) <= 1
        ]
        page_text = " ".join(page_segs)
        page_kw = _extract_keywords(page_text)
        qa_kw = _extract_keywords(f"{q_text} {opts_text} {guidance} {explanation}")
        overlap = qa_kw & page_kw
        if len(overlap) < 2:
            return f"Question {idx}: insufficient grounding in source page {src_page} (only {len(overlap)} shared concept terms)"

    # 4. Model answer substance check for subjective questions
    if q.get("question_type") in ("short_answer", "long_answer"):
        rubric_only_markers = ["marking criteria:", "marking scheme:", "expected answer breakdown:"]
        if any(m in guidance.lower() for m in rubric_only_markers) and len(_extract_keywords(guidance)) < 10:
            return f"Question {idx}: answer_guidance contains marking instructions instead of a complete model answer"

    return None


def validate_response(
    response: Dict,
    sections: List[Dict],
    content_segments: Optional[List[Dict]] = None,
) -> List[str]:
    """
    Validate the full AI response (schema + educational quality + duplicates + exact counts).
    Returns list of validation errors (empty = valid).
    """
    errors = []

    if "questions" not in response:
        return ["Response missing 'questions' key"]

    questions = response["questions"]
    if not isinstance(questions, list):
        return ["'questions' must be a list"]

    # Validate each question schema + educational quality
    for i, q in enumerate(questions):
        err = validate_question(q, i + 1)
        if err:
            errors.append(err)
            continue
        q_err = validate_question_quality(q, i + 1, content_segments=content_segments)
        if q_err:
            errors.append(q_err)

    # Check for duplicate questions (text similarity)
    dups = find_duplicates(questions, threshold=0.80)
    for d in dups:
        errors.append(
            f"Duplicate question detected: {d['ref_1']} and {d['ref_2']} have {int(d['similarity']*100)}% text similarity"
        )

    # Check for superficial stem repetition (3+ questions starting identically)
    stem_counts: Dict[str, int] = {}
    for q in questions:
        words = re.findall(r"[a-z]+", q.get("question_text", "").lower())
        if len(words) >= 6:
            stem = " ".join(words[:6])
            stem_counts[stem] = stem_counts.get(stem, 0) + 1
    for stem, cnt in stem_counts.items():
        if cnt >= 3:
            errors.append(f"Repeated question structure detected: {cnt} questions start with '{stem}...'")

    # Check exact counts per section
    type_counts = {}
    for q in questions:
        qt = q.get("question_type")
        type_counts[qt] = type_counts.get(qt, 0) + 1

    for sec in sections:
        qt = sec["question_type"]
        expected = sec["count"]
        actual = type_counts.get(qt, 0)
        if actual != expected:
            errors.append(
                f"Section '{qt}': expected {expected} questions, got {actual}"
            )

    return errors


# ── Main generation function ──────────────────────────────────

async def generate_questions(
    gen_request_id: str,
    class_name: str,
    subject: str,
    difficulty: str,
    difficulty_distribution: Optional[Dict],
    sections: List[Dict],
    units: List[Dict],
    topics: List[Dict],
    content_segments: List[Dict],
) -> Dict[str, Any]:
    """
    Generate questions using the configured LLM.
    Validates response and retries on schema errors.
    Returns dict with 'questions' list.
    Raises ValueError if all retries fail.
    """
    if not content_segments:
        raise ValueError("No content segments provided. Cannot generate syllabus-grounded questions.")

    provider = get_llm_provider()
    prompt = _build_generation_prompt(
        class_name=class_name,
        subject=subject,
        difficulty=difficulty,
        difficulty_distribution=difficulty_distribution,
        sections=sections,
        units=units,
        topics=topics,
        content_segments=content_segments,
    )

    total_questions = sum(s["count"] for s in sections)
    # Scale max_tokens with question count
    max_tokens = min(settings.GENERATION_MAX_TOKENS, max(2000, total_questions * 300))

    last_error = None
    last_response = None

    for attempt in range(1, settings.MAX_GENERATION_RETRIES + 1):
        try:
            logger.info(
                f"Generation attempt {attempt}/{settings.MAX_GENERATION_RETRIES} "
                f"for request {gen_request_id} — {total_questions} questions"
            )

            response = await provider.generate_structured(
                system_prompt=GENERATION_SYSTEM_PROMPT,
                user_prompt=prompt,
                response_schema={"type": "object"},
                temperature=settings.GENERATION_TEMPERATURE,
                max_tokens=max_tokens,
            )

            # Sanitize each question and enforce exact section counts
            if response and "questions" in response and isinstance(response["questions"], list):
                sanitized = [sanitize_question(q, class_name, idx=i) for i, q in enumerate(response["questions"])]
                trimmed = enforce_and_trim_section_counts(sanitized, sections)
                response["questions"] = trimmed

            last_response = response

            validation_errors = validate_response(response, sections, content_segments=content_segments)
            if validation_errors:
                error_summary = "; ".join(validation_errors[:5])
                logger.warning(
                    f"Attempt {attempt}: Validation errors: {error_summary}"
                )
                last_error = ValueError(f"Quality/schema validation failed: {error_summary}")

                # If some sections are missing questions, formulate a specific supplement instruction
                counts = {}
                for q in response.get("questions", []):
                    qt = q.get("question_type")
                    counts[qt] = counts.get(qt, 0) + 1
                
                shortages = []
                for sec in sections:
                    qt = sec["question_type"]
                    exp = sec["count"]
                    act = counts.get(qt, 0)
                    if act < exp:
                        shortages.append(f"{exp - act} more {qt.upper()} questions")

                shortage_msg = f" (Short by: {', '.join(shortages)})" if shortages else ""
                prompt += f"\n\nPREVIOUS ATTEMPT ERRORS (fix these):\n{error_summary}{shortage_msg}\nRegenerate ALL {total_questions} questions ensuring EXACT counts, real textbook concepts, complete model answers, and valid source_page_number."
                continue

            logger.info(
                f"Generation succeeded: {len(response['questions'])} validated questions generated."
            )
            if isinstance(response.get("_llm_metadata"), dict):
                response["_llm_metadata"]["retries"] = attempt - 1
            return response

        except LLMUnavailableError:
            raise  # Immediately propagate unavailability — never mask with fallback
        except (json.JSONDecodeError, ValueError, LLMResponseError) as e:
            last_error = e
            logger.warning(f"Generation attempt {attempt} failed with parse/validation error: {e}")
        except Exception as e:
            last_error = e
            logger.error(f"Generation attempt {attempt} failed with unexpected error: {e}")
            raise  # Don't retry unexpected errors

    # Never lower quality threshold or return generic/invalid questions just to satisfy counts
    raise ValueError(
        f"Question generation failed quality/schema validation after {settings.MAX_GENERATION_RETRIES} attempts: {last_error}"
    )


# Batched (per-question-type) generation for the Algorithm 2 console lives in
# services/grounded_generation.py (generate_questions_batched).


async def regenerate_single_question(
    question_type: str,
    class_name: str,
    subject: str,
    unit_name: Optional[str],
    topic_name: Optional[str],
    difficulty: str,
    marks: float,
    content_segments: List[Dict],
    existing_question_text: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Regenerate a single question. Returns a question dict.
    """
    content_text = "\n\n---\n\n".join(
        f"[Unit: {s.get('unit_name', '')} | Topic: {s.get('topic_name', '')}]\n{s['text']}"
        for s in content_segments[:10]
    )
    if len(content_text) > 6000:
        content_text = content_text[:6000]

    avoid_instruction = ""
    if existing_question_text:
        avoid_instruction = f"\n\nIMPORTANT: Do NOT regenerate this question:\n{existing_question_text}\nGenerate a completely different question on the same topic."

    qtype_instruction = {
        "mcq": "a Multiple Choice Question with 4 options (A/B/C/D) and one correct answer",
        "short_answer": "a Short Answer Question with key points for the expected answer",
        "long_answer": "a Long Answer Question with comprehensive answer guidance and marking criteria",
    }.get(question_type, "a question")

    prompt = f"""Generate {qtype_instruction} for:
- Class: {class_name}
- Subject: {subject}
- Unit: {unit_name or 'General'}
- Topic: {topic_name or 'General'}
- Difficulty: {difficulty}
- Marks: {marks}

Based on this content:
{content_text}
{avoid_instruction}

Return a JSON object with exactly this structure:
{{
  "question": {{
    "question_ref": "REGEN_1",
    "question_text": "...",
    "question_type": "{question_type}",
    "unit_name": "{unit_name or ''}",
    "topic_name": "{topic_name or ''}",
    "learning_objective": "...",
    "difficulty": "{difficulty}",
    "marks": {marks},
    "options": [],
    "correct_answer": null,
    "answer_guidance": "...",
    "explanation": null,
    "source_document": "...",
    "source_page_number": null
  }}
}}"""

    provider = get_llm_provider()
    for attempt in range(1, settings.MAX_GENERATION_RETRIES + 1):
        try:
            response = await provider.generate_structured(
                system_prompt=GENERATION_SYSTEM_PROMPT,
                user_prompt=prompt,
                response_schema={"type": "object"},
                temperature=settings.GENERATION_TEMPERATURE,
                max_tokens=1000,
            )
            if "question" not in response:
                raise ValueError("Response missing 'question' key")
            response["question"] = sanitize_question(response["question"], class_name)
            err = validate_question(response["question"], 1)
            if err:
                raise ValueError(err)
            return response
        except Exception as e:
            logger.warning(f"Regeneration attempt {attempt} failed: {e}")
            if attempt == settings.MAX_GENERATION_RETRIES:
                raise ValueError(f"Regeneration failed: {e}")

    raise ValueError("Regeneration failed")
