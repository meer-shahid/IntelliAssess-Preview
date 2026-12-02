"""
╔══════════════════════════════════════════════════════════════════════╗
║  IntelliAssess — Algorithm 1: OCR-Based Content Extraction         ║
║                                                                      ║
║  Standalone console entry point.                                     ║
║  Run from ai-service/:                                               ║
║      python -m algorithms.algorithm_01_ocr                           ║
║                                                                      ║
║  Reuses the existing extraction service layer.                       ║
║  Does NOT modify Algorithm 2 or any other pipeline component.        ║
╚══════════════════════════════════════════════════════════════════════╝
"""

import io
import json
import os
import re
import sys
import time
from dataclasses import asdict
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

# ---------------------------------------------------------------------------
# Terminal & Console Encoding Setup
# Ensure standard streams and Windows console use UTF-8 so Unicode characters
# (mathematical symbols, dashes, quotes, bullets, Indic text) are displayed
# accurately without mojibake (e.g. â€“, â€¢, â€œ).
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
# Ensure the ai-service root is on sys.path so "services.*" imports work
# when this module is invoked with  python -m algorithms.algorithm_01_ocr
# ---------------------------------------------------------------------------
_AI_SERVICE_ROOT = str(Path(__file__).resolve().parent.parent)
if _AI_SERVICE_ROOT not in sys.path:
    sys.path.insert(0, _AI_SERVICE_ROOT)

# ---------------------------------------------------------------------------
# Import existing extraction service (reuse, do NOT duplicate)
# ---------------------------------------------------------------------------
from services.document_extractor import (
    ExtractionResult,
    ExtractedPage,
    extract_pdf,
    extract_docx,
    extract_pptx,
    extract_txt,
    OCR_AVAILABLE,
    PYTESSERACT_INSTALLED,
    TESSERACT_BINARY_FOUND,
    TESSERACT_VERSION,
    TESSERACT_LANGUAGES,
    TESSERACT_PATH,
    OCR_STATUS_MESSAGE,
    _ocr_image,
)

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------
SUPPORTED_EXTENSIONS: Dict[str, str] = {
    ".pdf":  "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".doc":  "application/msword",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".ppt":  "application/vnd.ms-powerpoint",
    ".txt":  "text/plain",
    ".png":  "image/png",
    ".jpg":  "image/jpeg",
    ".jpeg": "image/jpeg",
}

OUTPUT_DIR = Path(_AI_SERVICE_ROOT) / "outputs"
CONTENT_FILE = "extracted_content.json"
REPORT_FILE = "extraction_report.json"

# ANSI colour helpers (graceful fallback if unsupported)
try:
    os.system("")  # enable ANSI on Windows
except Exception:
    pass

GREEN  = "\033[92m"
YELLOW = "\033[93m"
RED    = "\033[91m"
CYAN   = "\033[96m"
BOLD   = "\033[1m"
RESET  = "\033[0m"


# ═══════════════════════════════════════════════════════════════════
#  Unicode Mojibake Repair & Text Normalization
# ═══════════════════════════════════════════════════════════════════

def fix_mojibake(text: str) -> str:
    """
    Safely repairs known CP1252 / ISO-8859-1 misdecoded UTF-8 sequences.
    This replaces corrupted byte sequences with their true intended Unicode characters
    without damaging valid text or Indian / Asian language scripts.
    """
    if not text:
        return ""

    mojibake_map = {
        "â€“": "–",    # en-dash (U+2013)
        "â€”": "—",    # em-dash (U+2014)
        "â€˜": "‘",    # left single quotation mark (U+2018)
        "â€™": "’",    # right single quotation mark (U+2019)
        "â€œ": "“",    # left double quotation mark (U+201C)
        "â€\x9d": "”", # right double quotation mark with control byte
        "â€\x9c": "“",
        "â€\x98": "‘",
        "â€\x99": "’",
        "â€\x94": "—",
        "â€\x93": "–",
        "â€¢": "•",    # bullet (U+2022)
        "â€¦": "…",    # horizontal ellipsis (U+2026)
        "âˆ’": "−",    # minus sign (U+2212)
        "âˆž": "∞",    # infinity (U+221E)
        "â‰¤": "≤",    # less-than or equal (U+2264)
        "â‰¥": "≥",    # greater-than or equal (U+2265)
        "â‰ ": "≠",    # not equal (U+2260)
        "â€°": "‰",    # per mille (U+2030)
        "Â°": "°",     # degree sign (U+00B0)
        "Â±": "±",     # plus-minus sign (U+00B1)
        "Â·": "·",     # middle dot (U+00B7)
        "Â½": "½",     # vulgar fraction one half (U+00BD)
        "Â¼": "¼",     # vulgar fraction one quarter (U+00BC)
        "Â¾": "¾",     # vulgar fraction three quarters (U+00BE)
        "Â²": "²",     # superscript 2 (U+00B2)
        "Â³": "³",     # superscript 3 (U+00B3)
        "Â©": "©",     # copyright sign (U+00A9)
        "Â®": "®",     # registered sign (U+00AE)
    }

    for bad, good in mojibake_map.items():
        if bad in text:
            text = text.replace(bad, good)

    return text


