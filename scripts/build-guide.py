"""Builds the Word user guide from docs/user-guide/guide.md.

    python3 scripts/build-guide.py            # writes docs/user-guide/Huong-dan-su-dung-ERP-Khoi-Home.docx

The markdown is the source: headings «# N. Phân hệ» and «## N.M. Luồng», a line «Người thực hiện: **…**», steps written
«**Bước 1.** …» each followed by its screenshot ![](images/N.M-step.jpg). Needs pandoc and python-docx.
"""
import datetime, json, os, re, subprocess
from html.parser import HTMLParser
from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GUIDE = os.path.join(ROOT, 'docs', 'user-guide')
OUT = os.path.join(GUIDE, 'Huong-dan-su-dung-ERP-Khoi-Home.docx')
LOGO = os.path.join(ROOT, 'apps', 'web', 'public', 'logo-cattuong.png')
VERSION = json.load(open(os.path.join(ROOT, 'apps', 'web', 'package.json')))['version']
# Colours of the Cát Tường logo; the gold is darkened so text on white stays readable.
BLUE, GOLD, MUTED, INK = RGBColor(0x09, 0x4C, 0x8C), RGBColor(0xB7, 0x86, 0x0B), RGBColor(0x5B, 0x6B, 0x7A), RGBColor(0x1F, 0x29, 0x37)


class Blocks(HTMLParser):
    def __init__(self):
        super().__init__(); self.blocks = []; self.cur = None; self.fmt = []; self.table = None; self.cell = None

    def handle_starttag(self, t, a):
        a = dict(a)
        if t in ('h1', 'h2', 'p', 'li'): self.cur = {'kind': t, 'runs': []}
        elif t == 'strong': self.fmt.append('b')
        elif t == 'em': self.fmt.append('i')
        elif t == 'img': self.blocks.append(('img', a['src']))
        elif t == 'table': self.table = []
        elif t == 'tr' and self.table is not None: self.table.append([])
        elif t in ('td', 'th') and self.table is not None: self.cell = []; self.table[-1].append(self.cell)

    def handle_endtag(self, t):
        if t in ('strong', 'em') and self.fmt: self.fmt.pop()
        elif t in ('h1', 'h2', 'p', 'li') and self.cur:
            if self.cell is not None: self.cell.extend(self.cur['runs'])
            elif ''.join(r[0] for r in self.cur['runs']).strip(): self.blocks.append((self.cur['kind'], self.cur['runs']))
            self.cur = None
        elif t in ('td', 'th'): self.cell = None
        elif t == 'table': self.blocks.append(('table', self.table)); self.table = None

    def handle_data(self, d):
        d = re.sub(r'\s+', ' ', d)
        if self.cur is not None: self.cur['runs'].append((d, 'b' in self.fmt, 'i' in self.fmt))
        elif self.cell is not None and d.strip(): self.cell.append((d, 'b' in self.fmt, 'i' in self.fmt))


def text(runs):
    return re.sub(r'\s+', ' ', ''.join(r[0] for r in runs)).strip()


def run(par, t, bold=False, ital=False, color=None, size=None):
    r = par.add_run(t); r.bold = bold or None; r.italic = ital or None
    if color: r.font.color.rgb = color
    if size: r.font.size = Pt(size)
    return r


def bookmark(par, name, n):
    s = OxmlElement('w:bookmarkStart'); s.set(qn('w:id'), str(n)); s.set(qn('w:name'), name)
    e = OxmlElement('w:bookmarkEnd'); e.set(qn('w:id'), str(n))
    par._p.insert(1 if par._p.pPr is not None else 0, s); par._p.append(e)


def link(par, anchor, t, bold=False):
    h = OxmlElement('w:hyperlink'); h.set(qn('w:anchor'), anchor); h.set(qn('w:history'), '1')
    r = OxmlElement('w:r'); rPr = OxmlElement('w:rPr')
    c = OxmlElement('w:color'); c.set(qn('w:val'), '094C8C'); rPr.append(c)
    if bold: rPr.append(OxmlElement('w:b'))
    r.append(rPr); tt = OxmlElement('w:t'); tt.set(qn('xml:space'), 'preserve'); tt.text = t; r.append(tt)
    h.append(r); par._p.append(h)


