"""
╔══════════════════════════════════════════════════════════════════════╗
║  IntelliAssess — Algorithm 2: LLM-Based Curriculum-Aligned           ║
║                              Question Generation                    ║
║                                                                      ║
║  Standalone console entry point.                                     ║
║  Run from ai-service/:                                               ║
║      python -m algorithms.algorithm_02_generation                    ║
║                                                                      ║
║  Integrates with Algorithm 1 extracted content JSON.                 ║
║  Enforces exact counts, schema integrity, duplicate detection,       ║
║  and curriculum grounding.                                           ║
╚══════════════════════════════════════════════════════════════════════╝
"""

import argparse
import asyncio
import io
import json
import os
import re
import sys
import time
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

# ---------------------------------------------------------------------------
# Terminal & Console Encoding Setup
# ---------------------------------------------------------------------------
if hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
if hasattr(sys.stderr, "reconfigure"):
    try:
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

if sys.platform == "win32":
    try:
        import ctypes
        ctypes.windll.kernel32.SetConsoleOutputCP(65001)
        ctypes.windll.kernel32.SetConsoleCP(65001)
    except Exception:
        pass

# ---------------------------------------------------------------------------
# Ensure ai-service root is on sys.path
# ---------------------------------------------------------------------------
_AI_SERVICE_ROOT = str(Path(__file__).resolve().parent.parent)
if _AI_SERVICE_ROOT not in sys.path:
    sys.path.insert(0, _AI_SERVICE_ROOT)

from services.question_generator import (
    validate_question,
    validate_question_quality,
    find_duplicates,
)
from services.grounded_generation import (
    generate_questions_batched,
    check_chemical_equations,
    check_science_consistency,
    check_arithmetic,
    MIN_ANSWER_GROUNDING,
    _ANSWER_LEAK_RE,
)
from services.document_extractor import ExtractedPage, extract_chapter_headings
from config.llm_provider import LLMUnavailableError, LLMResponseError, get_llm_provider
from config.settings import settings

# ANSI styling
try:
    os.system("")
except Exception:
    pass

GREEN = "\033[92m"
YELLOW = "\033[93m"
RED = "\033[91m"
CYAN = "\033[96m"
BOLD = "\033[1m"
DIM = "\033[2m"
RESET = "\033[0m"

OUTPUT_DIR = Path(_AI_SERVICE_ROOT) / "outputs"


def print_banner():
    banner = f"""
{CYAN}{BOLD}======================================================================{RESET}
{CYAN}{BOLD}   IntelliAssess — Algorithm 2: Question Generation Console{RESET}
{CYAN}   Curriculum-Aligned, Bloom-Calibrated, Exact-Count Enforced{RESET}
{CYAN}{BOLD}======================================================================{RESET}
"""
    print(banner)


_BOILERPLATE_RE = re.compile(
    r"^(?:[@©\ufffd]?\s*KTBS|NOT TO BE REPUBLISHED|Rationalised\s*\d{4}.*|^\d{1,3}$|^[ivxlc]+$)$",
    re.IGNORECASE,
)
_BULLET_LINE_RE = re.compile(r"^[n•▪●■◆\-–]$")


def _clean_page_text(text: str) -> str:
    """
    Remove textbook watermark/boilerplate lines while preserving scientific content.
    Also removes PDF rendering artefacts seen in the NCERT/KTBS book:
      * headings drawn several times (bold/shadow layers) -> 'Step I:\\nStep I:\\nStep I:'
      * stray bullet glyphs extracted as a lone 'n'
      * the vertical 'E X E R C I S E S' banner — the end-of-chapter exercise list after it is
        dropped, because exercise questions carry no answers to ground new questions on.
    """
    cleaned_lines: List[str] = []
    letter_run = ""
    for line in text.split("\n"):
        s = line.strip()
        if len(s) == 1 and s.isalpha() and s.isupper():
            letter_run += s
            if letter_run.endswith("EXERCISES"):
                break
            continue
        letter_run = ""
        if s.upper() == "EXERCISES":
            break
        if not s or _BOILERPLATE_RE.match(s) or _BULLET_LINE_RE.match(s):
            continue
        if cleaned_lines:
            recent = cleaned_lines[-3:]
            if s in recent or (len(s) >= 4 and cleaned_lines[-1].endswith(s)):
                continue      # duplicated heading layer
        cleaned_lines.append(s)
    return "\n".join(cleaned_lines)


_REPEAT_PHRASE_RE = re.compile(r"(\b.{3,90}?)(?:\s+\1\b)+")


def _flatten_page_text(cleaned: str) -> str:
    """Join lines into prose: repair hyphenated line breaks and collapse repeated phrases."""
    out = ""
    for line in cleaned.split("\n"):
        if out.endswith("-") and line[:1].islower():
            out = out[:-1] + line
        else:
            out = f"{out} {line}" if out else line
    out = " ".join(out.split())
    return _REPEAT_PHRASE_RE.sub(r"\1", out)