def clean_extracted_text(raw: str) -> str:
    """
    Clean and normalize extracted text while strictly preserving:
      - All meaningful mathematical expressions, symbols, numbers, and operators
      - Valid Unicode characters, punctuation, quotes, and bullets
      - Legitimate repeated lines in tables, exercises, and lists
      - Reading order and indentation intent
    Removes:
      - Non-printable ASCII control characters (keeping \n, \t, \r)
      - Trailing whitespace on lines
      - Excessive consecutive blank lines (collapsed to at most 2)
    Repairs:
      - Known CP-1252 / ISO-8859-1 mojibake sequences
    """
    if not raw:
        return ""

    # 1. Targeted repair of corrupted character sequences
    text = fix_mojibake(raw)

    # 2. Remove non-printable control characters (keep \n, \t, \r)
    text = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", " ", text)

    # 3. Normalize whitespace on each line without removing lines
    lines = text.split("\n")
    cleaned_lines: List[str] = []
    for line in lines:
        stripped_right = line.rstrip()
        # Collapse internal multiple spaces (2+) to single space while preserving indentation
        cleaned = re.sub(r"[ \t]{2,}", " ", stripped_right)
        cleaned_lines.append(cleaned)

    text = "\n".join(cleaned_lines)

    # 4. Collapse 3+ consecutive newlines into 2 (\n\n)
    text = re.sub(r"\n{3,}", "\n\n", text)

    return text.strip()


# ═══════════════════════════════════════════════════════════════════
#  Image extraction (PNG / JPG — standalone)
# ═══════════════════════════════════════════════════════════════════

def extract_image(file_path: str, file_name: str) -> ExtractionResult:
    """Extract text from a standalone image file using OCR."""
    result = ExtractionResult()
    result.total_pages = 1

    try:
        with open(file_path, "rb") as f:
            img_bytes = f.read()
    except Exception as e:
        result.errors.append(f"Could not read image file: {e}")
        result.failed_pages = 1
        return result

    if not OCR_AVAILABLE:
        result.warnings.append(
            "Page 1: Image file requires OCR but Tesseract is not available."
        )
        result.ocr_failed_pages.append(1)
        result.failed_pages = 1
        result.ocr_instructions = (
            "Tesseract OCR binary is not installed on this system. "
            "To enable OCR for image extraction:\n"
            "  1. Download from https://github.com/UB-Mannheim/tesseract/wiki (Windows)\n"
            "  2. Install and add the Tesseract directory to your system PATH\n"
            "  3. Restart the terminal and re-run this algorithm"
        )
        return result

    text, confidence = _ocr_image(img_bytes)
    if text:
        result.pages.append(ExtractedPage(
            page_number=1,
            text=text,
            source_document=file_name,
            ocr_used=True,
            is_scanned=True,
            confidence=confidence,
        ))
        result.processed_pages = 1
        result.ocr_used = True
        result.ocr_pages = 1
        result.confidence_score = confidence
    else:
        result.warnings.append("Page 1: OCR produced no readable text from this image.")
        result.ocr_failed_pages.append(1)
        result.failed_pages = 1

    return result


