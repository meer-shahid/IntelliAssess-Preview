"""
Document Extractor — Algorithm 1, Step 1.

Supports PDF (via PyMuPDF), DOCX, PPTX, TXT.
Optional OCR fallback for image-based PDFs (requires pytesseract + Tesseract binary).
Produces a list of ExtractedPage objects with text and metadata.

Also includes chapter-heading extraction (extract_chapter_headings) which:
- Detects table-of-contents pages by looking for heading keywords and numbered lists
- Uses PyMuPDF font-size metadata to find large-font chapter titles
- Supports multi-part textbooks with multiple contents sections
"""

import io
import logging
import os
import re
from dataclasses import dataclass, field
from typing import List, Optional, Tuple, Dict, Any
from config.settings import settings

logger = logging.getLogger(__name__)


# ── Data structures ────────────────────────────────────────────


@dataclass
class ExtractedPage:
    page_number: int
    text: str
    source_document: str
    ocr_used: bool = False
    is_scanned: bool = False
    confidence: Optional[float] = None
    extraction_error: Optional[str] = None


@dataclass
class ExtractionResult:
    pages: List[ExtractedPage] = field(default_factory=list)
    total_pages: int = 0
    processed_pages: int = 0
    failed_pages: int = 0
    ocr_used: bool = False
    ocr_pages: int = 0
    ocr_needed_pages: List[int] = field(default_factory=list)
    ocr_failed_pages: List[int] = field(default_factory=list)
    ocr_instructions: Optional[str] = None
    confidence_score: Optional[float] = None
    warnings: List[str] = field(default_factory=list)
    errors: List[str] = field(default_factory=list)


@dataclass
class TextChunk:
    text: str
    chunk_index: int
    source_document: str
    page_number: Optional[int]
    page_end: Optional[int]
    word_count: int


@dataclass
class ChapterHeading:
    """A chapter or unit heading extracted from a table-of-contents or body heading."""
    chapter_number: Optional[str]        # "1", "2", "I", etc. or None
    title: str                            # Actual chapter title text
    part: Optional[str] = None            # "PART I", "PART II", etc.
    book_page_start: Optional[int] = None # Page number printed in book (e.g. 1)
    book_page_end: Optional[int] = None   # Page number printed in book (e.g. 15)
    pdf_page_start: Optional[int] = None  # Actual PDF page where chapter starts (e.g. 11)
    pdf_page_end: Optional[int] = None    # Actual PDF page where chapter ends (e.g. 25)
    boundary_type: str = "explicit"       # "explicit" or "inferred"
    toc_page: Optional[int] = None        # PDF page on which this TOC entry was found
    learning_objectives: List[str] = field(default_factory=list)
    topics: List[Dict[str, Any]] = field(default_factory=list)
    subsections: List[Dict[str, Any]] = field(default_factory=list)
    confidence: float = 1.0               # 0.0–1.0


@dataclass
class ChapterExtractionResult:
    chapters: List[ChapterHeading] = field(default_factory=list)
    toc_pages: List[int] = field(default_factory=list)
    detection_method: str = "none"        # "toc_parse", "font_size", "pattern_scan", "none"
    confidence_level: str = "low"         # "high", "medium", "low"
    confidence_score: float = 0.5         # 0.0–1.0
    requires_review: bool = True
    ocr_needed_pages: List[int] = field(default_factory=list)
    ocr_instructions: Optional[str] = None
    warnings: List[str] = field(default_factory=list)


# ── OCR helpers ────────────────────────────────────────────────

import shutil
import sys

PYTESSERACT_INSTALLED: bool = False
TESSERACT_BINARY_FOUND: bool = False
TESSERACT_VERSION: Optional[str] = None
TESSERACT_LANGUAGES: List[str] = []
TESSERACT_PATH: Optional[str] = None
OCR_AVAILABLE: bool = False
OCR_STATUS_MESSAGE: str = ""


def _find_tesseract_binary() -> Optional[str]:
    """
    Locate Tesseract executable:
    1. settings.TESSERACT_CMD or TESSERACT_CMD environment variable
    2. Verified Windows installation path: C:\\Program Files\\Tesseract-OCR\\tesseract.exe
    3. Alternate Windows installation paths
    4. System PATH via shutil.which('tesseract')
    """
    candidates = []

    # 1. Configured setting or env var
    cmd_env = os.environ.get("TESSERACT_CMD", "").strip() or getattr(settings, "TESSERACT_CMD", "").strip()
    if cmd_env:
        candidates.append(cmd_env)

    # 2. Known Windows standard installation paths
    if sys.platform == "win32":
        candidates.extend([
            r"C:\Program Files\Tesseract-OCR\tesseract.exe",
            r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe",
            os.path.expandvars(r"%LOCALAPPDATA%\Programs\Tesseract-OCR\tesseract.exe"),
        ])

    # 3. System PATH
    which_path = shutil.which("tesseract")
    if which_path:
        candidates.append(which_path)

    for path in candidates:
        if path and os.path.isfile(path):
            return os.path.abspath(path)

    return None