_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?])\s+(?=[A-Z(“\"'])")


def _sentence_windows(flat: str, max_chars: int = 750, min_chars: int = 120) -> List[Tuple[int, str]]:
    """Split page prose into sentence-bounded windows of <= max_chars. Returns (offset, text)."""
    sentences = [m for m in _SENTENCE_SPLIT_RE.split(flat) if m.strip()]
    windows: List[Tuple[int, str]] = []
    cur, cur_off, pos = "", 0, 0
    for sent in sentences:
        idx = flat.find(sent, pos)
        idx = idx if idx >= 0 else pos
        pos = idx + len(sent)
        if len(sent) > max_chars:                      # very long run-on: hard split on a space
            sent = sent[:max_chars].rsplit(" ", 1)[0]
        if cur and len(cur) + 1 + len(sent) > max_chars:
            if len(cur) >= min_chars:
                windows.append((cur_off, cur))
            cur, cur_off = sent, idx
        else:
            if not cur:
                cur_off = idx
            cur = f"{cur} {sent}" if cur else sent
    if len(cur) >= min_chars:
        windows.append((cur_off, cur))
    return windows


_CHAPTER_MARKER_RE = re.compile(r"^\s*(\d{1,2})\s*\n\s*CHAPTER\b")


def _correct_chapter_ranges(chapters: List[Any], page_text: Dict[int, str]) -> Tuple[List[Tuple[int, int]], Dict[str, Any]]:
    """
    The TOC-derived pdf_page_start values can be off by a constant offset (in the Class 10 Science
    PDF, every chapter opener is one page later than its TOC mapping, so each chapter range began
    with the previous chapter's exercise page). Verify each start against the printed
    '<n> / CHAPTER' opener and shift the ranges; chapters without a detectable opener use the
    median offset of those that have one. The last chapter's end is never extended.
    """
    deltas: Dict[int, int] = {}
    for i, ch in enumerate(chapters):
        try:
            num = int(ch.chapter_number)
        except (TypeError, ValueError):
            continue
        for cand in range(ch.pdf_page_start - 2, ch.pdf_page_start + 4):
            m = _CHAPTER_MARKER_RE.match((page_text.get(cand) or "")[:60])
            if m and int(m.group(1)) == num:
                deltas[i] = cand - ch.pdf_page_start
                break
    if not deltas:
        return [(c.pdf_page_start, c.pdf_page_end) for c in chapters], {"applied": False, "verified_openers": 0}
    vals = sorted(deltas.values())
    default = vals[len(vals) // 2]
    starts = [c.pdf_page_start + deltas.get(i, default) for i, c in enumerate(chapters)]
    ranges = []
    for i, c in enumerate(chapters):
        if i + 1 < len(chapters):
            end = min(c.pdf_page_end + deltas.get(i, default), starts[i + 1] - 1)
        else:
            end = c.pdf_page_end
        ranges.append((starts[i], max(starts[i], end)))
    return ranges, {"applied": any(d != 0 for d in deltas.values()) or default != 0,
                    "verified_openers": len(deltas), "offset_applied": default}


_TOPIC_SENTENCE_START_RE = re.compile(r"^(?:Activity|Fig(?:ure)?\.?)\s*\d", re.IGNORECASE)
_TOPIC_STOP_TAIL = {"of", "in", "and", "the", "a", "an", "to", "on", "for", "with", "by", "from"}


def _trim_topic_name(name: str) -> str:
    """'Balanced Chemical Equations Recall the law of ...' -> 'Balanced Chemical Equations'."""
    name = _REPEAT_PHRASE_RE.sub(r"\1", " ".join(name.split()))
    words = name.split()
    # Drop shadow-layer fragments: 'Transport Ansport', 'Coordination in Pl Tion in Pl'
    for i in range(1, len(words)):
        w = words[i].lower()
        if len(w) >= 3 and any(len(p) > len(w) and p.lower().endswith(w) for p in words[:i]):
            words = words[:i]
            break
    cut = len(words)
    for i in range(1, len(words)):
        w = words[i]
        if _TOPIC_SENTENCE_START_RE.match(" ".join(words[i:i + 2])):
            cut = i
            break
        nxt = words[i + 1:i + 3]
        if w[:1].isupper() and len(nxt) == 2 and all(x[:1].islower() for x in nxt):
            cut = i
            break
    trimmed = words[:cut]
    while len(trimmed) > 1 and trimmed[-1].lower() in _TOPIC_STOP_TAIL and cut < len(words):
        trimmed.append(words[cut]); cut += 1
        break
    out = " ".join(trimmed).strip(" .:-–")
    if out.isupper():
        small = {"of", "in", "and", "the", "a", "an", "to", "on", "for", "with", "by", "from", "is", "it"}
        out = " ".join(w.lower() if (j and w.lower() in small) else w.capitalize() for j, w in enumerate(out.split()))
    return out


def _localize_topics(topics: List[Dict[str, Any]], start: int, end: int, flat_pages: Dict[int, str]) -> List[Dict[str, Any]]:
    """
    Find the page/offset where each topic heading actually appears (the TOC parser stamps every
    topic with the chapter start page). Drops OCR fragments ('TYPES OF CHEMIC' when
    'TYPES OF CHEMICAL REA' exists, 'RESPIRAAAAATION') and headings not found in the chapter.
    """
    def looks_like_heading(n: str) -> bool:
        if not n or not n[0].isalpha() or "," in n or len(n.split()) > 9:
            return False
        content = [w for w in n.split() if len(w) > 3]
        caps = [w for w in content if w[:1].isupper()]
        return not content or len(caps) / len(content) >= 0.5

    names = []
    for t in topics:
        raw = (t.get("name") or "").strip()
        if re.search(r"([A-Za-z])\1{2,}", raw):
            continue
        n = _trim_topic_name(raw)
        if looks_like_heading(n):
            names.append(n)
    uniq = []
    for n in names:
        nl = n.lower()
        if len(n) < 5 or any(o.lower() != nl and o.lower().startswith(nl) for o in names):
            continue
        if nl not in (u.lower() for u in uniq):
            uniq.append(n)

    located = []
    for n in uniq:
        # Prefer the numbered section heading ('6.2.2 Heterotrophic Nutrition') over the first
        # mention of the phrase in the chapter introduction.
        numbered = re.compile(r"\b\d{1,2}\.\d{1,2}(?:\.\d{1,2})?\s+" + re.escape(n), re.IGNORECASE)
        hit = None
        for pg in range(start, end + 1):
            m = numbered.search(flat_pages.get(pg) or "")
            if m:
                hit = (pg, m.start() + m.group(0).lower().find(n.lower()))
                break
        if hit is None:
            for pg in range(start, end + 1):
                off = (flat_pages.get(pg) or "").lower().find(n.lower())
                if off >= 0:
                    hit = (pg, off)
                    break
        if hit is None:
            continue
        pg, off = hit
        text = flat_pages.get(pg) or ""
        # Complete a word truncated by the TOC parser: 'Types of Chemical Rea' -> '... Reactions'
        end_idx = off + len(n)
        while end_idx < len(text) and text[end_idx].isalpha():
            end_idx += 1
        full = text[off:end_idx]
        name = _trim_topic_name(full) if full.lower().startswith(n.lower()) else n
        located.append({"name": name, "page_number": pg, "offset": off})

    # End-of-chapter summary is a distinct, valuable source (not part of the last topic).
    for pg in range(start, end + 1):
        off = (flat_pages.get(pg) or "").find("What you have learnt")
        if off >= 0:
            located.append({"name": "Chapter Summary (What you have learnt)", "page_number": pg, "offset": off})
            break
    located.sort(key=lambda x: (x["page_number"], x["offset"]))
    return located


def _is_clean_topic_name(name: str) -> bool:
    """Filter out fragmented OCR/header artifacts (e.g. 'CHEMIC', 'OHM’S LA')."""
    if not name or len(name.strip()) < 6:
        return False
    s = name.strip()
    # Reject short all-caps fragments with < 2 words (often clipped banner headers)
    if s.isupper() and len(s.split()) == 1 and len(s) < 10:
        return False
    return True


class InputFileError(ValueError):
    """The input file is not a usable Algorithm 1 extracted-content JSON (message is user-facing)."""


def _read_json_file(p: Path) -> Any:
    try:
        with open(p, "r", encoding="utf-8", errors="replace") as f:
            return json.load(f)
    except json.JSONDecodeError as e:
        raise InputFileError(f"'{p.name}' is not valid JSON ({e}). Select an Algorithm 1 "
                             f"'extracted_content_*.json' file.")


def _is_extraction_report(data: Any) -> bool:
    return isinstance(data, dict) and isinstance(data.get("pages"), dict) and "final_status" in data


def _check_extracted_content(data: Any, p: Path) -> None:
    pages = data.get("pages") if isinstance(data, dict) else None
    if not isinstance(pages, list) or not pages:
        raise InputFileError(
            f"'{p.name}' is not an Algorithm 1 extracted-content file (it has no list of page records). "
            f"Select an 'extracted_content_*.json' file from the outputs folder.")
    bad = sum(1 for pg in pages if not isinstance(pg, dict))
    if bad:
        raise InputFileError(f"'{p.name}' has {bad} malformed page record(s); re-run Algorithm 1 on the document.")
    if not any((pg.get("extracted_text") or pg.get("original_text") or "").strip() for pg in pages):
        raise InputFileError(f"'{p.name}' contains no extracted text; re-run Algorithm 1 on the document.")


def resolve_extracted_content_path(file_path: str) -> Path:
    """
    Accept the Algorithm 1 content JSON. If the Algorithm 1 *report* JSON was given instead,
    locate the content file produced in the same run (same source document, closest timestamp).
    """
    p = Path(str(file_path).strip().strip('"').strip("'"))
    if not p.is_file():
        raise FileNotFoundError(f"Extracted content file not found at: {p}")
    data = _read_json_file(p)
    if not _is_extraction_report(data):
        return p

    doc = (data.get("document") or {}).get("name") if isinstance(data.get("document"), dict) else data.get("document")
    best, best_gap = None, None
    for cand in p.parent.glob("extracted_content*.json"):
        try:
            with open(cand, "r", encoding="utf-8", errors="replace") as f:
                head = json.load(f)
        except Exception:
            continue
        if not isinstance(head, dict) or head.get("document") != doc or not isinstance(head.get("pages"), list):
            continue
        gap = abs(cand.stat().st_mtime - p.stat().st_mtime)
        if best_gap is None or gap < best_gap:
            best, best_gap = cand, gap
    if best is None:
        raise InputFileError(
            f"'{p.name}' is an Algorithm 1 extraction REPORT, not the extracted content, and no matching "
            f"'extracted_content_*.json' for '{doc}' was found in {p.parent}. Re-run Algorithm 1.")
    print(f"      {YELLOW}Note: '{p.name}' is the Algorithm 1 extraction report; using its content file "
          f"'{best.name}' (document '{doc}').{RESET}")
    return best


def load_extracted_content(file_path: str) -> Tuple[Dict[str, Any], List[Dict[str, Any]], List[Dict[str, Any]]]:
    """
    Loads an extracted content JSON produced by Algorithm 1.
    Uses `extract_chapter_headings` from `services.document_extractor` for accurate
    TOC parsing, front-matter/back-matter exclusion, and chapter/topic mapping.
    Returns (raw_data, segments, chapters_meta).
    """
    p = resolve_extracted_content_path(file_path)
    data = _read_json_file(p)
    _check_extracted_content(data, p)

    doc_name = data.get("document", p.name)
    raw_pages = data.get("pages", [])

    extracted_pages = [
        ExtractedPage(
            page_number=pg.get("page_number", idx + 1),
            text=pg.get("extracted_text") or pg.get("original_text") or "",
            source_document=doc_name,
        )
        for idx, pg in enumerate(raw_pages)
    ]

    chapters_result = extract_chapter_headings(extracted_pages)
    chapters = chapters_result.chapters or []

    segments: List[Dict[str, Any]] = []
    chapters_meta: List[Dict[str, Any]] = []

    if chapters:
        page_text = {ep.page_number: ep.text for ep in extracted_pages}
        flat_pages = {ep.page_number: _flatten_page_text(_clean_page_text(ep.text)) for ep in extracted_pages}
        ranges, range_info = _correct_chapter_ranges(chapters, page_text)
        data["_alg2_page_range_correction"] = range_info
        data["_alg2_flat_pages"] = flat_pages     # used in stage 5 to verify source passages

        for ch, (pg_start, pg_end) in zip(chapters, ranges):
            unit_label = f"Chapter {ch.chapter_number}: {ch.title}" if ch.chapter_number else ch.title
            # Topics as identified by the existing TOC parser (kept for reporting)
            clean_topics = []
            for t in (ch.topics or []):
                t_name = (t.get("name") or "").strip()
                if _is_clean_topic_name(t_name):
                    clean_topics.append({
                        "name": t_name,
                        "page_number": t.get("page_number") or ch.pdf_page_start,
                    })
            # Topic headings located on their real pages (used for passage -> topic attribution)
            located_topics = _localize_topics(clean_topics, pg_start, pg_end, flat_pages)

            chapters_meta.append({
                "chapter_number": ch.chapter_number,
                "unit_name": unit_label,
                "title": ch.title,
                "pdf_page_start": pg_start,
                "pdf_page_end": pg_end,
                "toc_page_start": ch.pdf_page_start,
                "toc_page_end": ch.pdf_page_end,
                "topics": clean_topics,
                "located_topics": located_topics,
                "detection_method": chapters_result.detection_method,
            })

            # Map each page in the (corrected) chapter range — excludes front-matter & back-matter
            for ep in extracted_pages:
                if not (pg_start <= ep.page_number <= pg_end):
                    continue
                flat = flat_pages.get(ep.page_number, "")
                if len(flat) < 60:
                    continue
                # Sentence-bounded windows over the WHOLE page (previously only the first 750
                # characters of each page were kept because the paragraph split never matched).
                for offset, window in _sentence_windows(flat):
                    # Text before the first located heading is the chapter's opening section.
                    matched_topic = f"Chapter Introduction ({ch.title})" if located_topics else "Unidentified Topic"
                    for t in located_topics:
                        if (t["page_number"], t["offset"]) <= (ep.page_number, offset + 40):
                            matched_topic = t["name"]
                    segments.append({
                        "text": window,
                        "unit_name": unit_label,
                        "topic_name": matched_topic,
                        "source_document": doc_name,
                        "page_number": ep.page_number,
                        "page_offset": offset,
                        "learning_objective": f"Understand {matched_topic}" if matched_topic != "Unidentified Topic" else f"Understand concepts in {ch.title}",
                    })
    else:
        # Fallback if zero chapters detected: skip obvious front matter (first 5 pages) and mark unidentified
        for ep in extracted_pages:
            cleaned = _clean_page_text(ep.text)
            if len(cleaned) < 100:
                continue
            flat = " ".join(cleaned.split())
            for i in range(0, len(flat), 650):
                chunk = flat[i:i + 700].strip()
                if len(chunk) >= 80:
                    segments.append({
                        "text": chunk,
                        "unit_name": "Unidentified Unit",
                        "topic_name": "Unidentified Topic",
                        "source_document": doc_name,
                        "page_number": ep.page_number,
                        "learning_objective": "",
                    })

    return data, segments, chapters_meta


_DEFINITION_CUES_RE = re.compile(
    r"\b(?:is called|are called|is known as|are known as|is defined as|we call|refers? to|SI unit|"
    r"law|states that|because|therefore|due to|such as|for example)\b",
    re.IGNORECASE,
)
_ACTIVITY_STEP_RE = re.compile(
    r"(?:^|[.!?]\s+)(?:Take|Observe|Note|Place|Pour|Add|Heat|Connect|Hold|Keep|Repeat|Record|Mark|Draw|"
    r"Switch|Collect|Dip|Put|Arrange|Bring|Look|Search|Find out|Discuss)\b"
)
_NUMBERED_QUESTION_RE = re.compile(
    r"(?:^|\s)\d{1,2}\.\s+(?:What|Why|How|Which|Explain|Write|Give|Name|Draw|List|Describe|State|Can|Is|Are|Do|Does)\b"
)


def _passage_score(txt: str) -> float:
    """Rank explanatory textbook prose above activity steps, exercises, captions and OCR debris."""
    if not txt:
        return -1e9
    letters = sum(c.isalpha() for c in txt)
    score = float(min(len(txt), 750))
    score -= 60 * txt.count("?")
    score -= 70 * len(_ACTIVITY_STEP_RE.findall(txt))
    score -= 90 * len(_NUMBERED_QUESTION_RE.findall(txt))
    score -= 40 * max(0, len(re.findall(r"\bFig\.?\s*\d", txt)) - 1)
    score -= 50 * len(re.findall(r"\bActivity\s+\d+\.\d+", txt))
    score += 45 * min(4, len(_DEFINITION_CUES_RE.findall(txt)))
    if letters / max(1, len(txt)) < 0.70:
        score -= 250        # formula/table debris
    return score


def _rank_segments_by_unit(segments: List[Dict[str, Any]], active_units: List[str]) -> Dict[str, List[Dict[str, Any]]]:
    by_unit: Dict[str, List[Dict[str, Any]]] = {}
    for s in segments:
        by_unit.setdefault(s.get("unit_name", "Unidentified Unit"), []).append(s)
    return {
        u: sorted(by_unit.get(u, []), key=lambda s: _passage_score(s.get("text", "")), reverse=True)
        for u in active_units
    }


def _select_representative_segments(
    segments: List[Dict[str, Any]],
    active_units: List[str],
    max_per_unit: int = 4,
    return_reserve: bool = False,
    reserve_per_unit: int = 8,
):
    """
    Select content-rich educational passages evenly across active units (distinct pages within a
    unit for topical spread). With return_reserve=True also returns the next-best passages, used
    only when a question generated from a primary passage is rejected.
    """
    ranked = _rank_segments_by_unit(segments, active_units)
    selected: List[Dict[str, Any]] = []
    reserve: List[Dict[str, Any]] = []
    for u in active_units:
        chosen, pages = [], set()
        for s in ranked.get(u, []):
            if len(chosen) >= max_per_unit:
                break
            if s.get("page_number") in pages or _passage_score(s.get("text", "")) <= 0:
                continue
            chosen.append(s)
            pages.add(s.get("page_number"))
        rest = [s for s in ranked.get(u, []) if s not in chosen and _passage_score(s.get("text", "")) > 0]
        reserve.extend(rest[:reserve_per_unit])
        chosen.sort(key=lambda x: (x.get("page_number", 0), x.get("page_offset", 0)))
        selected.extend(chosen)

    return (selected, reserve) if return_reserve else selected


def _final_validation(
    questions: List[Dict[str, Any]],
    sections: List[Dict[str, Any]],
    used_passages: List[Dict[str, Any]],
    chapters_meta: List[Dict[str, Any]],
    flat_pages: Dict[int, str],
) -> Dict[str, Any]:
    """Stage 5: independent re-check of the combined paper. Every check must pass for SUCCESS."""
    checks: Dict[str, Any] = {}

    # 1. Exact counts and marks per section
    type_counts: Dict[str, int] = {}
    for q in questions:
        type_counts[q.get("question_type")] = type_counts.get(q.get("question_type"), 0) + 1
    count_rows, marks_ok = [], True
    for sec in sections:
        qt = sec["question_type"]
        qs = [q for q in questions if q.get("question_type") == qt]
        wrong_marks = [q["question_ref"] for q in qs if float(q.get("marks", 0)) != float(sec["marks_per_question"])]
        marks_ok &= not wrong_marks
        count_rows.append({"question_type": qt, "expected": sec["count"], "generated": len(qs),
                           "marks_per_question": sec["marks_per_question"], "wrong_marks": wrong_marks})
    expected_total = sum(s["count"] for s in sections)
    expected_marks = sum(s["count"] * s["marks_per_question"] for s in sections)
    actual_marks = sum(float(q.get("marks", 0)) for q in questions)
    checks["exact_counts"] = {
        "passed": all(r["expected"] == r["generated"] for r in count_rows) and len(questions) == expected_total,
        "sections": count_rows,
    }
    checks["marks"] = {"passed": marks_ok and actual_marks == expected_marks,
                       "expected_total_marks": expected_marks, "actual_total_marks": actual_marks}

    # 2. Schema + educational quality (existing validators) against the passages actually used
    schema_errors = [e for i, q in enumerate(questions) if (e := validate_question(q, i + 1))]
    quality_errors = [e for i, q in enumerate(questions)
                      if (e := validate_question_quality(q, i + 1, content_segments=used_passages))]
    checks["schema_and_quality"] = {"passed": not schema_errors and not quality_errors,
                                    "errors": schema_errors + quality_errors}

    # 3. Answers
    answer_issues = []
    for q in questions:
        v = q.get("validation") or {}
        if q["question_type"] == "mcq":
            keys = [o.get("key") for o in q.get("options", [])]
            if len(keys) != 4 or q.get("correct_answer") not in keys:
                answer_issues.append(f"{q['question_ref']}: invalid options/answer key")
            ver = v.get("answer_verification") or {}
            if not ver.get("agrees"):
                answer_issues.append(f"{q['question_ref']}: answer key not independently confirmed")
        else:
            if not q.get("answer_guidance"):
                answer_issues.append(f"{q['question_ref']}: missing model answer")
            if v.get("answer_grounding", 0) < MIN_ANSWER_GROUNDING[q["question_type"]]:
                answer_issues.append(f"{q['question_ref']}: model answer grounding below threshold")
        if not q.get("explanation"):
            answer_issues.append(f"{q['question_ref']}: missing explanation")
        answer_text = f"{q.get('answer_guidance') or ''} {q.get('explanation') or ''}"
        if _ANSWER_LEAK_RE.search(q.get("question_text", "")):
            answer_issues.append(f"{q['question_ref']}: answer leaked into the question text")
        for issue in check_science_consistency(f"{answer_text} {q.get('question_text', '')}"):
            answer_issues.append(f"{q['question_ref']}: {issue}")
        _, bad_calc, _ = check_arithmetic(answer_text)
        if bad_calc:
            answer_issues.append(f"{q['question_ref']}: arithmetic error {bad_calc}")
        _, unbalanced = check_chemical_equations(
            f"{q.get('answer_guidance') or ''} {q.get('explanation') or ''}", q.get("source_passage", ""))
        if unbalanced:
            answer_issues.append(f"{q['question_ref']}: unbalanced equation {unbalanced}")
    checks["answers"] = {
        "passed": not answer_issues,
        "issues": answer_issues,
        "mcq_independently_verified": sum(1 for q in questions
                                          if (q.get("validation") or {}).get("answer_verification", {}).get("agrees")),
    }

    # 4. Duplicates across the whole paper
    dups = find_duplicates(questions, threshold=0.80)
    checks["duplicates"] = {"passed": not dups, "pairs": dups}

    # 5. Source references: page inside the chapter's range and passage text present on that page
    ranges = {cm["unit_name"]: (cm["pdf_page_start"], cm["pdf_page_end"]) for cm in chapters_meta}
    src_issues = []
    for q in questions:
        pg, unit = q.get("source_page_number"), q.get("unit_name")
        lo, hi = ranges.get(unit, (None, None))
        if lo is None or not isinstance(pg, int) or not (lo <= pg <= hi):
            src_issues.append(f"{q['question_ref']}: page {pg} outside chapter range of '{unit}'")
            continue
        passage = " ".join((q.get("source_passage") or "").split())
        if not passage or passage not in (flat_pages.get(pg) or ""):
            src_issues.append(f"{q['question_ref']}: source passage not found verbatim on page {pg}")
    checks["source_references"] = {"passed": not src_issues, "issues": src_issues}

    checks["all_passed"] = all(c["passed"] for k, c in checks.items() if isinstance(c, dict))
    return checks


def _write_json(path: Path, payload: Dict[str, Any]) -> None:
    with open(path, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2, ensure_ascii=False)


async def run_generation_pipeline(
    extracted_json_path: str,
    class_name: str,
    subject: str,
    difficulty: str,
    difficulty_distribution: Optional[Dict[str, float]],
    sections: List[Dict[str, Any]],
    selected_units: Optional[List[str]] = None,
) -> Dict[str, Any]:
    """
    Executes Algorithm 2: curriculum identification, grounded passage selection, batched LLM
    generation (one batch per question type), independent final validation, and saving.
    Raises AlgorithmIncompleteError if the paper is not complete and fully validated.
    """
    start_time = time.time()
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    report_file = OUTPUT_DIR / f"generation_report_{timestamp}.json"

    # ── Stage 1 ───────────────────────────────────────────────────────────
    print(f"\n{BOLD}[1/5] Loading Algorithm 1 Extracted Content{RESET}")
    print(f"      Source File: {extracted_json_path}")
    raw_data, segments, chapters_meta = load_extracted_content(extracted_json_path)
    total_pages = raw_data.get("total_pages", len(raw_data.get("pages", [])))
    flat_pages = raw_data.get("_alg2_flat_pages", {})
    print(f"      Source Document: {raw_data.get('document')}")
    print(f"      {GREEN}{total_pages} pages loaded | {len(segments)} educational passages segmented.{RESET}")
    doc_cls = re.search(r"class\s*[-_]?\s*(\d{1,2})", str(raw_data.get("document", "")), re.IGNORECASE)
    req_cls = re.search(r"(\d{1,2})", class_name)
    if doc_cls and req_cls and doc_cls.group(1) != req_cls.group(1):
        print(f"      {YELLOW}[WARNING] Source document looks like Class {doc_cls.group(1)} but --class is "
              f"'{class_name}'. Questions are generated from the document's content.{RESET}")

    available_units = list(dict.fromkeys([s["unit_name"] for s in segments if s.get("unit_name")]))
    if not available_units:
        raise ValueError("No educational curriculum units or content segments could be extracted from the document.")
    if selected_units:
        segments = [s for s in segments if s.get("unit_name") in selected_units]
        active_units = [u for u in selected_units if any(s.get("unit_name") == u for s in segments)]
    else:
        active_units = available_units

    # ── Stage 2 ───────────────────────────────────────────────────────────
    print(f"\n{BOLD}[2/5] Identifying Chapters, Topics and Learning Objectives{RESET}")
    active_meta = [cm for cm in chapters_meta if cm["unit_name"] in active_units]
    total_topics_detected = sum(len(cm["topics"]) for cm in active_meta)
    total_topics_located = sum(len(cm.get("located_topics", [])) for cm in active_meta)
    print(f"      {GREEN}{len(active_units)} chapters identified.{RESET}")
    print(f"      {GREEN}{total_topics_detected} topics identified "
          f"({total_topics_located} topic headings located on their textbook pages).{RESET}")
    rc = raw_data.get("_alg2_page_range_correction") or {}
    if rc.get("applied"):
        print(f"      {DIM}Chapter page ranges corrected by {rc.get('offset_applied'):+d} page(s) "
              f"(verified against {rc.get('verified_openers')} printed chapter openers).{RESET}")
    for cm in active_meta:
        print(f"        - {cm['unit_name']} (PDF pp. {cm['pdf_page_start']}-{cm['pdf_page_end']}, {len(cm['topics'])} topics)")

    # ── Stage 3 ───────────────────────────────────────────────────────────
    total_requested = sum(s["count"] for s in sections)
    total_marks_requested = sum(s["count"] * s["marks_per_question"] for s in sections)
    print(f"\n{BOLD}[3/5] Selecting Curriculum-Grounded Passages{RESET}")
    print(f"      Target Class: {class_name} | Subject: {subject} | Difficulty: {difficulty.upper()}")
    for sec in sections:
        print(f"      - {sec['question_type'].upper()}: {sec['count']} x {sec['marks_per_question']:g} mark(s) "
              f"= {sec['count'] * sec['marks_per_question']:g} marks")
    print(f"      Total Questions Requested: {BOLD}{total_requested}{RESET} | Total Marks: {BOLD}{total_marks_requested:g}{RESET}")
    selected_content_segments, reserve_segments = _select_representative_segments(
        segments, active_units, max_per_unit=3, return_reserve=True)
    print(f"      {GREEN}{len(selected_content_segments)} grounded passages selected across {len(active_units)} chapters "
          f"(+{len(reserve_segments)} reserve passages for regeneration).{RESET}")

    requested_counts = {s["question_type"]: s["count"] for s in sections}
    marks_distribution = {
        s["question_type"]: {"marks_per_question": s["marks_per_question"],
                             "total_marks": round(s["count"] * s["marks_per_question"], 2)}
        for s in sections
    }
    base_report: Dict[str, Any] = {
        "algorithm": "Algorithm 2: LLM-Based Curriculum-Aligned Question Generation",
        "timestamp": datetime.now().isoformat(),
        "input_document": Path(extracted_json_path).name,
        "source_document": raw_data.get("document"),
        "class": class_name,
        "subject": subject,
        "difficulty": difficulty,
        "difficulty_distribution": difficulty_distribution,
        "requested_counts": requested_counts,
        "marks_distribution": marks_distribution,
        "total_requested": total_requested,
        "total_marks_requested": total_marks_requested,
        "stage_1": {"pages_loaded": total_pages, "passages_segmented": len(segments)},
        "stage_2": {
            "chapters": [{"chapter": cm["unit_name"], "pdf_pages": [cm["pdf_page_start"], cm["pdf_page_end"]],
                          "topics_identified": len(cm["topics"]),
                          "topics_located": [t["name"] for t in cm.get("located_topics", [])]}
                         for cm in active_meta],
            "topics_identified": total_topics_detected,
            "topics_located": total_topics_located,
            "page_range_correction": rc,
        },
        "stage_3": {"primary_passages": len(selected_content_segments), "reserve_passages": len(reserve_segments)},
    }

    # ── Stage 4 ───────────────────────────────────────────────────────────
    # The provider instance is the single source of truth for provider/model in all output.
    provider = get_llm_provider()
    provider_name = getattr(provider, "provider_name", settings.LLM_PROVIDER)
    model_name = getattr(provider, "model", "unknown")
    print(f"\n{BOLD}[4/5] Generating Questions Using {provider_name.capitalize()}{RESET}")
    print(f"      Provider: {provider_name}")
    print(f"      Model:    {model_name}")
    base_report["llm_provider"] = provider_name
    base_report["llm_model"] = model_name

    def fail(status: str, error: str, extra: Optional[Dict[str, Any]] = None) -> None:
        rep = dict(base_report, execution_status=status, error=error,
                   processing_time_seconds=round(time.time() - start_time, 2), **(extra or {}))
        _write_json(report_file, rep)
        print(f"\n{RED}{BOLD}Execution Status: {status.upper()}{RESET}")
        print(f"{CYAN}Report Saved:{RESET} {report_file}")

    try:
        if hasattr(provider, "check_health"):
            health = await provider.check_health()
            base_report["llm_health_check"] = health
            print(f"      {GREEN}Ollama reachable, model installed ({health['latency_seconds']}s).{RESET}")

        def _progress(label: str, msg: str) -> None:
            if label.startswith("Batch") and msg.startswith("Generating"):
                print(f"\n      {BOLD}{msg}{RESET}")
            elif label.startswith("Batch"):
                ok = msg.split(" ")[0]
                n, d = ok.split("/") if "/" in ok else (ok, ok)
                colour = GREEN if n == d else RED
                print(f"      {colour}{msg}{RESET}")
            else:
                colour = GREEN if msg.startswith("OK") else (RED if msg.startswith("FAILED") else YELLOW)
                print(f"        {colour}{label.strip()}: {msg}{RESET}", flush=True)

        gen_result = await generate_questions_batched(
            gen_request_id=f"cli_{timestamp}",
            class_name=class_name,
            subject=subject,
            difficulty=difficulty,
            difficulty_distribution=difficulty_distribution,
            sections=sections,
            units=[{"unit_name": u} for u in active_units],
            topics=[],
            content_segments=selected_content_segments,
            reserve_segments=reserve_segments,
            all_segments=segments,
            on_batch_progress=_progress,
            provider=provider,
        )
    except LLMUnavailableError as e:
        meta = getattr(e, "metadata", {}) or {}
        print(f"\n{RED}{BOLD}[LLM ERROR] Question generation aborted — LLM unavailable.{RESET}")
        print(f"      Provider:          {meta.get('provider', provider_name)}")
        print(f"      Model:             {meta.get('model', model_name)}")
        print(f"      API Request Made:  {meta.get('api_request_made', False)}")
        print(f"      Fallback Invoked:  {meta.get('fallback_invoked', False)}")
        print(f"      Reason:            {e}")
        fail("failed", str(e), {"llm_error_metadata": meta, "generated_counts": {}})
        raise
    finally:
        if hasattr(provider, "aclose"):
            await provider.aclose()

    questions = gen_result.get("questions", [])
    llm_meta = gen_result.get("_llm_metadata", {})
    batch_reports = gen_result.get("batch_reports", [])
    used_passages = gen_result.get("used_passages", [])

    # ── Stage 5 ───────────────────────────────────────────────────────────
    print(f"\n{BOLD}[5/5] Validating Questions and Saving Results{RESET}")
    checks = _final_validation(questions, sections, used_passages, active_meta, flat_pages)

    def show(ok: bool, good: str, bad: str, issues: Optional[List[str]] = None) -> None:
        print(f"      {GREEN if ok else RED}{good if ok else bad}{RESET}")
        for i in (issues or [])[:6] if not ok else []:
            print(f"        - {i}")

    for row in checks["exact_counts"]["sections"]:
        c = GREEN if row["expected"] == row["generated"] else RED
        print(f"      {c}{row['question_type'].upper():<13} expected {row['expected']}, generated {row['generated']}{RESET}")
    show(checks["exact_counts"]["passed"], "Exact question count verified.", "Exact question count NOT met.")
    show(checks["marks"]["passed"], "Marks verified.", "Marks mismatch.")
    show(checks["schema_and_quality"]["passed"], "Schema and quality checks passed.", "Schema/quality errors:",
         checks["schema_and_quality"]["errors"])
    show(checks["answers"]["passed"],
         f"Answers checked ({checks['answers']['mcq_independently_verified']} MCQ keys independently re-derived; "
         f"model answers grounded in source passages; chemical equations balance-checked).",
         "Answer issues:", checks["answers"]["issues"])
    show(checks["duplicates"]["passed"], "Duplicate detection completed (0 duplicates).",
         f"{len(checks['duplicates']['pairs'])} duplicate pair(s) found.",
         [f"{d['ref_1']} ~ {d['ref_2']} ({int(d['similarity'] * 100)}%)" for d in checks["duplicates"]["pairs"]])
    show(checks["source_references"]["passed"], "Source references checked (page + verbatim passage).",
         "Source reference issues:", checks["source_references"]["issues"])

    elapsed_time = round(time.time() - start_time, 2)
    success = bool(gen_result.get("complete")) and checks["all_passed"]
    status = "success" if success else "failed"
    total_marks = sum(float(q.get("marks", 0)) for q in questions)

    print(f"\n      Total Questions: {BOLD}{len(questions)}{RESET} / {total_requested}")
    print(f"      Total Marks:     {BOLD}{total_marks:g}{RESET} / {total_marks_requested:g}")
    print(f"      LLM calls: {llm_meta.get('llm_calls')} | tokens: {llm_meta.get('token_usage')} | "
          f"rejected attempts regenerated: {llm_meta.get('retries')}")
    print(f"      Processing time: {elapsed_time}s")

    output_name = f"generated_questions_{timestamp}.json" if success else f"partial_questions_{timestamp}_INCOMPLETE.json"
    output_content_file = OUTPUT_DIR / output_name
    result_payload = {
        "algorithm": "Algorithm 2: LLM-Based Curriculum-Aligned Question Generation",
        "timestamp": datetime.now().isoformat(),
        "execution_status": status,
        "input_document": Path(extracted_json_path).name,
        "source_document": raw_data.get("document"),
        "class": class_name,
        "subject": subject,
        "difficulty": difficulty,
        "difficulty_distribution": difficulty_distribution,
        "llm_metadata": llm_meta,
        "curriculum_chapters": [cm["unit_name"] for cm in active_meta],
        "total_requested": total_requested,
        "total_generated": len(questions),
        "total_marks": total_marks,
        "exact_count_matched": checks["exact_counts"]["passed"],
        "quality_validation_passed": checks["all_passed"],
        "processing_time_seconds": elapsed_time,
        "section_breakdown": {
            r["question_type"]: {"expected": r["expected"], "generated": r["generated"],
                                 "marks_per_question": r["marks_per_question"]}
            for r in checks["exact_counts"]["sections"]
        },
        "duplicate_count": len(checks["duplicates"]["pairs"]),
        "status": "draft",
        "questions": questions,
    }
    _write_json(output_content_file, result_payload)

    summary_report = dict(
        base_report,
        timestamp=datetime.now().isoformat(),
        execution_status=status,
        llm_metadata=llm_meta,
        generated_counts={r["question_type"]: r["generated"] for r in checks["exact_counts"]["sections"]},
        total_generated=len(questions),
        total_marks=total_marks,
        batch_reports=batch_reports,
        final_validation=checks,
        processing_time_seconds=elapsed_time,
        output_file=str(output_content_file.resolve()),
        limitations=[
            "Answers are produced by a local 3B-parameter LLM. They are grounded in and checked against the "
            "source passage (MCQ keys independently re-derived, model-answer term overlap, chemical-equation "
            "balance), but correctness is not guaranteed — teacher review is required before use.",
            "Difficulty is controlled through the prompt (Bloom-level guidance); it is not measured.",
        ],
    )
    _write_json(report_file, summary_report)

    colour = GREEN if success else RED
    print(f"\n      {colour}{BOLD}Execution Status: {status.upper()}{RESET}")
    print(f"\n{CYAN}Artifacts Saved:{RESET}")
    print(f"  - Questions JSON: {output_content_file}")
    print(f"  - Report JSON:    {report_file}")

    if not success:
        raise AlgorithmIncompleteError(
            f"Algorithm 2 did not complete: {len(questions)}/{total_requested} questions passed validation. "
            f"See {report_file}", payload=result_payload)
    return result_payload


class AlgorithmIncompleteError(RuntimeError):
    """The run finished but the paper is incomplete or failed final validation (never reported as success)."""
    def __init__(self, message: str, payload: Optional[Dict[str, Any]] = None):
        super().__init__(message)
        self.payload = payload or {}


def print_sample_preview(questions: List[Dict]):
    """Prints a formatted preview of every generated question with its answer and source."""
    print(f"\n{BOLD}══════════════════ GENERATED QUESTIONS PREVIEW ══════════════════{RESET}")
    for i, q in enumerate(questions):
        q_ref = q.get("question_ref", f"Q{i+1}")
        q_type = q.get("question_type", "").upper()
        print(f"\n[{BOLD}{q_ref}{RESET}] {BOLD}({q_type} | {q.get('marks', 1):g} mark(s) | "
              f"{q.get('difficulty', 'medium').upper()}){RESET}")
        print(f"  {DIM}Source: {q.get('unit_name')} | {q.get('topic_name')} | page {q.get('source_page_number')}{RESET}")
        print(f"  Q: {q.get('question_text', '')}")
        if q_type == "MCQ":
            for opt in q.get("options", []):
                mark = f" {GREEN}[CORRECT]{RESET}" if opt.get("key") == q.get("correct_answer") else ""
                print(f"     ({opt.get('key')}) {opt.get('text')}{mark}")
        else:
            print(f"  {DIM}Model answer:{RESET} {q.get('answer_guidance', '')}")
        if q.get("explanation"):
            print(f"  {DIM}Explanation: {q.get('explanation')}{RESET}")
    print(f"{BOLD}═════════════════════════════════════════════════════════════════{RESET}")


def _latest_extracted_json() -> str:
    candidates = sorted(OUTPUT_DIR.glob("extracted_content*.json"), key=lambda p: p.stat().st_mtime, reverse=True)
    return str(candidates[0]) if candidates else str(OUTPUT_DIR / "extracted_content.json")


def _build_sections(mcq: int, sa: int, la: int, mcq_marks: float, sa_marks: float, la_marks: float) -> List[Dict[str, Any]]:
    sections = []
    for qtype, count, marks in (("mcq", mcq, mcq_marks), ("short_answer", sa, sa_marks), ("long_answer", la, la_marks)):
        if count and count > 0:
            if marks <= 0:
                raise ValueError(f"Marks for {qtype} must be > 0")
            sections.append({"question_type": qtype, "count": int(count), "marks_per_question": float(marks)})
    return sections


def _run_and_report(**kwargs) -> None:
    try:
        result = asyncio.run(run_generation_pipeline(**kwargs))
        print_sample_preview(result.get("questions", []))
    except AlgorithmIncompleteError as exc:
        partial = exc.payload.get("questions", [])
        if partial:
            print(f"\n{YELLOW}Questions that DID pass validation (saved in the *_INCOMPLETE.json file):{RESET}")
            print_sample_preview(partial)
        print(f"\n{RED}{exc}{RESET}")
        sys.exit(2)
    except (LLMUnavailableError, LLMResponseError, ValueError, FileNotFoundError) as exc:
        print(f"\n{RED}Algorithm 2 exited with error: {exc}{RESET}")
        sys.exit(1)
    except KeyboardInterrupt:
        print(f"\n{YELLOW}Algorithm 2 cancelled by user.{RESET}")
        sys.exit(130)
    except Exception as exc:          # unexpected bug: short message by default, full trace on request
        print(f"\n{RED}Algorithm 2 failed with an unexpected error: {type(exc).__name__}: {exc}{RESET}")
        if os.getenv("INTELLIASSESS_DEBUG"):
            raise
        print(f"{DIM}Set $env:INTELLIASSESS_DEBUG='1' and re-run to see the full traceback.{RESET}")
        sys.exit(1)


def interactive_mode():
    """Interactive command-line wizard for Algorithm 2."""
    print_banner()
    default_json = _latest_extracted_json()

    def ask(prompt: str, default: str) -> str:
        try:
            return input(prompt).strip() or default
        except EOFError:
            return default

    def ask_until(prompt: str, default: str, parse, error: str):
        """Re-ask until `parse` accepts the answer (EOF => default)."""
        while True:
            raw = ask(prompt, default)
            try:
                return parse(raw)
            except (ValueError, InputFileError, FileNotFoundError) as e:
                print(f"  {RED}{error if not str(e) else str(e)}{RESET}")
                if raw == default:          # avoid an endless loop on non-interactive input
                    sys.exit(1)

    def parse_path(raw: str) -> str:
        resolved = resolve_extracted_content_path(raw)     # validates / maps a report to its content file
        data = _read_json_file(resolved)
        _check_extracted_content(data, resolved)
        print(f"  {GREEN}Using: {resolved.name} (document '{data.get('document')}', "
              f"{len(data.get('pages', []))} pages){RESET}")
        return str(resolved)

    def parse_count(raw: str) -> int:
        v = int(raw)
        if v < 0:
            raise ValueError("Count cannot be negative.")
        return v

    def parse_marks(raw: str) -> float:
        v = float(raw)
        if v <= 0:
            raise ValueError("Marks must be greater than 0.")
        return v

    difficulty_names = {"1": "easy", "2": "medium", "3": "hard", "4": "mixed",
                        "easy": "easy", "medium": "medium", "hard": "hard", "mixed": "mixed"}

    def parse_difficulty(raw: str) -> str:
        key = raw.strip().lower()
        if key not in difficulty_names:
            raise ValueError("Enter 1-4 or easy / medium / hard / mixed.")
        return difficulty_names[key]

    print("Enter path to Algorithm 1 extracted content JSON (extracted_content_*.json):")
    print(f"{DIM}[Default: {default_json}]{RESET}")
    file_path = ask_until("Path: ", default_json, parse_path, "Invalid file.")

    class_name = ask("Class / Grade [Default: Class 10]: ", "Class 10")
    subject = ask("Subject [Default: Science]: ", "Science")

    print("\nSelect Difficulty Level:")
    print("  1. Easy")
    print("  2. Medium (Default)")
    print("  3. Hard")
    print("  4. Mixed (30% Easy, 40% Medium, 30% Hard)")
    difficulty = ask_until("Choice (1-4 or name): ", "2", parse_difficulty, "Invalid choice.")
    difficulty_dist = {"easy": 30, "medium": 40, "hard": 30} if difficulty == "mixed" else None
 
    while True:
        print("\nConfigure Question Sections (count 0 omits that type):")
        mcq = ask_until("MCQ count [5]: ", "5", parse_count, "Enter a whole number (0 or more).")
        mcq_m = ask_until("  Marks per MCQ [1]: ", "1", parse_marks, "Enter a number > 0.") if mcq else 1.0
        sa = ask_until("Short Answer count [3]: ", "3", parse_count, "Enter a whole number (0 or more).")
        sa_m = ask_until("  Marks per Short Answer [2]: ", "2", parse_marks, "Enter a number > 0.") if sa else 2.0
        la = ask_until("Long Answer count [2]: ", "2", parse_count, "Enter a whole number (0 or more).")
        la_m = ask_until("  Marks per Long Answer [5]: ", "5", parse_marks, "Enter a number > 0.") if la else 5.0
        sections = _build_sections(mcq, sa, la, mcq_m, sa_m, la_m)
        if sections:
            break
        print(f"  {RED}At least one question type count must be greater than 0.{RESET}")

    _run_and_report(extracted_json_path=file_path, class_name=class_name, subject=subject,
                    difficulty=difficulty, difficulty_distribution=difficulty_dist, sections=sections)


def main():
    parser = argparse.ArgumentParser(description="IntelliAssess — Algorithm 2: Question Generation Console")
    parser.add_argument("--input", type=str, help="Path to Algorithm 1 extracted content JSON (default: newest in outputs/)")
    parser.add_argument("--class", dest="class_name", type=str, default="Class 10", help="Class/Grade")
    parser.add_argument("--subject", type=str, default="Science", help="Subject")
    parser.add_argument("--difficulty", type=str, default="medium", choices=["easy", "medium", "hard", "mixed"])
    parser.add_argument("--mcq", type=int, default=None, help="Number of MCQs (0 to omit)")
    parser.add_argument("--sa", type=int, default=None, help="Number of Short Answer questions (0 to omit)")
    parser.add_argument("--la", type=int, default=None, help="Number of Long Answer questions (0 to omit)")
    parser.add_argument("--mcq-marks", type=float, default=1.0, help="Marks per MCQ (default 1)")
    parser.add_argument("--sa-marks", type=float, default=2.0, help="Marks per Short Answer question (default 2)")
    parser.add_argument("--la-marks", type=float, default=5.0, help="Marks per Long Answer question (default 5)")
    args = parser.parse_args()

    # If any CLI arguments are provided, run non-interactively
    if args.input or (args.mcq is not None or args.sa is not None or args.la is not None):
        print_banner()
        input_path = args.input or _latest_extracted_json()
        if args.mcq is None and args.sa is None and args.la is None:
            args.mcq, args.sa, args.la = 5, 3, 2
        try:
            sections = _build_sections(args.mcq or 0, args.sa or 0, args.la or 0,
                                       args.mcq_marks, args.sa_marks, args.la_marks)
        except ValueError as e:
            parser.error(str(e))
        if not sections:
            parser.error("At least one of --mcq/--sa/--la must be > 0")
        diff_dist = {"easy": 34, "medium": 33, "hard": 33} if args.difficulty == "mixed" else None
        _run_and_report(extracted_json_path=input_path, class_name=args.class_name, subject=args.subject,
                        difficulty=args.difficulty, difficulty_distribution=diff_dist, sections=sections)
    else:
        interactive_mode()


if __name__ == "__main__":
    main()