# ═══════════════════════════════════════════════════════════════════
#  Page-level result builder (Guarantees Complete 1..N Pages)
# ═══════════════════════════════════════════════════════════════════

def build_page_results(
    extraction: ExtractionResult,
    file_name: str,
    total_pages: int,
) -> List[Dict[str, Any]]:
    """
    Build enriched page-level result dictionaries.
    Guarantees every page from 1 to total_pages is represented exactly once.

    For every page:
      - page_number: int (1-based index)
      - extracted_text: str (normalized, cleaned text)
      - original_text: str (raw un-normalized text preserved separately)
      - text_was_cleaned: bool
      - extraction_method: str (pymupdf_text, ocr_tesseract, python_docx, etc.)
      - character_count: int
      - processing_status: str (success, empty, failed, error)
      - ocr_used: bool
      - is_scanned: bool
      - ocr_confidence: Optional[float] (actual OCR confidence, or None for digital text)
      - warnings: List[str]
    """
    # Index warnings by page number for quick lookup
    page_warnings: Dict[int, List[str]] = {}
    for w in extraction.warnings:
        m = re.match(r"Page (\d+):", w)
        if m:
            pn = int(m.group(1))
            page_warnings.setdefault(pn, []).append(w)

    # Index extracted pages by page number
    extracted_by_page: Dict[int, ExtractedPage] = {
        p.page_number: p for p in extraction.pages
    }

    page_results: List[Dict[str, Any]] = []
    num_pages_to_build = max(total_pages, len(extracted_by_page), extraction.total_pages)
    if num_pages_to_build == 0 and extraction.pages:
        num_pages_to_build = max(p.page_number for p in extraction.pages)

    for pn in range(1, num_pages_to_build + 1):
        if pn in extracted_by_page:
            page = extracted_by_page[pn]
            raw_text = page.text if page.text is not None else ""
            cleaned_text = clean_extracted_text(raw_text)

            # Determine extraction method
            if page.ocr_used:
                method = "ocr_tesseract"
            elif page.source_document.lower().endswith(".pdf"):
                method = "pymupdf_text"
            elif page.source_document.lower().endswith((".docx", ".doc")):
                method = "python_docx"
            elif page.source_document.lower().endswith((".pptx", ".ppt")):
                method = "python_pptx"
            elif page.source_document.lower().endswith(".txt"):
                method = "plain_text"
            elif page.source_document.lower().endswith((".png", ".jpg", ".jpeg")):
                method = "ocr_tesseract"
            else:
                method = "unknown"

            # Determine processing status
            if page.extraction_error:
                status = "error"
            elif len(cleaned_text) == 0:
                status = "empty"
            else:
                status = "success"

            entry: Dict[str, Any] = {
                "page_number": pn,
                "extracted_text": cleaned_text,
                "original_text": raw_text,
                "text_was_cleaned": (cleaned_text != raw_text),
                "extraction_method": method,
                "character_count": len(cleaned_text),
                "processing_status": status,
                "ocr_used": page.ocr_used,
                "is_scanned": page.is_scanned,
                # OCR confidence is only populated when OCR was actually performed
                "ocr_confidence": round(page.confidence, 4) if (page.ocr_used and page.confidence is not None) else None,
            }

            if page.extraction_error:
                entry["error"] = page.extraction_error

            warnings_for_page = page_warnings.get(pn, [])
            if warnings_for_page:
                entry["warnings"] = warnings_for_page

            page_results.append(entry)

        else:
            # Page was NOT in extracted pages (e.g. failed OCR, missing page, extraction failure)
            is_ocr_failed = pn in extraction.ocr_failed_pages
            entry = {
                "page_number": pn,
                "extracted_text": "",
                "original_text": "",
                "text_was_cleaned": False,
                "extraction_method": "ocr_tesseract" if is_ocr_failed else "none",
                "character_count": 0,
                "processing_status": "failed" if is_ocr_failed else "empty",
                "ocr_used": False,
                "is_scanned": is_ocr_failed,
                "ocr_confidence": None,
                "warnings": page_warnings.get(pn, [
                    f"Page {pn}: Scanned page could not be processed because OCR is unavailable."
                    if is_ocr_failed else f"Page {pn}: Empty or unreadable page."
                ]),
            }
            page_results.append(entry)

    # Sort strictly by page number
    page_results.sort(key=lambda x: x["page_number"])
    return page_results