def init_ocr() -> bool:
    """Initialize pytesseract and detect Tesseract binary and languages."""
    global PYTESSERACT_INSTALLED, TESSERACT_BINARY_FOUND, TESSERACT_VERSION
    global TESSERACT_LANGUAGES, TESSERACT_PATH, OCR_AVAILABLE, OCR_STATUS_MESSAGE

    try:
        import pytesseract
        from PIL import Image
        PYTESSERACT_INSTALLED = True
    except ImportError:
        PYTESSERACT_INSTALLED = False
        TESSERACT_BINARY_FOUND = False
        OCR_AVAILABLE = False
        OCR_STATUS_MESSAGE = "pytesseract Python package is not installed in the virtual environment."
        logger.warning(OCR_STATUS_MESSAGE)
        return False

    binary_path = _find_tesseract_binary()
    if binary_path:
        pytesseract.pytesseract.tesseract_cmd = binary_path
        TESSERACT_PATH = binary_path
    elif shutil.which("tesseract"):
        TESSERACT_PATH = shutil.which("tesseract")
        pytesseract.pytesseract.tesseract_cmd = TESSERACT_PATH
    if not os.path.isabs(TESSERACT_PATH) and shutil.which(TESSERACT_PATH):
        TESSERACT_PATH = shutil.which(TESSERACT_PATH)
    elif not os.path.isfile(TESSERACT_PATH):
        TESSERACT_BINARY_FOUND = False
        OCR_AVAILABLE = False
        OCR_STATUS_MESSAGE = (
            f"Tesseract executable not found at '{TESSERACT_PATH}'. "
            "Install Tesseract OCR or set the TESSERACT_CMD environment variable."
        )
        logger.warning(OCR_STATUS_MESSAGE)
        return False

    try:
        import subprocess
        output = subprocess.check_output(
            [TESSERACT_PATH, "--version"],
            stderr=subprocess.STDOUT,
            stdin=subprocess.DEVNULL,
        ).decode("utf-8", errors="replace")

        m = re.search(r"tesseract\s+v?([0-9.]+)", output, re.IGNORECASE)
        TESSERACT_VERSION = m.group(1) if m else "unknown"
        TESSERACT_BINARY_FOUND = True
    except Exception as e:
        TESSERACT_BINARY_FOUND = False
        OCR_AVAILABLE = False
        OCR_STATUS_MESSAGE = (
            f"Tesseract executable at '{TESSERACT_PATH}' failed to execute: {e}. "
            "Verify installation and permissions."
        )
        logger.warning(OCR_STATUS_MESSAGE)
        return False

    try:
        langs = pytesseract.get_languages()
        TESSERACT_LANGUAGES = langs if isinstance(langs, list) else []
    except Exception:
        try:
            import subprocess
            output = subprocess.check_output(
                [TESSERACT_PATH, "--list-langs"],
                stderr=subprocess.STDOUT,
                stdin=subprocess.DEVNULL,
            ).decode("utf-8", errors="replace")
            TESSERACT_LANGUAGES = [l.strip() for l in output.splitlines() if l.strip() and not l.startswith("List")]
        except Exception:
            TESSERACT_LANGUAGES = []

    # Check for required language (e.g. 'eng')
    target_lang = getattr(settings, "OCR_LANGUAGE", "eng")
    if target_lang and TESSERACT_LANGUAGES and target_lang not in TESSERACT_LANGUAGES:
        OCR_AVAILABLE = False
        OCR_STATUS_MESSAGE = (
            f"Tesseract {TESSERACT_VERSION} found, but language data '{target_lang}' is missing from tessdata. "
            f"Available: {', '.join(TESSERACT_LANGUAGES)}"
        )
        logger.warning(OCR_STATUS_MESSAGE)
        return False

    OCR_AVAILABLE = True
    OCR_STATUS_MESSAGE = (
        f"Tesseract OCR {TESSERACT_VERSION} available at '{TESSERACT_PATH}' "
        f"(languages: {', '.join(TESSERACT_LANGUAGES) if TESSERACT_LANGUAGES else target_lang})."
    )
    logger.info(OCR_STATUS_MESSAGE)
    return True


# Run initialization on module load
init_ocr()


def _ocr_image(image_bytes: bytes) -> Tuple[str, float]:
    """Run OCR on a single image. Returns (text, confidence)."""
    if not OCR_AVAILABLE or not settings.OCR_ENABLED:
        return "", 0.0
    try:
        from PIL import Image
        import pytesseract

        if TESSERACT_PATH:
            pytesseract.pytesseract.tesseract_cmd = TESSERACT_PATH

        img = Image.open(io.BytesIO(image_bytes))
        data = pytesseract.image_to_data(
            img,
            lang=settings.OCR_LANGUAGE,
            output_type=pytesseract.Output.DICT,
        )
        texts = []
        confs = []
        for t, c in zip(data["text"], data["conf"]):
            try:
                conf_val = float(c)
                if conf_val > 30 and t.strip():
                    texts.append(t.strip())
                    confs.append(conf_val)
            except (ValueError, TypeError):
                continue

        text = " ".join(texts).strip()
        confidence = (sum(confs) / len(confs) / 100.0) if confs else 0.0
        return text, confidence
    except Exception as e:
        logger.error(f"OCR failed: {e}")
        return "", 0.0


# ── PDF extraction ─────────────────────────────────────────────

