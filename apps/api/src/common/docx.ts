import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

export type DocxBlock =
  | { kind: 'p'; text: string; bold?: boolean; italic?: boolean; align?: 'left' | 'center' | 'right' | 'both'; size?: number; indent?: boolean; after?: number }
  | { kind: 'table'; rows: string[][]; header?: boolean; borders?: boolean; widths?: number[]; center?: boolean };

export interface DocxInput {
  /** Letterhead lines printed in the page header, the first in bold. */
  head?: string[];
  /** Printed left of the page number in the footer. */
  foot?: string;
  /** The entity's logo at the left of the letterhead; without one the header keeps an empty framed slot for it. */
  logo?: { data: Buffer; ext: 'png' | 'jpeg' } | null;
  blocks: DocxBlock[];
}

/** A4 text width in twips with HD.01 margins: left 3 cm, right 2 cm. */
const WIDTH = 11906 - 1701 - 1134;
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const DRAW_NS = 'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

// **bold** and *italic* inside a line, as people type them in the body box (customer log 02/12: the stars printed as is).
const MARKS = /(\*\*[^*\n]+\*\*|\*(?![\s*])[^*\n]+?(?<!\s)\*)/;

function run(text: string, o: { bold?: boolean; italic?: boolean; size?: number } = {}) {
  const props = (b?: boolean, i?: boolean) => [b ? '<w:b/>' : '', i ? '<w:i/>' : '', o.size ? `<w:sz w:val="${o.size * 2}"/><w:szCs w:val="${o.size * 2}"/>` : ''].join('');
  return text.split('\n').map((line, n) => line.split(MARKS).filter((seg, k) => seg || (k === 0 && n > 0)).map((seg, k) => {
    const bold = seg.startsWith('**') && seg.endsWith('**') && seg.length > 4;
    const italic = !bold && seg.length > 2 && seg.startsWith('*') && seg.endsWith('*');
    const t = bold ? seg.slice(2, -2) : italic ? seg.slice(1, -1) : seg;
    const pr = props(o.bold || bold, o.italic || italic);
    return `<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ''}${n && !k ? '<w:br/>' : ''}<w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
  }).join('') || (n ? '<w:r><w:br/></w:r>' : '')).join('');
}

function para(b: Extract<DocxBlock, { kind: 'p' }>) {
  const pr = `<w:pPr><w:jc w:val="${b.align ?? 'both'}"/>${b.indent === false || b.align === 'center' ? '<w:ind w:firstLine="0"/>' : ''}${b.after !== undefined ? `<w:spacing w:after="${b.after * 20}"/>` : ''}</w:pPr>`;
  return `<w:p>${pr}${run(b.text, b)}</w:p>`;
}

function table(b: Extract<DocxBlock, { kind: 'table' }>) {
  const cols = Math.max(1, ...b.rows.map((r) => r.length));
  const widths = b.widths?.length === cols ? b.widths : Array(cols).fill(1);
  const sum = widths.reduce((a, c) => a + c, 0);
  const tw = widths.map((w) => Math.floor((WIDTH * w) / sum));
  const line = b.borders === false ? 'nil' : 'single';
  const borders = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((v) => `<w:${v} w:val="${line}" w:sz="4" w:color="000000"/>`).join('');
  const rows = b.rows.map((r, i) => `<w:tr>${i === 0 && b.header ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${tw.map((w, c) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:jc w:val="${b.center ? 'center' : 'left'}"/><w:ind w:firstLine="0"/><w:spacing w:after="0"/></w:pPr>${run(r[c] ?? '', { bold: i === 0 && b.header })}</w:p></w:tc>`).join('')}</w:tr>`).join('');
  return `<w:tbl><w:tblPr><w:tblW w:w="${WIDTH}" w:type="dxa"/><w:tblBorders>${borders}</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${tw.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${rows}</w:tbl><w:p/>`;
}

/**
 * A Word file in the HD.01 layout (A4, Times New Roman 13, first-line indent 1.27 cm), built by hand so no library is needed:
 * the same text the screen shows, for the writer or Pháp chế to keep editing in Word.
 */
export function writeDocx(input: DocxInput): Buffer {
  const body = input.blocks.map((b) => (b.kind === 'p' ? para(b) : table(b))).join('');
  const lines = (input.head ?? []).map((h, i) => `<w:p><w:pPr><w:jc w:val="left"/><w:ind w:firstLine="0"/><w:spacing w:after="0"/></w:pPr>${run(h, { bold: i === 0, size: i === 0 ? 12 : 10 })}</w:p>`).join('');
  // 2.2 cm square: the customer's letterhead puts the logo left of the company lines.
  const logoCell = input.logo
    ? `<w:p><w:pPr><w:ind w:firstLine="0"/><w:spacing w:after="0"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="792000" cy="792000"/><wp:docPr id="1" name="Logo"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="logo"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdLogo"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="792000" cy="792000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`
    : `<w:p><w:pPr><w:jc w:val="center"/><w:ind w:firstLine="0"/><w:spacing w:before="320" w:after="0"/></w:pPr>${run('LOGO', { size: 9 })}</w:p>`;
  const slotBorder = input.logo ? 'nil' : 'dashed';
  const head = input.head?.length
    ? `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr ${NS} ${DRAW_NS}><w:tbl><w:tblPr><w:tblW w:w="${WIDTH}" w:type="dxa"/><w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:right w:val="nil"/><w:insideV w:val="nil"/><w:insideH w:val="nil"/><w:bottom w:val="single" w:sz="6" w:color="000000"/></w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid><w:gridCol w:w="1400"/><w:gridCol w:w="${WIDTH - 1400}"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="1400" w:type="dxa"/><w:tcBorders><w:top w:val="${slotBorder}" w:sz="4"/><w:left w:val="${slotBorder}" w:sz="4"/><w:bottom w:val="${slotBorder}" w:sz="4"/><w:right w:val="${slotBorder}" w:sz="4"/></w:tcBorders></w:tcPr>${logoCell}</w:tc><w:tc><w:tcPr><w:tcW w:w="${WIDTH - 1400}" w:type="dxa"/><w:vAlign w:val="center"/></w:tcPr>${lines}</w:tc></w:tr></w:tbl><w:p><w:pPr><w:spacing w:after="0"/></w:pPr></w:p></w:hdr>`
    : null;
  const foot = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr ${NS}><w:p><w:pPr><w:pBdr><w:top w:val="single" w:sz="6" w:space="1" w:color="000000"/></w:pBdr><w:tabs><w:tab w:val="right" w:pos="${WIDTH}"/></w:tabs><w:ind w:firstLine="0"/><w:spacing w:after="0"/></w:pPr>${run(input.foot ?? '', { italic: true, size: 11 })}<w:r><w:tab/></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`;
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${body}<w:sectPr>${head ? '<w:headerReference w:type="default" r:id="rIdHead"/>' : ''}<w:footerReference w:type="default" r:id="rIdFoot"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1701" w:header="510" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="26"/><w:szCs w:val="26"/><w:lang w:val="vi-VN"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="288" w:lineRule="auto"/><w:ind w:firstLine="720"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${head ? '<Relationship Id="rIdHead" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>' : ''}<Relationship Id="rIdFoot" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/></Relationships>`;
  const types = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>${head ? '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' : ''}<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>`;
  const root = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(types), '_rels/.rels': strToU8(root), 'word/document.xml': strToU8(document), 'word/styles.xml': strToU8(styles),
    'word/_rels/document.xml.rels': strToU8(rels), 'word/footer1.xml': strToU8(foot),
  };
  if (head) files['word/header1.xml'] = strToU8(head);
  if (head && input.logo) {
    files[`word/media/logo.${input.logo.ext}`] = new Uint8Array(input.logo.data);
    files['word/_rels/header1.xml.rels'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdLogo" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/logo.${input.logo.ext}"/></Relationships>`);
  }
  return Buffer.from(zipSync(files, { level: 6 }));
}

/** Plain text from a .docx body: paragraphs on their own lines, tabs and breaks kept. */
export function docxText(data: Buffer): string {
  // Công báo's Word files name their parts with backslashes («word\document.xml»).
  const files = unzipSync(new Uint8Array(data), { filter: (f) => f.name.replace(/\\/g, '/') === 'word/document.xml' });
  const xml = Object.values(files)[0];
  if (!xml) throw new Error('Tệp Word không có nội dung văn bản.');
  return strFromU8(xml)
    .replace(/<w:tab\/>/g, '\t').replace(/<w:br[^>]*\/>/g, '\n').replace(/<\/w:p>\s*<\/w:tc>/g, '\t').replace(/<\/w:tr>/g, '\n').replace(/<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Lines of plain text as paragraphs: a line in capitals or starting «Điều N.» is bold, as in the template body. Lines written as a
 * Markdown table («| Buổi | Giờ |», the AI drafter writes them) become a real table instead of printing the pipes.
 */
export function textBlocks(text: string): DocxBlock[] {
  const out: DocxBlock[] = [];
  let grid: string[][] | null = null;
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    const t = line.trim();
    if (t.startsWith('|') && t.length > 1) {
      if (/^\|[\s|:-]+\|?$/.test(t)) continue;
      (grid ??= []).push(t.replace(/^\||\|$/g, '').split('|').map((c) => c.trim()));
      continue;
    }
    if (grid) { out.push({ kind: 'table', rows: grid, header: true }); grid = null; }
    const plain = t.replace(/\*\*/g, '');
    const heading = /^(Điều\s+\d+|Chương\s+[IVXLC\d]+|Mục\s+\d+)/iu.test(plain) || (plain.length > 2 && plain.length < 90 && plain === plain.toUpperCase() && /\p{L}/u.test(plain));
    out.push({ kind: 'p', text: heading ? plain : t, bold: heading });
  }
  if (grid) out.push({ kind: 'table', rows: grid, header: true });
  return out;
}

export const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Sends a Word file with a Vietnamese file name. */
export function sendDocx(res: { setHeader(k: string, v: string): unknown; send(b: Buffer): unknown }, name: string, buf: Buffer) {
  res.setHeader('Content-Type', DOCX_TYPE);
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`${name.replace(/[\\/:*?"<>|]+/g, '-').slice(0, 120)}.docx`)}`);
  res.send(buf);
}