# ═══════════════════════════════════════════════════════════════════
#  Diagnostic report builder
# ═══════════════════════════════════════════════════════════════════

def build_extraction_report(
    extraction: ExtractionResult,
    file_path: str,
    file_name: str,
    file_ext: str,
    page_results: List[Dict[str, Any]],
    elapsed_seconds: float,
) -> Dict[str, Any]:
    """
    Generate the extraction diagnostics report.
    Clearly distinguishes extraction success/completion rate from OCR confidence.
    """
    total_pages = len(page_results)
    successful_pages = [p for p in page_results if p["processing_status"] == "success"]
    empty_pages = [p for p in page_results if p["processing_status"] == "empty"]
    failed_pages = [p for p in page_results if p["processing_status"] in ("failed", "error")]
    text_pages = [p for p in page_results if p["extraction_method"] == "pymupdf_text"]
    ocr_pages = [p for p in page_results if p["ocr_used"]]
    scanned_pages = [p for p in page_results if p.get("is_scanned")]

    methods_used = sorted(list({p["extraction_method"] for p in page_results if p["extraction_method"] not in ("failed", "none")}))
    total_chars = sum(p["character_count"] for p in page_results)

    # Extraction completion rate: percentage of pages processed without critical failure
    completion_rate = round((len(successful_pages) + len(empty_pages)) / total_pages, 4) if total_pages > 0 else 0.0

    # Genuine confidence score:
    # Deterministic digital extractors (PyMuPDF, docx) do not have probabilistic confidence scores.
    # For OCR, we compute the average word-level confidence across all OCR pages.
    ocr_conf_values = [p["ocr_confidence"] for p in page_results if p["ocr_used"] and p["ocr_confidence"] is not None]
    if ocr_conf_values:
        ocr_confidence_score = round(sum(ocr_conf_values) / len(ocr_conf_values), 4)
        confidence_metric = "tesseract_word_confidence_average"
    else:
        ocr_confidence_score = None
        confidence_metric = "not_applicable_for_digital_text"

    all_warnings = list(extraction.warnings)
    for p in page_results:
        for w in p.get("warnings", []):
            if w not in all_warnings:
                all_warnings.append(w)

    # Final overall status
    if len(successful_pages) == 0 and total_pages > 0:
        final_status = "failed"
    elif len(failed_pages) > 0:
        final_status = "partial_success"
    else:
        final_status = "success"

    # Collect pages flagged for OCR vs actually processed with OCR
    flagged_ocr_pages = sorted(list(set(
        extraction.ocr_needed_pages
        if getattr(extraction, "ocr_needed_pages", None)
        else (extraction.ocr_failed_pages + [p["page_number"] for p in ocr_pages])
    )))
    actual_ocr_pages = [p["page_number"] for p in ocr_pages]

    report: Dict[str, Any] = {
        "algorithm": "Algorithm 1 — OCR-Based Content Extraction",
        "timestamp": datetime.now().isoformat(),
        "processing_time_seconds": round(elapsed_seconds, 2),
        "document": {
            "name": file_name,
            "path": os.path.abspath(file_path),
            "format": file_ext.lstrip(".").upper(),
            "mime_type": SUPPORTED_EXTENSIONS.get(file_ext, "unknown"),
        },
        "pages": {
            "total": total_pages,
            "successfully_processed": len(successful_pages),
            "empty": len(empty_pages),
            "failed": len(failed_pages),
            "text_based": len(text_pages),
            "scanned": len(scanned_pages),
            "ocr_processed": len(ocr_pages),
        },
        "ocr": {
            "available": OCR_AVAILABLE,
            "pytesseract_installed": PYTESSERACT_INSTALLED,
            "binary_found": TESSERACT_BINARY_FOUND,
            "version": TESSERACT_VERSION,
            "binary_path": TESSERACT_PATH,
            "languages": TESSERACT_LANGUAGES,
            "used": extraction.ocr_used,
            "pages_flagged_for_ocr": flagged_ocr_pages,
            "pages_actually_processed_ocr": actual_ocr_pages,
            "pages_requiring_ocr": flagged_ocr_pages,
            "pages_ocr_failed": extraction.ocr_failed_pages,
            "average_ocr_confidence": ocr_confidence_score,
            "status_message": OCR_STATUS_MESSAGE,
        },
        "extraction": {
            "methods_used": methods_used,
            "total_extracted_characters": total_chars,
            "completion_rate": completion_rate,
            "confidence_score": ocr_confidence_score,
            "confidence_metric": confidence_metric,
        },
        "warnings": all_warnings,
        "errors": extraction.errors,
        "final_status": final_status,
    }

    if extraction.ocr_instructions:
        report["ocr"]["instructions"] = extraction.ocr_instructions

    return report


