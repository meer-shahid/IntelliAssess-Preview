import fitz, re

doc = fitz.open(r'D:\Major Project\Sources\Class 10- Science.pdf')
ch1_subsections = []
seen = set()

for p in range(10, 26):
    text = doc[p].get_text()
    for line in text.split('\n'):
        line = line.strip()
        m = re.match(r'^(1\.[0-9]+(?:\.[0-9]+)?)\s+([A-Za-z0-9\s,\-–()\'\":]{3,70})$', line)
        if m:
            s_num = m.group(1)
            s_title = m.group(2).strip()
            # Clean duplicate repeated stutters
            s_title = re.sub(r'\b(\w+)(?:\s+\1\b)+', r'\1', s_title, flags=re.I)
            if s_title.endswith(('?', '.')) or len(s_title) < 4:
                continue
            if s_title.lower() in seen:
                continue
            seen.add(s_title.lower())
            ch1_subsections.append((s_num, s_title))

print('Refined Chapter 1 Subsections:')
for s in ch1_subsections:
    print('  ', s[0], ':', s[1])