def rule(par, color, side='top', sz=12, space=8):
    pPr = par._p.get_or_add_pPr(); b = OxmlElement('w:pBdr'); e = OxmlElement(f'w:{side}')
    for k, v in (('val', 'single'), ('sz', str(sz)), ('space', str(space)), ('color', color)): e.set(qn(f'w:{k}'), v)
    b.append(e); pPr.append(b)


def shade(cell, fill):
    sh = OxmlElement('w:shd'); sh.set(qn('w:val'), 'clear'); sh.set(qn('w:color'), 'auto'); sh.set(qn('w:fill'), fill)
    cell._tc.get_or_add_tcPr().append(sh)


def main():
    html = subprocess.run(['pandoc', os.path.join(GUIDE, 'guide.md'), '-f', 'gfm', '-t', 'html5'], capture_output=True, text=True, check=True).stdout
    p = Blocks(); p.feed(html); blocks = p.blocks

    doc = Document()
    st = doc.styles['Normal']; st.font.name = 'Arial'; st.font.size = Pt(10.5); st.font.color.rgb = INK
    st.element.rPr.rFonts.set(qn('w:eastAsia'), 'Arial')
    st.paragraph_format.space_after = Pt(4); st.paragraph_format.line_spacing = 1.2
    for name, size in (('Heading 1', 16), ('Heading 2', 13)):
        h = doc.styles[name]; h.font.name = 'Arial'; h.font.size = Pt(size); h.font.bold = True; h.font.color.rgb = BLUE
        for k in ('w:ascii', 'w:hAnsi', 'w:eastAsia', 'w:cs'): h.element.rPr.rFonts.set(qn(k), 'Arial')
        h.paragraph_format.space_before = Pt(14 if size == 13 else 0); h.paragraph_format.space_after = Pt(6); h.paragraph_format.keep_with_next = True
    sec = doc.sections[0]
    sec.page_width, sec.page_height = Cm(21), Cm(29.7)
    sec.top_margin, sec.bottom_margin, sec.left_margin, sec.right_margin = Cm(1.6), Cm(1.8), Cm(1.8), Cm(1.8)

    # Cover in plain text, so every viewer shows it.
    c = doc.paragraphs[0] if doc.paragraphs else doc.add_paragraph()
    c.paragraph_format.space_before = Pt(110); c.add_run().add_picture(LOGO, width=Cm(2.6))
    q = doc.add_paragraph(); q.paragraph_format.space_before = Pt(22); q.paragraph_format.space_after = Pt(0); run(q, 'Hướng dẫn sử dụng', True, color=BLUE, size=30)
    q = doc.add_paragraph(); run(q, 'ERP Khối Home', True, color=GOLD, size=30)
    q = doc.add_paragraph(); q.paragraph_format.space_before = Pt(10); q.paragraph_format.space_after = Pt(0); run(q, 'Tập đoàn Cát Tường · Khối Home', color=MUTED, size=13)
    chapters = sum(1 for k, pay in blocks if k == 'h1' and re.match(r'\d+\.', text(pay)))
    flows = sum(1 for k, _ in blocks if k == 'h2')
    q = doc.add_paragraph(); run(q, f'{chapters} phân hệ, {flows} luồng nghiệp vụ, mỗi bước kèm ảnh màn hình', color=MUTED, size=13)
    q = doc.add_paragraph(); q.paragraph_format.space_before = Pt(24); run(q, 'Địa chỉ: ', color=MUTED); run(q, 'https://home.cattuonggroup.ai.vn', True)
    q = doc.add_paragraph(); q.paragraph_format.space_before = Pt(40); rule(q, 'FCBD11')
    run(q, f'Phiên bản {VERSION} · {datetime.date.today():%d/%m/%Y} · Ảnh chụp từ bản dùng thử, số liệu là dữ liệu mẫu.', size=10)
    doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)

    # Contents written out, each line a link to its heading: it shows in Word, Google Docs and WPS without updating fields.
    q = doc.add_paragraph(); run(q, 'Mục lục', True, color=GOLD, size=18)
    anchors = {}
    for i, (k, pay) in enumerate(blocks):
        if k in ('h1', 'h2'):
            anchors[i] = f'm{len(anchors) + 1}'
            q = doc.add_paragraph()
            if k == 'h1': q.paragraph_format.space_before = Pt(8); q.paragraph_format.space_after = Pt(2); link(q, anchors[i], text(pay), True)
            else: q.paragraph_format.left_indent = Cm(0.7); q.paragraph_format.space_after = Pt(1); link(q, anchors[i], text(pay))

    width, max_h = Cm(16.5), Cm(11)
    for i, (k, pay) in enumerate(blocks):
        nxt = blocks[i + 1][0] if i + 1 < len(blocks) else None
        if k == 'h1':
            q = doc.add_paragraph(style='Heading 1'); q.paragraph_format.page_break_before = True
            run(q, text(pay)); bookmark(q, anchors[i], i); rule(q, 'FCBD11', 'bottom', 12, 4)
        elif k == 'h2':
            q = doc.add_paragraph(style='Heading 2'); run(q, text(pay)); bookmark(q, anchors[i], i)
        elif k == 'p' and text(pay).startswith('Người thực hiện'):
            q = doc.add_paragraph(); q.paragraph_format.keep_with_next = True; q.paragraph_format.space_after = Pt(6)
            run(q, 'Người thực hiện: ', color=MUTED); run(q, re.sub(r'^Người thực hiện:\s*', '', text(pay)), True)
        elif k == 'p' and pay and re.fullmatch(r'Bước \d+\.', pay[0][0].strip()) and pay[0][1]:
            q = doc.add_paragraph(); q.paragraph_format.space_before = Pt(8); q.paragraph_format.space_after = Pt(4)
            run(q, pay[0][0].strip() + ' ', True, color=GOLD)
            for t, b, it in pay[1:]: run(q, t, b, it)
            # A step stays on the page of its screenshot.
            if nxt == 'img': q.paragraph_format.keep_with_next = True
        elif k in ('p', 'li'):
            q = doc.add_paragraph(style='List Bullet' if k == 'li' else None)
            for t, b, it in pay: run(q, t, b, it)
            if nxt == 'img': q.paragraph_format.keep_with_next = True
        elif k == 'img':
            path = os.path.join(GUIDE, pay); w, h = Image.open(path).size
            q = doc.add_paragraph(); q.alignment = WD_ALIGN_PARAGRAPH.CENTER; q.paragraph_format.space_after = Pt(8)
            q.add_run().add_picture(path, width=width if width * h / w <= max_h else int(max_h * w / h))
        elif k == 'table':
            rows = [r for r in pay if r]
            tb = doc.add_table(rows=len(rows), cols=max(len(r) for r in rows)); tb.style = 'Table Grid'
            for ri, row in enumerate(rows):
                for ci, cel in enumerate(row):
                    cc = tb.cell(ri, ci); cc.paragraphs[0].text = ''
                    for t, b, it in cel: run(cc.paragraphs[0], t, b or ri == 0, it, RGBColor(0xFF, 0xFF, 0xFF) if ri == 0 else None, 9.5)
                    if ri == 0: shade(cc, '094C8C')
                    elif ri % 2 == 0: shade(cc, 'F2F6FB')
            e = OxmlElement('w:tblHeader'); e.set(qn('w:val'), 'true'); tb.rows[0]._tr.get_or_add_trPr().append(e)
            for row in tb.rows:
                e = OxmlElement('w:cantSplit'); e.set(qn('w:val'), 'true'); row._tr.get_or_add_trPr().append(e)
            doc.add_paragraph()

    fp = sec.footer.paragraphs[0]; fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run(fp, 'Hướng dẫn sử dụng · ERP Khối Home · Trang ', color=MUTED, size=8)
    for kind in ('begin', None, 'separate', 'end'):
        r = fp.add_run(); r.font.size = Pt(8); r.font.color.rgb = MUTED
        if kind is None:
            t = OxmlElement('w:instrText'); t.set(qn('xml:space'), 'preserve'); t.text = 'PAGE'; r._r.append(t)
        else:
            f = OxmlElement('w:fldChar'); f.set(qn('w:fldCharType'), kind); r._r.append(f)
    sec.different_first_page_header_footer = True
    doc.save(OUT)
    print(f'{OUT}: {chapters} phân hệ, {flows} luồng, {sum(1 for k, _ in blocks if k == "img")} ảnh')


if __name__ == '__main__':
    main()