# ═══════════════════════════════════════════════════════════════════
#  PDF page-level detection (for console diagnostics)
# ═══════════════════════════════════════════════════════════════════

def detect_pdf_page_types(file_path: str) -> List[Dict[str, Any]]:
    """
    Inspect a PDF page-by-page and classify each as text-based or scanned.
    Uses consistent classification rules matching the extraction engine:
      - is_scanned: has image(s) and lacks substantial digital text (< 50 chars)
      - is_blank: 0 digital text and 0 images
      - is_text_based: has selectable digital text and is not a scanned page
      - ocr_needed: page flagged for OCR (scanned with insufficient digital text)
    """
    try:
        import fitz
    except ImportError:
        return []

    results = []
    doc = fitz.open(file_path)
    for i in range(len(doc)):
        page = doc[i]
        text = page.get_text("text").strip()
        text_len = len(text)
        image_list = page.get_images(full=True)
        has_images = len(image_list) > 0

        # Scanned page: contains embedded images and lacks substantial digital text (< 50 chars)
        # Note: A page without images is never classified as scanned or needing OCR
        is_scanned = has_images and text_len < 50
        is_blank = (text_len == 0 and not has_images)
        is_text_based = (not is_scanned and not is_blank)
        ocr_needed = is_scanned

        results.append({
            "page_number": i + 1,
            "has_selectable_text": is_text_based,
            "text_char_count": text_len,
            "has_images": has_images,
            "image_count": len(image_list),
            "appears_scanned": is_scanned,
            "is_blank": is_blank,
            "ocr_needed": ocr_needed,
        })
    doc.close()
    return results


# ═══════════════════════════════════════════════════════════════════
#  Output file saving
# ═══════════════════════════════════════════════════════════════════

def _safe_output_path(output_dir: Path, filename: str) -> Path:
    """
    Return the target path. If a file already exists, ask the user
    whether to overwrite or create a timestamped variant.
    """
    target = output_dir / filename
    if not target.exists():
        return target

    print(f"\n{YELLOW}⚠  Output file already exists:{RESET} {target}")
    try:
        answer = input(f"   Overwrite? [y/N]: ").strip().lower()
    except EOFError:
        answer = "y"  # auto-overwrite when input is piped
    if answer in ("y", "yes"):
        return target

    stem = target.stem
    ext = target.suffix
    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    new_name = f"{stem}_{ts}{ext}"
    return output_dir / new_name


def save_outputs(
    page_results: List[Dict[str, Any]],
    report: Dict[str, Any],
    file_name: str,
) -> Tuple[Path, Path]:
    """Save extracted_content.json and extraction_report.json as UTF-8."""
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    content_path = _safe_output_path(OUTPUT_DIR, CONTENT_FILE)
    report_path = _safe_output_path(OUTPUT_DIR, REPORT_FILE)

    content_data = {
        "document": file_name,
        "extraction_timestamp": datetime.now().isoformat(),
        "total_pages": report["pages"]["total"],
        "encoding": "UTF-8",
        "pages": page_results,
    }

    with open(content_path, "w", encoding="utf-8") as f:
        json.dump(content_data, f, indent=2, ensure_ascii=False)

    with open(report_path, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2, ensure_ascii=False)

    return content_path, report_path


# ═══════════════════════════════════════════════════════════════════
#  Console interface
# ═══════════════════════════════════════════════════════════════════

