import re
import fitz

TOC_HEADER_RE = re.compile(
    r"^(?:table\s+of\s+contents?|contents?|index|syllabus|chapters?|course\s+content)\b",
    re.IGNORECASE,
)

TOC_EXCLUDE_WORDS = {
    "total", "grand total", "answers", "key answers", "answers / solutions",
    "model question paper", "model paper", "appendix", "glossary", "index",
    "sl. no.", "sl.no.", "s. no.", "unit", "page no.", "page", "not to be republished",
    "acknowledgements", "preface", "foreword", "committee", "textbook development",
    "part - 1", "part - 2", "part i", "part ii", "chapter", "contents", "chapter name",
    "ncert chapter number", "ncert"
}

def extract_pdf_blocks_reading_order(page) -> str:
    blocks = [b for b in page.get_text("blocks") if b[6] == 0 and b[4].strip()]
    if not blocks:
        return ""
    page_width = page.rect.width
    midpoint = page_width / 2.0
    left_blocks = [b for b in blocks if b[2] <= midpoint + 20]
    right_blocks = [b for b in blocks if b[0] >= midpoint - 20]
    if len(left_blocks) >= 2 and len(right_blocks) >= 2 and (len(left_blocks) + len(right_blocks)) >= len(blocks) * 0.8:
        left_blocks.sort(key=lambda b: (b[1], b[0]))
        right_blocks.sort(key=lambda b: (b[1], b[0]))
        return "\n".join(b[4].strip() for b in left_blocks) + "\n\n" + "\n".join(b[4].strip() for b in right_blocks)
    blocks.sort(key=lambda b: (round(b[1] / 6) * 6, b[0]))
    return "\n".join(b[4].strip() for b in blocks)

def test_on_doc(pdf_path, name):
    print(f"\n==================== Testing: {name} ====================")
    doc = fitz.open(pdf_path)
    total_pages = len(doc)
    pages = []
    for i in range(total_pages):
        text = extract_pdf_blocks_reading_order(doc[i])
        pages.append({"page_number": i + 1, "text": text})

    num_re = re.compile(r"^(?:(?:chapter|unit|sl\.?\s*no\.?|s\.?\s*no\.?)\s*)?([0-9]+|[ivxlc]+)[.)]?$", re.IGNORECASE)
    page_range_re = re.compile(r"^[0-9]+(?:\s*[-–—]\s*[0-9]+)?$")

    raw_toc_entries = []
    toc_pages = []
    in_toc = False

    for p in pages[:25]:
        lines = [l.strip() for l in p["text"].split("\n") if l.strip()]
        has_toc_header = any(TOC_HEADER_RE.search(l) for l in lines[:15])
        has_cols = any(l.lower() in ["unit", "chapter", "sl. no.", "sl.no.", "s. no.", "chapter name"] for l in lines[:15]) and any("page" in l.lower() for l in lines[:15])

        if has_toc_header or (in_toc and has_cols):
            in_toc = True
            toc_pages.append(p["page_number"])
        elif in_toc:
            # TOC sequence ended! Stop looking for TOC pages
            break
        else:
            continue

        i = 0
        current_part = None
        while i < len(lines):
            line = lines[i]
            if re.match(r"^part\s+[0-9ivxlc\-]+", line, re.I):
                current_part = line.strip()
                i += 1
                continue
            if line.lower() in TOC_EXCLUDE_WORDS or line.lower().startswith("total"):
                i += 1
                continue

            # Check for Roman Numeral S.No followed by Chapter Number
            # e.g.:
            # line i: "I"
            # line i+1: "Chapter 1"
            # line i+2: "Chemical Reactions and Equations"
            # line i+3: "1 - 16"
            if re.match(r"^[ivxlc]+$", line, re.I) and i + 2 < len(lines) and re.match(r"^chapter\s*([0-9]+)", lines[i+1], re.I):
                c_num = re.match(r"^chapter\s*([0-9]+)", lines[i+1], re.I).group(1)
                title_cand = lines[i+2].strip()
                p_start = None
                p_end = None
                adv = 3
                if i + 3 < len(lines) and page_range_re.match(lines[i+3]):
                    pm = re.match(r"^([0-9]+)(?:\s*[-–—]\s*([0-9]+))?", lines[i+3])
                    if pm:
                        p_start = int(pm.group(1))
                        p_end = int(pm.group(2)) if pm.group(2) else p_start
                    adv = 4
                raw_toc_entries.append({
                    "number": c_num,
                    "title": title_cand,
                    "part": current_part,
                    "book_page_start": p_start,
                    "book_page_end": p_end,
                    "toc_pdf_page": p["page_number"],
                })
                i += adv
                continue

            # Standard multi-line table entry
            m_num = num_re.match(line)
            if m_num and i + 1 < len(lines):
                num_val = m_num.group(1)
                title_cand = lines[i + 1].strip()
                if (
                    not num_re.match(title_cand)
                    and not re.match(r"^part\s+", title_cand, re.I)
                    and title_cand.lower() not in TOC_EXCLUDE_WORDS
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
                            p_end = int(pm.group(2)) if pm.group(2) else p_start
                        adv = 3
                    raw_toc_entries.append({
                        "number": num_val,
                        "title": title_cand,
                        "part": current_part,
                        "book_page_start": p_start,
                        "book_page_end": p_end,
                        "toc_pdf_page": p["page_number"],
                    })
                    i += adv
                    continue

            # Single line entry: "1. 5-digit numbers 1-15"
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
                        p_end = int(pm.group(2)) if pm.group(2) else p_start
                if len(c_title) > 2 and c_title.lower() not in TOC_EXCLUDE_WORDS:
                    raw_toc_entries.append({
                        "number": c_num,
                        "title": c_title,
                        "part": current_part,
                        "book_page_start": p_start,
                        "book_page_end": p_end,
                        "toc_pdf_page": p["page_number"],
                    })
            i += 1

    # Deduplicate
    unique = []
    seen = set()
    for e in raw_toc_entries:
        k = e["title"].lower().strip()
        if k not in seen and k not in TOC_EXCLUDE_WORDS and not k.startswith("total"):
            seen.add(k)
            unique.append(e)

    print(f"TOC Pages: {toc_pages}, Unique TOC Chapters Found: {len(unique)}")
    for u in unique:
        print(f"  Ch {u['number']}: {u['title']} (Book p.{u['book_page_start']}-{u['book_page_end']})")

test_on_doc(r'D:\Major Project\Sources\class 5.pdf', 'Class 5 Math')
test_on_doc(r'D:\Major Project\Sources\Class 10- Science.pdf', 'Class 10 Science')