def _extract_page_text_reading_order(page) -> str:
    """
    Extract text from a PDF page preserving natural column reading order.
    Detects two-column layouts and sorts left column top-to-bottom,
    then right column top-to-bottom, avoiding interleaved lines.
    """
    try:
        blocks = [b for b in page.get_text("blocks") if b[6] == 0 and b[4].strip()]
        if not blocks:
            return ""
        page_width = page.rect.width
        midpoint = page_width / 2.0
        left_blocks = [b for b in blocks if b[2] <= midpoint + 25]
        right_blocks = [b for b in blocks if b[0] >= midpoint - 25]
        # Multi-column layout test: substantial non-overlapping content across midpoint
        if len(left_blocks) >= 2 and len(right_blocks) >= 2 and (len(left_blocks) + len(right_blocks)) >= len(blocks) * 0.75:
            left_blocks.sort(key=lambda b: (b[1], b[0]))
            right_blocks.sort(key=lambda b: (b[1], b[0]))
            return "\n".join(b[4].strip() for b in left_blocks) + "\n\n" + "\n".join(b[4].strip() for b in right_blocks)

        # Single-column reading order: top-to-bottom with 6pt line clustering
        blocks.sort(key=lambda b: (round(b[1] / 6) * 6, b[0]))
        return "\n".join(b[4].strip() for b in blocks)
    except Exception:
        return page.get_text("text").strip()


def extract_pdf(file_path: str, file_name: str) -> ExtractionResult:
    """Extract text from a PDF file using PyMuPDF with reading-order preservation and OCR fallback."""
    result = ExtractionResult()
    try:
        import fitz  # PyMuPDF
    except ImportError:
        result.errors.append("PyMuPDF not installed. Cannot extract PDF.")
        return result

    try:
        doc = fitz.open(file_path)
        result.total_pages = len(doc)

        for page_num in range(len(doc)):
            page = doc[page_num]
            try:
                text = _extract_page_text_reading_order(page)
                stripped = text.strip() if text else ""
                images = page.get_images(full=True)
                has_images = len(images) > 0

                # Determine if page requires OCR:
                # Scanned page has embedded image(s) and lacks substantial digital text (< 50 chars)
                # A page without images is never treated as requiring OCR
                needs_ocr = has_images and len(stripped) < 50

                if needs_ocr:
                    result.ocr_needed_pages.append(page_num + 1)
                    # Likely image-based — attempt OCR
                    if OCR_AVAILABLE and settings.OCR_ENABLED:
                        mat = fitz.Matrix(200 / 72, 200 / 72)
                        pix = page.get_pixmap(matrix=mat, alpha=False)
                        img_bytes = pix.tobytes("png")
                        ocr_text, confidence = _ocr_image(img_bytes)
                        if ocr_text:
                            result.ocr_pages += 1
                            result.ocr_used = True
                            combined_text = ocr_text if not stripped else f"{stripped}\n{ocr_text}"
                            result.pages.append(ExtractedPage(
                                page_number=page_num + 1,
                                text=combined_text,
                                source_document=file_name,
                                ocr_used=True,
                                is_scanned=True,
                                confidence=confidence,
                            ))
                            result.processed_pages += 1
                        else:
                            if stripped:
                                result.pages.append(ExtractedPage(
                                    page_number=page_num + 1,
                                    text=stripped,
                                    source_document=file_name,
                                    ocr_used=False,
                                    is_scanned=has_images,
                                    confidence=None,
                                ))
                                result.processed_pages += 1
                                result.warnings.append(
                                    f"Page {page_num + 1}: Image detected; OCR yielded no additional text. Digital text preserved."
                                )
                            else:
                                result.warnings.append(
                                    f"Page {page_num + 1}: Scanned / image-based page detected but OCR produced empty text."
                                )
                                result.ocr_failed_pages.append(page_num + 1)
                                result.failed_pages += 1
                    else:
                        if stripped:
                            # Digital text is available, preserve it
                            result.pages.append(ExtractedPage(
                                page_number=page_num + 1,
                                text=stripped,
                                source_document=file_name,
                                ocr_used=False,
                                is_scanned=has_images,
                                confidence=None,
                            ))
                            result.processed_pages += 1
                            result.warnings.append(
                                f"Page {page_num + 1}: Digital text preserved ({len(stripped)} chars). Page contains images but OCR is unavailable on this host."
                            )
                        else:
                            result.warnings.append(
                                f"Page {page_num + 1}: Scanned / image-based page detected with no selectable digital text. OCR is unavailable on this host."
                            )
                            result.ocr_failed_pages.append(page_num + 1)
                            result.failed_pages += 1
                            if not result.ocr_instructions:
                                result.ocr_instructions = (
                                    "Tesseract OCR binary is not installed on the system. "
                                    "To enable OCR extraction for scanned documents, install Tesseract OCR "
                                    "(e.g. from https://github.com/UB-Mannheim/tesseract/wiki on Windows) "
                                    "and ensure 'tesseract' is accessible in the system PATH."
                                )
                elif not stripped:
                    # Page has no text and no images (blank page)
                    result.pages.append(ExtractedPage(
                        page_number=page_num + 1,
                        text="",
                        source_document=file_name,
                        ocr_used=False,
                        is_scanned=False,
                        confidence=None,
                    ))
                    result.processed_pages += 1
                    result.warnings.append(f"Page {page_num + 1}: Blank page detected.")
                else:
                    result.pages.append(ExtractedPage(
                        page_number=page_num + 1,
                        text=text,
                        source_document=file_name,
                        ocr_used=False,
                        is_scanned=False,
                        confidence=None,
                    ))
                    result.processed_pages += 1
            except Exception as page_err:
                result.failed_pages += 1
                result.errors.append(f"Page {page_num + 1}: {str(page_err)}")

        doc.close()
        # Compute genuine confidence score:
        # For OCR pages: average confidence of OCR results.
        # For purely digital text: None (deterministic digital decoding, not statistical OCR).
        ocr_confs = [p.confidence for p in result.pages if p.ocr_used and p.confidence is not None]
        if ocr_confs:
            result.confidence_score = round(sum(ocr_confs) / len(ocr_confs), 4)
        else:
            result.confidence_score = None

    except Exception as e:
        result.errors.append(f"PDF extraction failed: {str(e)}")
        result.confidence_score = 0.0

    return result