def print_banner():
    print(f"""
{CYAN}{'═' * 66}
║  IntelliAssess — Algorithm 1: OCR-Based Content Extraction       ║
{'═' * 66}{RESET}
""")


def print_section(title: str):
    print(f"\n{BOLD}{CYAN}── {title} {'─' * max(1, 55 - len(title))}{RESET}")


def get_document_path() -> str:
    """Prompt the user for a document path and validate it."""
    while True:
        print(f"\n{BOLD}Supported formats:{RESET} PDF, DOCX, PPTX, TXT, PNG, JPG")
        try:
            path_input = input(f"\n{BOLD}Enter document path:{RESET} ").strip()
        except EOFError:
            print(f"\n{RED}✗ End of input received.{RESET}")
            sys.exit(1)

        # Remove surrounding quotes and BOM characters (common on Windows PowerShell pipes)
        path_input = path_input.strip("\"' \t\r\n\ufeff")

        if not path_input:
            print(f"{RED}✗ No path provided. Please try again.{RESET}")
            continue

        file_path = Path(path_input)
        if not file_path.exists():
            print(f"{RED}✗ File not found: {file_path}{RESET}")
            continue

        if not file_path.is_file():
            print(f"{RED}✗ Path is not a file: {file_path}{RESET}")
            continue

        ext = file_path.suffix.lower()
        if ext not in SUPPORTED_EXTENSIONS:
            print(f"{RED}✗ Unsupported file format: {ext}{RESET}")
            print(f"  Supported: {', '.join(SUPPORTED_EXTENSIONS.keys())}")
            continue

        return str(file_path.resolve())


def run_extraction(file_path: str) -> Tuple[ExtractionResult, float]:
    """Dispatch to the correct extractor and time it."""
    file_name = os.path.basename(file_path)
    ext = Path(file_path).suffix.lower()

    start_time = time.time()

    if ext == ".pdf":
        result = extract_pdf(file_path, file_name)
    elif ext in (".docx", ".doc"):
        result = extract_docx(file_path, file_name)
    elif ext in (".pptx", ".ppt"):
        result = extract_pptx(file_path, file_name)
    elif ext == ".txt":
        result = extract_txt(file_path, file_name)
    elif ext in (".png", ".jpg", ".jpeg"):
        result = extract_image(file_path, file_name)
    else:
        result = ExtractionResult()
        result.errors.append(f"No extractor for format: {ext}")

    elapsed = time.time() - start_time
    return result, elapsed


def display_document_info(file_path: str, ext: str):
    """Print document detection information."""
    print_section("Document Detection")
    file_size = os.path.getsize(file_path)
    size_mb = file_size / (1024 * 1024)
    print(f"  File name   : {os.path.basename(file_path)}")
    print(f"  File format : {ext.lstrip('.').upper()}")
    print(f"  File size   : {size_mb:.2f} MB ({file_size:,} bytes)")

    if ext == ".pdf":
        try:
            import fitz
            doc = fitz.open(file_path)
            total_pages = len(doc)
            print(f"  Total pages : {total_pages}")

            page_types = detect_pdf_page_types(file_path)
            text_pages = [p for p in page_types if p["has_selectable_text"]]
            scanned_pages = [p for p in page_types if p["appears_scanned"]]
            blank_pages = [p for p in page_types if p["is_blank"]]
            ocr_needed = [p for p in page_types if p["ocr_needed"]]

            print(f"  Text pages  : {len(text_pages)}")
            print(f"  Scanned     : {len(scanned_pages)}")
            if blank_pages:
                print(f"  Blank pages : {len(blank_pages)}")
            print(f"  OCR needed  : {len(ocr_needed)}")

            if ocr_needed:
                ocr_nums = [p["page_number"] for p in ocr_needed]
                if len(ocr_nums) <= 10:
                    print(f"  OCR pages   : {ocr_nums}")
                else:
                    print(f"  OCR pages   : {ocr_nums[:10]}... (+{len(ocr_nums) - 10} more)")

            doc.close()
        except ImportError:
            print(f"  {YELLOW}⚠ PyMuPDF not available — cannot inspect pages{RESET}")

    # OCR status diagnosis
    if OCR_AVAILABLE:
        langs_str = ", ".join(TESSERACT_LANGUAGES) if TESSERACT_LANGUAGES else "eng"
        print(f"\n  OCR status  : {GREEN}✓ Available (Tesseract v{TESSERACT_VERSION}){RESET}")
        print(f"  Binary path : {TESSERACT_PATH}")
        print(f"  Languages   : {langs_str}")
    elif not PYTESSERACT_INSTALLED:
        print(f"\n  OCR status  : {RED}✗ Unavailable (pytesseract Python package not installed){RESET}")
        print(f"  {YELLOW}  → Run: pip install pytesseract{RESET}")
    elif not TESSERACT_BINARY_FOUND:
        print(f"\n  OCR status  : {YELLOW}✗ Unavailable (Tesseract binary not found){RESET}")
        print(f"  {YELLOW}  → Set TESSERACT_CMD or install Tesseract: https://github.com/UB-Mannheim/tesseract/wiki{RESET}")
    else:
        print(f"\n  OCR status  : {YELLOW}✗ Unavailable ({OCR_STATUS_MESSAGE}){RESET}")


