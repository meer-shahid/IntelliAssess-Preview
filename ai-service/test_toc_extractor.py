import fitz, re
from typing import List, Dict, Any

doc = fitz.open(r'D:\Major Project\Sources\class 5.pdf')

def extract_book_structure(doc):
    toc_entries = []
    
    # 1. Scan for TOC pages
    in_toc_sequence = False
    for page_idx in range(min(25, len(doc))):
        text = doc[page_idx].get_text()
        lines = [l.strip() for l in text.split('\n') if l.strip()]
        
        has_toc_header = any(re.search(r'\b(contents?|table\s+of\s+contents?|index)\b', l, re.I) for l in lines[:10])
        has_table_cols = any(l.lower() in ['unit', 'chapter', 'sl. no.', 'sl.no.'] for l in lines[:10]) and any('page' in l.lower() for l in lines[:10])
        
        is_toc = has_toc_header or (in_toc_sequence and has_table_cols)
        if not is_toc:
            in_toc_sequence = False
            continue
            
        in_toc_sequence = True
            
        num_re = re.compile(r'^(?:(?:chapter|unit|sl\.?\s*no\.?)\s*)?([0-9]+)[.)]?$', re.IGNORECASE)
        page_re = re.compile(r'^[0-9]+(?:\s*[-–—]\s*[0-9]+)?$')
        
        i = 0
        current_part = None
        page_entries = []
        while i < len(lines):
            line = lines[i]
            if re.match(r'^part\s+[0-9ivxlc]+', line, re.I):
                current_part = line
                i += 1
                continue
            if line.lower() in ['contents', 'table of contents', 'index', 'sl. no.', 'sl.no.', 'unit', 'page no.', 'page', 'answer']:
                i += 1
                continue
                
            # Table multi-line
            m_num = num_re.match(line)
            if m_num and i + 1 < len(lines):
                num_val = m_num.group(1)
                title_cand = lines[i+1]
                if not num_re.match(title_cand) and title_cand.lower() not in ['sl. no.', 'page no.', 'unit', 'answer', 'not to be republished']:
                    p_start = None
                    p_end = None
                    adv = 2
                    if i + 2 < len(lines) and page_re.match(lines[i+2]):
                        pm = re.match(r'^([0-9]+)(?:\s*[-–—]\s*([0-9]+))?', lines[i+2])
                        if pm:
                            p_start = int(pm.group(1))
                            p_end = int(pm.group(2)) if pm.group(2) else p_start
                        adv = 3
                    page_entries.append({
                        'number': int(num_val),
                        'title': title_cand,
                        'part': current_part,
                        'book_page_start': p_start,
                        'book_page_end': p_end,
                        'toc_pdf_page': page_idx + 1
                    })
                    i += adv
                    continue
                    
            # Single line
            m_single = re.match(r'^(?:(?:chapter|unit)\s*([0-9ivxlc]+)[:.\s-]+|([0-9]+)[.)]\s+)(.+?)(?:\s+([0-9]+(?:\s*[-–—]\s*[0-9]+)?))?$', line, re.I)
            if m_single:
                c_num = m_single.group(1) or m_single.group(2)
                c_title = m_single.group(3).strip()
                c_title = re.sub(r'\.{2,}.*$', '', c_title).strip()
                p_range = m_single.group(4)
                p_start = None
                p_end = None
                if p_range:
                    pm = re.match(r'^([0-9]+)(?:\s*[-–—]\s*([0-9]+))?', p_range)
                    if pm:
                        p_start = int(pm.group(1))
                        p_end = int(pm.group(2)) if pm.group(2) else p_start
                if len(c_title) > 2 and c_title.lower() not in ['sl. no.', 'unit', 'page no.', 'answer']:
                    page_entries.append({
                        'number': int(c_num) if c_num.isdigit() else c_num,
                        'title': c_title,
                        'part': current_part,
                        'book_page_start': p_start,
                        'book_page_end': p_end,
                        'toc_pdf_page': page_idx + 1
                    })
            i += 1
            
        # Only accept if at least 2 entries
        if len(page_entries) >= 2:
            toc_entries.extend(page_entries)
            
    # Deduplicate and sort
    seen = set()
    unique_chapters = []
    for entry in toc_entries:
        key = entry['title'].lower().strip()
        if key not in seen:
            seen.add(key)
            unique_chapters.append(entry)
            
    if not unique_chapters:
        return []
        
    # Calibrate offset between book page and PDF page
    first_ch = unique_chapters[0]
    calibrated_offset = None
    if first_ch.get('book_page_start') is not None:
        bp = first_ch['book_page_start']
        toc_p = first_ch['toc_pdf_page']
        for p_idx in range(toc_p, min(toc_p + 15, len(doc))):
            p_text = doc[p_idx].get_text()
            if first_ch['title'].lower() in p_text.lower() or 'unit - 1' in p_text.lower() or 'chapter - 1' in p_text.lower():
                calibrated_offset = (p_idx + 1) - bp
                break
                
    if calibrated_offset is None:
        calibrated_offset = 0
        
    print(f'Calibrated book-to-PDF page offset: +{calibrated_offset}')
    
    structured_units = []
    for idx, ch in enumerate(unique_chapters):
        bp_start = ch.get('book_page_start')
        bp_end = ch.get('book_page_end')
        
        pdf_start = (bp_start + calibrated_offset) if bp_start else ch['toc_pdf_page']
        pdf_end = (bp_end + calibrated_offset) if bp_end else (pdf_start + 5)
        
        objs = []
        if 1 <= pdf_start <= len(doc):
            start_text = doc[pdf_start - 1].get_text()
            obj_m = re.search(r'After studying this (?:unit|chapter) you can,?\s*\n(.*?)(?=\n\s*(?:Revision|Exercise|You have|Let us|Activity|\n\n))', start_text, re.DOTALL | re.IGNORECASE)
            if obj_m:
                for line in obj_m.group(1).split('\n'):
                    clean_l = re.sub(r'^[w■•n\-\*\d\.\)]\s*', '', line.strip()).strip()
                    clean_l = re.sub(r'[,;.]$', '', clean_l).strip()
                    if len(clean_l) > 5:
                        objs.append(clean_l[0].upper() + clean_l[1:])
                        
        topics = []
        if objs:
            for o_idx, o in enumerate(objs):
                t_name = re.sub(r'^(?:read and write|recognise|expand|arrange|write|add|subtract|solve|explain|identify|measure|construct|acquire|collect|represent)\s+', '', o, flags=re.IGNORECASE).strip()
                t_title = (t_name[0].upper() + t_name[1:]) if len(t_name) > 3 else o
                topics.append({
                    'name': t_title,
                    'description': o,
                    'learning_objectives': [o],
                    'subtopics': []
                })
        else:
            topics.append({
                'name': f'Concepts of {ch["title"]}',
                'description': f'Core principles of {ch["title"]}',
                'learning_objectives': [f'Understand concepts and applications of {ch["title"]}'],
                'subtopics': []
            })
            
        structured_units.append({
            'name': ch['title'],
            'unit_number': ch['number'],
            'part': ch['part'],
            'description': f'{ch["title"]} (Pages {bp_start}-{bp_end})' if bp_start else ch['title'],
            'learning_objectives': objs if objs else [f'Master key concepts of {ch["title"]}'],
            'pdf_page_start': pdf_start,
            'pdf_page_end': pdf_end,
            'book_page_start': bp_start,
            'book_page_end': bp_end,
            'topics': topics
        })
        
    return structured_units

units = extract_book_structure(doc)
print(f'Extracted {len(units)} units:')
for u in units:
    print(f"{u['unit_number']}. {u['name']} (PDF pp. {u['pdf_page_start']}-{u['pdf_page_end']}) - {len(u['topics'])} topics")
    for t in u['topics'][:2]:
        print(f"   - Topic: {t['name']}")