# ── Chapter / Table-of-Contents heading extraction ─────────────

_TOC_HEADER_RE = re.compile(
    r"\b(contents?|table\s+of\s+contents?|index|course\s+content)\b",
    re.IGNORECASE,
)

_TOC_EXCLUDE_WORDS = {
    "total", "grand total", "answers", "key answers", "answers / solutions",
    "model question paper", "model paper", "appendix", "glossary", "index",
    "sl. no.", "sl.no.", "s. no.", "unit", "page no.", "page", "not to be republished",
    "acknowledgements", "preface", "foreword", "committee", "textbook development",
    "part - 1", "part - 2", "part i", "part ii", "chapter", "contents", "chapter name",
    "ncert chapter number", "ncert"
}

_CHAPTER_BODY_RE = re.compile(
    r"""(?:^|[-–—:\s])(?:chapter|unit|module|lesson|section|part)\s*([0-9]+|[ivxlc]+)(?:[:\-–—.\s]+(.*))?$""",
    re.IGNORECASE,
)

_SUBSECTION_RE = re.compile(
    r"^(?:([0-9]+\.[0-9]+(?:\.[0-9]+)?)\s+([A-Za-z0-9\s,\-–()'\":]{3,80})|(?:topic|subtopic|section)\s*([0-9ivxlc]+)?[:.\s-]+([A-Za-z0-9\s,\-–()'\":]{3,80}))",
    re.MULTILINE,
)

_BACK_MATTER_RE = re.compile(
    r"^(?:answers|key\s+answers|appendix|glossary|model\s+question\s+paper)\b",
    re.IGNORECASE,
)


def _extract_objectives_from_text(page_text: str) -> List[str]:
    """
    Look for 'After studying this unit/chapter you can' or 'Learning Objectives:'
    and extract individual objectives cleanly.
    """
    m = re.search(
        r"After studying this (?:unit|chapter|lesson) you can,?\s*\n(.*?)(?=\n\s*(?:Example|Revision|Exercise|Activity|You have|Let us|@KTBS|Chapter|Unit|\n\n\n|\Z))",
        page_text,
        re.DOTALL | re.IGNORECASE,
    )
    if not m:
        m = re.search(
            r"Learning\s+Objectives?:?\s*\n(.*?)(?=\n\s*(?:Example|Revision|Exercise|Activity|\n\n\n|\Z))",
            page_text,
            re.DOTALL | re.IGNORECASE,
        )

    if not m:
        return []

    raw = m.group(1)
    tokens = re.split(r"(?:\n\s*|\s+)[wn■•\-\*\d\.\)][\s\t]+", raw)
    objs = []
    for t in tokens:
        clean = re.sub(r"^[wn■•\-\*\d\.\)]\s*", "", t.strip()).strip()
        clean = re.sub(r"[,;.]\s*$", "", clean).strip()
        clean = " ".join(clean.split())
        if len(clean) > 8 and not clean.lower().startswith("after studying"):
            objs.append(clean[0].upper() + clean[1:])

    return objs