def display_progress(extraction: ExtractionResult):
    """Print extraction progress summary."""
    print_section("Extraction Progress")

    total = extraction.total_pages
    processed = extraction.processed_pages
    failed = extraction.failed_pages

    if total > 0:
        pct = (processed / total) * 100
        bar_len = 40
        filled = int(bar_len * processed / total)
        bar = "█" * filled + "░" * (bar_len - filled)
        print(f"  [{bar}] {pct:.0f}%")

    print(f"  Total pages     : {total}")
    print(f"  Processed       : {GREEN}{processed}{RESET}")
    print(f"  Failed          : {RED if failed else ''}{failed}{RESET if failed else ''}")

    if extraction.ocr_used:
        ocr_nums = [p.page_number for p in extraction.pages if p.ocr_used]
        print(f"  OCR executed on : {extraction.ocr_pages} pages {ocr_nums}")
    else:
        print(f"  OCR executed    : No (not required or unavailable)")

    if extraction.ocr_failed_pages:
        print(f"  OCR failed on   : {extraction.ocr_failed_pages}")


def display_report_summary(report: Dict[str, Any]):
    """Print the diagnostics report to console."""
    print_section("Extraction Report")

    status = report["final_status"]
    if status == "success":
        status_str = f"{GREEN}✓ SUCCESS{RESET}"
    elif status == "partial_success":
        status_str = f"{YELLOW}⚠ PARTIAL SUCCESS{RESET}"
    else:
        status_str = f"{RED}✗ FAILED{RESET}"

    print(f"  Status          : {status_str}")
    print(f"  Document        : {report['document']['name']}")
    print(f"  Format          : {report['document']['format']}")
    print(f"  Processing time : {report['processing_time_seconds']}s")
    print()

    p = report["pages"]
    print(f"  Total pages     : {p['total']}")
    print(f"  Processed       : {p['successfully_processed']}")
    print(f"  Empty           : {p['empty']}")
    print(f"  Failed          : {p['failed']}")
    print(f"  Text-based      : {p['text_based']}")
    print(f"  Scanned         : {p['scanned']}")
    print(f"  OCR processed   : {p['ocr_processed']}")
    print()

    ocr = report["ocr"]
    print(f"  OCR available   : {'Yes' if ocr['available'] else 'No'}")
    if ocr.get("version"):
        print(f"  OCR version     : Tesseract v{ocr['version']}")
    if ocr.get("binary_path"):
        print(f"  OCR binary      : {ocr['binary_path']}")
    print(f"  OCR used        : {'Yes' if ocr['used'] else 'No'}")
    if ocr["pages_requiring_ocr"]:
        print(f"  Pages needing OCR: {ocr['pages_requiring_ocr']}")
    if ocr["average_ocr_confidence"] is not None:
        print(f"  Avg OCR conf    : {ocr['average_ocr_confidence'] * 100:.1f}%")
    if ocr.get("instructions"):
        print(f"\n  {YELLOW}OCR Instructions:{RESET}")
        for line in ocr["instructions"].split("\n"):
            print(f"    {line}")
    print()

    ext = report["extraction"]
    print(f"  Methods used    : {', '.join(ext['methods_used']) if ext['methods_used'] else 'none'}")
    print(f"  Total chars     : {ext['total_extracted_characters']:,}")
    print(f"  Completion rate : {ext['completion_rate'] * 100:.1f}%")

    # Clearly distinguish extraction success from accuracy confidence
    if ext["confidence_score"] is not None:
        print(f"  Confidence score: {ext['confidence_score'] * 100:.1f}% ({ext['confidence_metric']})")
    else:
        print(f"  Confidence score: N/A ({ext['confidence_metric']})")
        print(f"                    (Digital text extraction is deterministic; confidence metric applies to OCR)")

    if report["warnings"]:
        print(f"\n  {YELLOW}Warnings ({len(report['warnings'])}):{RESET}")
        for w in report["warnings"][:10]:
            print(f"    • {w}")
        if len(report["warnings"]) > 10:
            print(f"    ... +{len(report['warnings']) - 10} more (see extraction_report.json)")

    if report["errors"]:
        print(f"\n  {RED}Errors ({len(report['errors'])}):{RESET}")
        for e in report["errors"]:
            print(f"    ✗ {e}")


