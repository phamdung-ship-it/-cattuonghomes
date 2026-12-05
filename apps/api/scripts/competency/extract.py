"""Build competency.json from the Khối's documents (Phụ lục A, Đề án §6).

    python3 -I extract.py <Phu_luc_A.docx> <De_an.docx> <out.json>

Rerun when the Khối reissues either document; the seed reads the JSON.
"""
import json
import re
import sys

import docx

A, D, OUT = sys.argv[1:4]
a, d = docx.Document(A), docx.Document(D)
cell = lambda t, r, c: t.rows[r].cells[c].text.strip()


def heading(t):
    p = t._element.getprevious()
    while p is not None and not p.tag.endswith('}p'):
        p = p.getprevious()
    return ''.join(p.itertext()) if p is not None else ''


def dictionary(defs, behaviours, group):
    out = []
    for r in range(1, len(defs.rows)):
        code = cell(defs, r, 0)
        b = next(i for i in range(1, len(behaviours.rows)) if cell(behaviours, i, 0).startswith(code))
        out.append({'code': code, 'name': cell(defs, r, 1), 'group': group, 'definition': cell(defs, r, 2),
                    'levels': {'2': cell(behaviours, b, 1), '3': cell(behaviours, b, 2), '4': cell(behaviours, b, 3)}})
    return out


competencies = dictionary(a.tables[6], a.tables[7], 'CORE') + dictionary(a.tables[8], a.tables[9], 'LEAD')
heads = [cell(a.tables[10], 0, c) for c in range(2, 11)]
positions = {}
for r in range(1, len(a.tables[10].rows)):
    code = cell(a.tables[10], r, 0)
    positions[code] = {'required': {h: int(cell(a.tables[10], r, 2 + i)) for i, h in enumerate(heads)}, 'specialist': []}
for i in range(11, 29):
    t = a.tables[i]
    m = re.match(r'6\.\d+ (HOME-[A-Z]+-\d+) .*\(ngạch (N\d)\)', heading(t))
    code, grade = m.group(1), m.group(2)
    positions[code]['grade'] = grade
    for r in range(1, len(t.rows)):
        positions[code]['specialist'].append({'name': cell(t, r, 0), 'level': int(cell(t, r, 1)), 'evidence': cell(t, r, 2)})
for i in range(11, 29):
    t = d.tables[i]
    code = cell(t, 0, 0).split()[0]
    jd = {cell(t, r, 0): cell(t, r, 1) for r in range(1, len(t.rows))}
    positions[code]['jd'] = {'purpose': jd.get('Mục tiêu vị trí', ''), 'duties': jd.get('Nhiệm vụ chính', ''), 'kpis': jd.get('KPI đề xuất', ''),
                             'requirements': jd.get('Yêu cầu năng lực', ''), 'aiTools': jd.get('Công cụ AI bắt buộc', '') or next((v for k, v in jd.items() if k.startswith('Công cụ AI')), '')}
json.dump({'competencies': competencies, 'positions': positions}, open(OUT, 'w'), ensure_ascii=False, indent=1)
print(len(competencies), 'competencies;', len(positions), 'positions;', sum(len(p['specialist']) for p in positions.values()), 'specialist rows')