def _extract_subsections_from_pages(
    page_map: Dict[int, str],
    start_page: int,
    end_page: int,
    chapter_num: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """
    Extract numbered sections (e.g. 1.1, 1.2, 1.2.1) and named topics from chapter pages.
    Stitches multi-line broken headings and cleans OCR/PDF font stutters.
    """
    subsections = []
    seen = set()

    for p in range(start_page, min(end_page + 1, max(page_map.keys()) + 1)):
        text = page_map.get(p, "")
        lines = [l.strip() for l in text.split("\n") if l.strip()]

        for l_idx, line in enumerate(lines):
            m = re.match(r"^([0-9]+\.[0-9]+(?:\.[0-9]+)?)\s+(.+)$", line)
            if not m:
                m = re.match(r"^(?:topic|subtopic|section)\s*([0-9ivxlc]+)?[:.\s-]+(.+)$", line, re.I)

            if m:
                sec_num = m.group(1) or ""
                sec_title = m.group(2).strip()

                # Stitch broken multi-line headings (e.g. "1.1 CHEMIC" + "AL EQUATIONS" -> "1.1 CHEMICAL EQUATIONS")
                if len(sec_title.split()) <= 3 and l_idx + 1 < len(lines):
                    next_l = lines[l_idx + 1]
                    if len(next_l) > 2 and next_l[0].isupper() and not re.match(r"^[0-9]+\.", next_l):
                        if next_l.isupper() == sec_title.isupper():
                            # Check if word was hyphenated or broken mid-word
                            if not sec_title.endswith(("-", " ")) and next_l.startswith(("AL ", "TIONS", "ING ")):
                                sec_title = sec_title + next_l
                            else:
                                sec_title = f"{sec_title} {next_l}"

                # Clean duplicate repeated stutters
                sec_title = re.sub(r"\b(\w+)(?:\s+\1\b)+", r"\1", sec_title, flags=re.I)
                sec_title = re.sub(r"\s+", " ", sec_title).strip()

                # Filter out questions, noise, or excluded phrases
                if len(sec_title) < 4 or sec_title.endswith(("?", ".")) or sec_title.lower() in _TOC_EXCLUDE_WORDS:
                    continue

                # If chapter number is known, ensure prefix matches (e.g. chapter 1 -> section 1.X)
                if chapter_num and sec_num and str(chapter_num).isdigit():
                    if not sec_num.startswith(f"{chapter_num}."):
                        continue

                key = sec_title.lower()
                if key not in seen:
                    seen.add(key)
                    subsections.append({
                        "number": sec_num,
                        "name": sec_title,
                        "page": p,
                    })

    return subsections


def _derive_topics_from_structure(
    unit_title: str,
    objectives: List[str],
    subsections: List[Dict[str, Any]],
    chapter_text: str = "",
) -> List[Dict[str, Any]]:
    """
    Derives topics adhering strictly to actual document structure:
    Priority 1: Objectives (for primary/elementary curricula like Karnataka Class 5).
    Priority 2: Numbered sections (for secondary/higher textbooks like Class 10 Science).
    Priority 3: Structural headings / bullet topics.
    Never creates arbitrary generic placeholders like 'Concepts of X'.
    """
    topics = []

    # Priority 1: Objectives (if present)
    if objectives:
        for o in objectives:
            t_name = re.sub(
                r"^(?:read and write|recognise|recognize|expand|arrange|write|add|subtract|solve|explain|identify|measure|construct|acquire|collect|represent|estimate|simplify|find|draw|compare)\s+",
                "",
                o,
                flags=re.IGNORECASE,
            ).strip()
            topic_title = (t_name[0].upper() + t_name[1:]) if len(t_name) > 3 else o
            topic_title = re.sub(r"[,;.]$", "", topic_title).strip()
            topics.append({
                "name": topic_title,
                "description": o,
                "learning_objectives": [o],
                "subtopics": [],
            })
        return topics

    # Priority 2: Numbered subheadings (e.g. 1.1, 1.2)
    if subsections:
        for sec in subsections:
            s_name = sec["name"]
            # Clean numbered prefix if inside name
            clean_name = re.sub(r"^[0-9.]+\s*", "", s_name).strip()
            title = (clean_name[0].upper() + clean_name[1:]) if clean_name else s_name
            topics.append({
                "name": title,
                "section_number": sec.get("number"),
                "description": f"Section {sec.get('number', '')}: {title}".strip(),
                "learning_objectives": [f"Understand principles and applications of {title}"],
                "subtopics": [],
            })
        return topics

    # Priority 3: Extract structural headings from first 2 pages
    lines = [l.strip() for l in chapter_text.split("\n") if l.strip()]
    found_headings = []
    for line in lines[:30]:
        # Heading lines: short, not ending in period, title case or uppercase
        if 4 < len(line) < 55 and not line.endswith((".", ":", "?", ";")):
            if line.isupper() or (line[0].isupper() and len(line.split()) <= 6):
                if line.lower() not in _TOC_EXCLUDE_WORDS and not re.match(r"^(?:page|chapter|unit)\b", line, re.I):
                    found_headings.append(line.title() if line.isupper() else line)

    if found_headings:
        for h in found_headings[:5]:
            topics.append({
                "name": h,
                "description": f"Core topic: {h}",
                "learning_objectives": [f"Study concepts and applications of {h}"],
                "subtopics": [],
            })
        return topics

    # Fallback: specific title-based topic
    topics.append({
        "name": unit_title,
        "description": f"Curriculum content of {unit_title}",
        "learning_objectives": [f"Understand foundational principles of {unit_title}"],
        "subtopics": [],
    })
    return topics


def extract_chapter_headings(
    pages: List[ExtractedPage],
    file_path: Optional[str] = None,
) -> ChapterExtractionResult:
    """
    Extract chapter/unit headings, page ranges, and learning objectives.

    Strategies:
    1. Table-of-Contents parsing (multi-line table, single-line format, multi-part textbooks)
    2. Explicit/Inferred page boundary detection with back-matter validation
    3. Structural topic extraction (objectives, numbered subsections 1.1/1.2, heading hierarchy)
    4. Fallback to document body pattern scan & font-size detection
    """
    result = ChapterExtractionResult()
    raw_toc_entries = []
    num_re = re.compile(r"^(?:(?:chapter|unit|sl\.?\s*no\.?|s\.?\s*no\.?)\s*)?([0-9]+|[ivxlc]+)[.)]?$", re.IGNORECASE)
    page_range_re = re.compile(r"^[0-9]+(?:\s*[-–—]\s*[0-9]+)?$")
    in_toc_sequence = False

    # ── Stage 1: Detect and parse TOC pages ────────────────────
    for p in pages:
        # Check first 30 pages for TOC
        if p.page_number > 30 and not in_toc_sequence:
            continue

        lines = [l.strip() for l in p.text.split("\n") if l.strip()]
        has_toc_header = any(_TOC_HEADER_RE.search(l) for l in lines[:15])
        has_cols = any(l.lower() in ["unit", "chapter", "sl. no.", "sl.no.", "s. no.", "chapter name"] for l in lines[:15]) and any("page" in l.lower() for l in lines[:15])

        # A valid TOC page must have column headers ("Unit/Chapter/Sl.No." and "Page") alongside a TOC header,
        # or continue an active multi-page TOC sequence.
        is_toc = (has_toc_header and has_cols) or (in_toc_sequence and (has_cols or has_toc_header))
        if not is_toc:
            if in_toc_sequence:
                # TOC sequence ended! Stop scanning further pages
                break
            continue

        in_toc_sequence = True
        result.toc_pages.append(p.page_number)

        i = 0
        current_part = None
        page_entries = []

        while i < len(lines):
            line = lines[i]
            if re.match(r"^part\s+[0-9ivxlc\-]+", line, re.I):
                current_part = line.strip()
                i += 1
                continue

            if line.lower() in _TOC_EXCLUDE_WORDS or line.lower().startswith("total"):
                i += 1
                continue

            # Roman Numeral S.No + Chapter N + Title + Page range (NCERT layout)
            if re.match(r"^[ivxlc]+$", line, re.I) and i + 2 < len(lines) and re.match(r"^chapter\s*([0-9]+)", lines[i+1], re.I):
                c_num = re.match(r"^chapter\s*([0-9]+)", lines[i+1], re.I).group(1)
                title_cand = lines[i+2].strip()
                p_start, p_end = None, None
                adv = 3
                if i + 3 < len(lines) and page_range_re.match(lines[i+3]):
                    pm = re.match(r"^([0-9]+)(?:\s*[-–—]\s*([0-9]+))?", lines[i+3])
                    if pm:
                        p_start = int(pm.group(1))
                        p_end = int(pm.group(2)) if pm.group(2) else None
                    adv = 4
                page_entries.append({
                    "number": c_num,
                    "title": title_cand,
                    "part": current_part,
                    "book_page_start": p_start,
                    "book_page_end": p_end,
                    "toc_pdf_page": p.page_number,
                })
                i += adv
                continue

            # Multi-line table entry: line i is number, line i+1 is title, line i+2 is page range
            m_num = num_re.match(line)
            if m_num and i + 1 < len(lines):
                num_val = m_num.group(1)
                title_cand = lines[i + 1].strip()
                if (
                    not num_re.match(title_cand)
                    and not re.match(r"^part\s+", title_cand, re.I)
                    and title_cand.lower() not in _TOC_EXCLUDE_WORDS
                    and not title_cand.lower().startswith("total")
                    and len(title_cand) > 2
                ):
                    p_start = None
                    p_end = None
                    adv = 2
                    if i + 2 < len(lines) and page_range_re.match(lines[i + 2]):
                        pm = re.match(r"^([0-9]+)(?:\s*[-–—]\s*([0-9]+))?", lines[i + 2])
                        if pm:
                            p_start = int(pm.group(1))
                            p_end = int(pm.group(2)) if pm.group(2) else None
                        adv = 3
                    page_entries.append({
                        "number": num_val,
                        "title": title_cand,
                        "part": current_part,
                        "book_page_start": p_start,
                        "book_page_end": p_end,
                        "toc_pdf_page": p.page_number,
                    })
                    i += adv
                    continue

            # Single-line entry: "1. 5-digit numbers 1-15" or "Unit 1: Title"
            m_single = re.match(r"^(?:(?:chapter|unit|module)\s*([0-9ivxlc]+)[:.\s-]+|([0-9]+)[.)]\s+)(.+?)(?:\s+([0-9]+(?:\s*[-–—]\s*[0-9]+)?))?$", line, re.I)
            if m_single:
                c_num = m_single.group(1) or m_single.group(2)
                c_title = m_single.group(3).strip()
                c_title = re.sub(r"\.{2,}.*$", "", c_title).strip()
                p_range = m_single.group(4)
                p_start = None
                p_end = None
                if p_range:
                    pm = re.match(r"^([0-9]+)(?:\s*[-–—]\s*([0-9]+))?", p_range)
                    if pm:
                        p_start = int(pm.group(1))
                        p_end = int(pm.group(2)) if pm.group(2) else None
                if len(c_title) > 2 and c_title.lower() not in _TOC_EXCLUDE_WORDS:
                    page_entries.append({
                        "number": c_num,
                        "title": c_title,
                        "part": current_part,
                        "book_page_start": p_start,
                        "book_page_end": p_end,
                        "toc_pdf_page": p.page_number,
                    })
            i += 1

        if len(page_entries) >= 1:
            raw_toc_entries.extend(page_entries)

    # Deduplicate entries
    unique_chapters = []
    seen = set()
    for e in raw_toc_entries:
        key = e["title"].lower().strip()
        if key not in seen and key not in _TOC_EXCLUDE_WORDS and not key.startswith("total"):
            seen.add(key)
            unique_chapters.append(e)

    # ── Stage 2: Calibrate offset & determine page boundaries ──
    if len(unique_chapters) >= 1:
        logger.info(f"[ChapterExtract] Found {len(unique_chapters)} chapters from TOC.")
        first_ch = unique_chapters[0]
        calibrated_offset = None
        if first_ch.get("book_page_start") is not None:
            bp = first_ch["book_page_start"]
            toc_p = first_ch["toc_pdf_page"]
            for p in pages:
                if toc_p <= p.page_number <= min(toc_p + 25, len(pages)):
                    p_text = p.text.lower()
                    if (
                        first_ch["title"].lower() in p_text
                        or "unit - 1" in p_text
                        or "unit 1" in p_text
                        or "chapter - 1" in p_text
                        or "chapter 1" in p_text
                    ):
                        calibrated_offset = p.page_number - bp
                        break

        if calibrated_offset is None:
            calibrated_offset = 0

        page_map = {p.page_number: p.text for p in pages}
        total_doc_pages = len(pages)

        # Detect start of back matter (Answers, Appendix, etc.)
        back_matter_page = None
        for p in pages[int(total_doc_pages * 0.7):]:
            lines = [l.strip() for l in p.text.split("\n") if l.strip()]
            if any(_BACK_MATTER_RE.search(l) for l in lines[:10]):
                back_matter_page = p.page_number
                break

        for idx, ch in enumerate(unique_chapters):
            bp_start = ch.get("book_page_start")
            bp_end = ch.get("book_page_end")

            pdf_start = (bp_start + calibrated_offset) if bp_start else ch["toc_pdf_page"]
            boundary_type = "explicit" if bp_end is not None else "inferred"

            if bp_end is not None:
                pdf_end = bp_end + calibrated_offset
            elif idx + 1 < len(unique_chapters) and unique_chapters[idx + 1].get("book_page_start"):
                next_bp = unique_chapters[idx + 1]["book_page_start"]
                pdf_end = (next_bp + calibrated_offset) - 1
            else:
                # Last chapter
                max_allowed = (back_matter_page - 1) if back_matter_page else total_doc_pages
                pdf_end = min(max_allowed, pdf_start + 35)

            # Extract objectives and numbered subsections for this chapter
            combined_start_text = page_map.get(pdf_start, "") + "\n" + page_map.get(pdf_start + 1, "")
            objs = _extract_objectives_from_text(combined_start_text)
            subsections = _extract_subsections_from_pages(page_map, pdf_start, pdf_end, ch.get("number"))
            topics = _derive_topics_from_structure(ch["title"], objs, subsections, combined_start_text)

            result.chapters.append(ChapterHeading(
                chapter_number=str(ch.get("number", idx + 1)),
                title=ch["title"],
                part=ch.get("part"),
                book_page_start=bp_start,
                book_page_end=bp_end,
                pdf_page_start=pdf_start,
                pdf_page_end=pdf_end,
                boundary_type=boundary_type,
                toc_page=ch.get("toc_pdf_page"),
                learning_objectives=objs if objs else [f"Master principles of {ch['title']}"],
                topics=topics,
                subsections=subsections,
                confidence=0.95,
            ))

        result.detection_method = "toc_parse"
        result.confidence_level = "high"
        result.confidence_score = 0.95
        result.requires_review = False
        return result

    # ── Stage 3: Document body scan across ExtractedPage ──────
    logger.info("[ChapterExtract] TOC not found; attempting document body pattern scan …")
    detected_headings = []
    seen = set()

    for p in pages:
        lines = [l.strip() for l in p.text.split("\n") if l.strip()]
        for l_idx, line in enumerate(lines):
            # 1. Single line: "Unit 1: Chemical Reactions" or "Class 10 Science - Unit 1: Chemistry"
            m = _CHAPTER_BODY_RE.search(line)
            if m:
                c_num = m.group(1)
                c_title = (m.group(2) or "").strip()
                # 2. Multi-line: "Unit 1" on line l_idx, title on line l_idx + 1
                if not c_title and l_idx + 1 < len(lines):
                    next_l = lines[l_idx + 1]
                    if len(next_l) > 3 and not re.match(r"^(?:topic|section|chapter|unit)\b", next_l, re.I):
                        c_title = next_l

                if c_title and len(c_title) > 2 and c_title.lower() not in seen:
                    seen.add(c_title.lower())
                    detected_headings.append({
                        "number": c_num,
                        "title": c_title,
                        "pdf_page": p.page_number,
                    })

    if detected_headings:
        page_map = {p.page_number: p.text for p in pages}
        total_doc_pages = len(pages)

        for idx, h in enumerate(detected_headings):
            pdf_start = h["pdf_page"]
            if idx + 1 < len(detected_headings):
                pdf_end = max(pdf_start, detected_headings[idx + 1]["pdf_page"] - 1)
                b_type = "inferred"
            else:
                pdf_end = min(total_doc_pages, pdf_start + 15)
                b_type = "inferred"

            combined_text = page_map.get(pdf_start, "") + "\n" + page_map.get(pdf_start + 1, "")
            objs = _extract_objectives_from_text(combined_text)
            subsections = _extract_subsections_from_pages(page_map, pdf_start, pdf_end, h.get("number"))
            topics = _derive_topics_from_structure(h["title"], objs, subsections, combined_text)

            result.chapters.append(ChapterHeading(
                chapter_number=h["number"],
                title=h["title"],
                pdf_page_start=pdf_start,
                pdf_page_end=pdf_end,
                boundary_type=b_type,
                learning_objectives=objs if objs else [f"Master concepts of {h['title']}"],
                topics=topics,
                subsections=subsections,
                confidence=0.80,
            ))

        result.detection_method = "body_heading_scan"
        result.confidence_level = "medium"
        result.confidence_score = 0.80
        result.requires_review = False
        return result

    # ── Stage 4: Extraction failed ────────────────────────────
    result.detection_method = "none"
    result.confidence_level = "low"
    result.confidence_score = 0.20
    result.requires_review = True
    result.warnings.append(
        "No curriculum chapter structure could be reliably detected from document. "
        "Teacher review required."
    )
    logger.warning("[ChapterExtract] No chapters could be detected.")
    return result


# ── DOCX extraction ────────────────────────────────────────────

def extract_docx(file_path: str, file_name: str) -> ExtractionResult:
    """Extract text from a Word document."""
    result = ExtractionResult()
    try:
        from docx import Document
    except ImportError:
        result.errors.append("python-docx not installed.")
        return result

    try:
        doc = Document(file_path)
        # Group paragraphs into virtual "pages" of ~40 paragraphs
        all_paragraphs = [p.text.strip() for p in doc.paragraphs if p.text.strip()]
        PAGE_SIZE = 40
        total = len(all_paragraphs)
        result.total_pages = max(1, (total + PAGE_SIZE - 1) // PAGE_SIZE)

        for i in range(result.total_pages):
            chunk_paragraphs = all_paragraphs[i * PAGE_SIZE: (i + 1) * PAGE_SIZE]
            text = "\n".join(chunk_paragraphs)
            if text:
                result.pages.append(ExtractedPage(
                    page_number=i + 1,
                    text=text,
                    source_document=file_name,
                ))
                result.processed_pages += 1
            else:
                result.failed_pages += 1
    except Exception as e:
        result.errors.append(f"DOCX extraction failed: {str(e)}")

    return result


# ── PPTX extraction ────────────────────────────────────────────

def extract_pptx(file_path: str, file_name: str) -> ExtractionResult:
    """Extract text from a PowerPoint file."""
    result = ExtractionResult()
    try:
        from pptx import Presentation
    except ImportError:
        result.errors.append("python-pptx not installed.")
        return result

    try:
        prs = Presentation(file_path)
        result.total_pages = len(prs.slides)

        for slide_num, slide in enumerate(prs.slides, 1):
            texts = []
            for shape in slide.shapes:
                if shape.has_text_frame:
                    for para in shape.text_frame.paragraphs:
                        line = " ".join(r.text for r in para.runs).strip()
                        if line:
                            texts.append(line)
            text = "\n".join(texts)
            if text:
                result.pages.append(ExtractedPage(
                    page_number=slide_num,
                    text=text,
                    source_document=file_name,
                ))
                result.processed_pages += 1
            else:
                result.warnings.append(f"Slide {slide_num}: No text content.")
                result.failed_pages += 1
    except Exception as e:
        result.errors.append(f"PPTX extraction failed: {str(e)}")

    return result


# ── TXT extraction ─────────────────────────────────────────────

def extract_txt(file_path: str, file_name: str) -> ExtractionResult:
    """Extract text from a plain text file."""
    result = ExtractionResult()
    try:
        with open(file_path, "r", encoding="utf-8", errors="replace") as f:
            content = f.read()
        lines = [l.strip() for l in content.split("\n") if l.strip()]
        PAGE_SIZE = 80
        result.total_pages = max(1, (len(lines) + PAGE_SIZE - 1) // PAGE_SIZE)

        for i in range(result.total_pages):
            chunk_lines = lines[i * PAGE_SIZE: (i + 1) * PAGE_SIZE]
            text = "\n".join(chunk_lines)
            if text:
                result.pages.append(ExtractedPage(
                    page_number=i + 1,
                    text=text,
                    source_document=file_name,
                ))
                result.processed_pages += 1

    except Exception as e:
        result.errors.append(f"TXT extraction failed: {str(e)}")

    return result


# ── Main dispatcher ────────────────────────────────────────────

def extract_document(file_path: str, file_name: str, mime_type: str) -> ExtractionResult:
    """
    Dispatch to the appropriate extractor based on MIME type.
    Returns an ExtractionResult regardless of success/failure.
    """
    logger.info(f"Extracting document: {file_name} ({mime_type})")

    mime_map = {
        "application/pdf": extract_pdf,
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document": extract_docx,
        "application/msword": extract_docx,
        "application/vnd.openxmlformats-officedocument.presentationml.presentation": extract_pptx,
        "application/vnd.ms-powerpoint": extract_pptx,
        "text/plain": extract_txt,
    }

    extractor = mime_map.get(mime_type)
    if not extractor:
        result = ExtractionResult()
        result.errors.append(f"Unsupported file type: {mime_type}")
        return result

    return extractor(file_path, file_name)


# ── Text chunking ──────────────────────────────────────────────

def _clean_text(text: str) -> str:
    """Normalise whitespace, remove non-printable chars."""
    text = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", " ", text)
    text = re.sub(r" +", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def chunk_pages(
    pages: List[ExtractedPage],
    chunk_size: int = None,
    overlap: int = None,
) -> List[TextChunk]:
    """
    Split extracted pages into overlapping word-based chunks.
    Preserves page number references.
    """
    chunk_size = chunk_size or settings.CHUNK_SIZE
    overlap = overlap or settings.CHUNK_OVERLAP

    # Flatten all pages into a single word list with page tracking
    word_page_pairs = []  # (word, page_number, source_document)
    for page in pages:
        clean = _clean_text(page.text)
        words = clean.split()
        for w in words:
            word_page_pairs.append((w, page.page_number, page.source_document))

    if not word_page_pairs:
        return []

    chunks = []
    idx = 0
    chunk_index = 0

    while idx < len(word_page_pairs):
        end = min(idx + chunk_size, len(word_page_pairs))
        chunk_words = word_page_pairs[idx:end]
        text = " ".join(w for w, _, _ in chunk_words)
        page_start = chunk_words[0][1]
        page_end = chunk_words[-1][1]
        source = chunk_words[0][2]

        chunks.append(TextChunk(
            text=text,
            chunk_index=chunk_index,
            source_document=source,
            page_number=page_start,
            page_end=page_end,
            word_count=len(chunk_words),
        ))
        chunk_index += 1

        # Advance by chunk_size - overlap (sliding window)
        idx += max(1, chunk_size - overlap)

    logger.info(f"Created {len(chunks)} chunks from {len(pages)} pages.")
    return chunks
