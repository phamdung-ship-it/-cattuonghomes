import ExcelJS from 'exceljs';
import { strFromU8, unzipSync } from 'fflate';
import { PDFDocument } from 'pdf-lib';

export type Part = { kind: 'text'; text: string } | { kind: 'image'; mediaType: string; data: string } | { kind: 'file'; mediaType: string; data: string };

/** The first pages carry the number, date, issuer and parties; a 300-page dossier adds cost, not answers. */
export const PAGES = 6;
const MAX_TEXT = 40_000;
/** Above this the file is not opened at all: it is classified from its name and folder only. */
export const MAX_READ_BYTES = 150 * 1024 * 1024;

const IMAGES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };

const xmlText = (xml: string) => xml.replace(/<\/w:p>|<\/a:p>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/\n{3,}/g, '\n\n').trim();

/** What the reader is shown of one file; `note` says what was left out so the prompt can say so. */
export async function partsOf(name: string, data: Buffer): Promise<{ parts: Part[]; note: string }> {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (data.length > MAX_READ_BYTES) return { parts: [], note: 'Tệp quá lớn nên chỉ có tên và thư mục.' };
  try {
    if (ext === 'pdf') {
      const doc = await PDFDocument.load(data, { ignoreEncryption: true, updateMetadata: false });
      const pages = doc.getPageCount();
      if (pages <= PAGES && data.length <= 20 * 1024 * 1024) return { parts: [{ kind: 'file', mediaType: 'application/pdf', data: data.toString('base64') }], note: `${pages} trang.` };
      const head = await PDFDocument.create();
      for (const p of await head.copyPages(doc, [...Array(Math.min(PAGES, pages)).keys()])) head.addPage(p);
      return { parts: [{ kind: 'file', mediaType: 'application/pdf', data: Buffer.from(await head.save()).toString('base64') }], note: `${pages} trang, chỉ gửi ${Math.min(PAGES, pages)} trang đầu.` };
    }
    if (IMAGES[ext]) return { parts: [{ kind: 'image', mediaType: IMAGES[ext]!, data: data.toString('base64') }], note: 'Ảnh chụp.' };
    if (ext === 'docx' || ext === 'pptx') {
      const files = unzipSync(new Uint8Array(data), { filter: (f) => f.name === 'word/document.xml' || /^ppt\/slides\/slide\d+\.xml$/.test(f.name) });
      const text = Object.keys(files).sort().map((k) => xmlText(strFromU8(files[k]!))).join('\n\n');
      return { parts: [{ kind: 'text', text: text.slice(0, MAX_TEXT) }], note: text.length > MAX_TEXT ? 'Văn bản dài, chỉ gửi phần đầu.' : '' };
    }
    if (ext === 'xlsx') {
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(data as unknown as ArrayBuffer);
      const lines: string[] = [];
      for (const sheet of book.worksheets.slice(0, 3)) {
        lines.push(`# ${sheet.name}`);
        sheet.eachRow((row, n) => { if (n <= 150) lines.push((row.values as unknown[]).slice(1).map((v) => (v && typeof v === 'object' && 'result' in v ? String((v as { result: unknown }).result) : v ?? '')).join(' | ')); });
      }
      const text = lines.join('\n');
      return { parts: [{ kind: 'text', text: text.slice(0, MAX_TEXT) }], note: 'Bảng tính, tối đa 3 trang và 150 dòng mỗi trang.' };
    }
    if (['txt', 'csv', 'xml'].includes(ext)) return { parts: [{ kind: 'text', text: data.toString('utf8').slice(0, MAX_TEXT) }], note: '' };
  } catch {
    return { parts: [], note: 'Không mở được nội dung tệp nên chỉ có tên và thư mục.' };
  }
  return { parts: [], note: 'Định dạng chưa đọc được nội dung nên chỉ có tên và thư mục.' };
}