def display_text_preview(page_results: List[Dict[str, Any]]):
    """Show a brief preview of extracted text from the first few pages."""
    print_section("Text Preview (first 3 pages with text)")

    shown = 0
    for p in page_results:
        if p["processing_status"] != "success" or not p["extracted_text"]:
            continue
        text = p["extracted_text"]
        preview = text[:300].replace("\n", " ↵ ")
        if len(text) > 300:
            preview += "…"
        print(f"\n  {BOLD}Page {p['page_number']}{RESET} ({p['extraction_method']}, {p['character_count']} chars):")
        print(f"    {preview}")
        shown += 1
        if shown >= 3:
            break

    if shown == 0:
        print(f"  {YELLOW}No text was extracted.{RESET}")


# ═══════════════════════════════════════════════════════════════════
#  Main entry point
# ═══════════════════════════════════════════════════════════════════

def main():
    print_banner()

    # ── Step 1: Get document path ──────────────────────────────
    file_path = get_document_path()
    file_name = os.path.basename(file_path)
    ext = Path(file_path).suffix.lower()

    # ── Step 2: Display document detection ─────────────────────
    display_document_info(file_path, ext)

    # ── Step 3: Run extraction ─────────────────────────────────
    print_section("Extracting Content")
    print(f"  Processing {file_name}...")

    extraction, elapsed = run_extraction(file_path)

    # ── Step 4: Build page-level results (guarantees completeness) ──
    page_results = build_page_results(extraction, file_name, extraction.total_pages)

    # ── Step 5: Build diagnostic report ────────────────────────
    report = build_extraction_report(
        extraction, file_path, file_name, ext, page_results, elapsed,
    )

    # ── Step 6: Display progress and report ────────────────────
    display_progress(extraction)
    display_text_preview(page_results)
    display_report_summary(report)

    # ── Step 7: Save output files ──────────────────────────────
    print_section("Output Files")
    try:
        content_path, report_path = save_outputs(page_results, report, file_name)
        print(f"  {GREEN}✓{RESET} Content  : {content_path} (UTF-8)")
        print(f"  {GREEN}✓{RESET} Report   : {report_path} (UTF-8)")
        print(f"\n  {CYAN}Tip for Windows PowerShell users:{RESET}")
        print(f"  To inspect the output without character corruption, use:")
        print(f"  Get-Content -Encoding utf8 outputs\\extracted_content.json | Select-Object -First 30")
    except Exception as e:
        print(f"  {RED}✗ Failed to save output files: {e}{RESET}")

    # ── Done ───────────────────────────────────────────────────
    print(f"\n{CYAN}{'═' * 66}{RESET}")
    print(f"{GREEN}  Algorithm 1 complete.{RESET}")
    print(f"{CYAN}{'═' * 66}{RESET}\n")


if __name__ == "__main__":
    main()
