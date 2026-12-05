// Builds the PDF user guide from docs/user-guide/guide.md, in the look of the Word file (scripts/build-guide.py).
//
//   node scripts/build-guide-pdf.mjs        writes docs/user-guide/Huong-dan-su-dung-ERP-Khoi-Home.pdf
//
// Needs pandoc and pdftotext, plus the Playwright and Chromium the browser robots use (PLAYWRIGHT / CHROME override them).
// It prints twice: the first pass finds the page of every heading, the second writes those pages into the contents.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const GUIDE = join(ROOT, 'docs/user-guide');
const OUT = join(GUIDE, 'Huong-dan-su-dung-ERP-Khoi-Home.pdf');
const HTML = join(GUIDE, '.guide.html');
const COVER_HTML = join(GUIDE, '.cover.html');
const BODY = join(GUIDE, '.body.pdf');
const COVER = join(GUIDE, '.cover.pdf');
const PLAYWRIGHT = process.env.PLAYWRIGHT ?? 'playwright';
const CHROME = process.env.CHROME;
const VERSION = JSON.parse(readFileSync(join(ROOT, 'apps/web/package.json'), 'utf8')).version;
const today = new Date().toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });

const plain = (s) => s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

function page(pages) {
  let body = execFileSync('pandoc', [join(GUIDE, 'guide.md'), '-f', 'gfm', '-t', 'html5'], { encoding: 'utf8' });
  let n = 0;
  const heads = [];
  body = body.replace(/<h([12])(?: id="[^"]*")?>([\s\S]*?)<\/h\1>/g, (_, l, t) => { const id = `m${++n}`; heads.push({ l, id, t: plain(t) }); return `<h${l} id="${id}">${t}</h${l}>`; });
  // A step and its screenshot share a page; a heading keeps its «Người thực hiện» line and first step.
  body = body.replace(/(<p><strong>Bước \d+\.<\/strong>[\s\S]*?<\/p>)\s*<p>(<img [^>]+>)<\/p>/g, '<div class="step">$1<figure>$2</figure></div>');
  body = body.replace(/<p>(<img [^>]+>)<\/p>/g, '<figure>$1</figure>');
  body = body.replace(/<p>Người thực hiện: ([\s\S]*?)<\/p>/g, '<p class="who">Người thực hiện: $1</p>');
  body = body.replace(/<p><strong>(Bước \d+\.)<\/strong>/g, '<p><strong class="n">$1</strong>');
  body = body.replace(/(<h2 [^>]*>[\s\S]*?<\/h2>\s*(?:<p class="who">[\s\S]*?<\/p>\s*)?(?:<div class="step">[\s\S]*?<\/figure><\/div>|<p>[\s\S]*?<\/p>))/g, '<div class="keep">$1</div>');
  const chapters = heads.filter((h) => h.l === '1' && /^\d+\./.test(h.t)).length;
  const flows = heads.filter((h) => h.l === '2').length;
  const toc = heads.map((h) => `<li class="l${h.l}"><a href="#${h.id}"><span>${h.t}</span><i></i><b>${pages[h.t] ?? ''}</b></a></li>`).join('');
  const logo = `data:image/png;base64,${readFileSync(join(ROOT, 'apps/web/public/logo-cattuong.png')).toString('base64')}`;
  const head = `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><base href="file://${GUIDE}/"><style>${CSS}</style></head><body>`;
  return { heads, cover: `${head}<section class="cover"><img class="logo" src="${logo}"><h1 class="t1">Hướng dẫn sử dụng</h1><div class="t2">ERP Khối Home</div>
<p class="sub">Tập đoàn Cát Tường · Khối Home<br>${chapters} phân hệ, ${flows} luồng nghiệp vụ, mỗi bước kèm ảnh màn hình</p>
<p class="addr"><span>Địa chỉ:</span> <b>https://home.cattuonggroup.ai.vn</b></p>
<p class="ver">Phiên bản ${VERSION} · ${today} · Ảnh chụp từ bản dùng thử, số liệu là dữ liệu mẫu.</p></section></body></html>`,
    html: `${head}<section class="toc"><h1 class="th">Mục lục</h1><ol>${toc}</ol></section><main>${body}</main></body></html>` };
}

const CSS = `
@page { size: A4; margin: 16mm 18mm 18mm 18mm; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font-family: Arial, Helvetica, sans-serif; font-size: 10.5pt; line-height: 1.5; color: #1f2937; margin: 0; }
a { color: inherit; text-decoration: none; }
.cover { height: 296mm; padding: 62mm 22mm 0; box-sizing: border-box; }
.cover .logo { width: 26mm; }
.cover .t1 { font-size: 30pt; color: #094C8C; margin: 9mm 0 0; line-height: 1.15; }
.cover .t2 { font-size: 30pt; font-weight: 700; color: #B7860B; line-height: 1.15; }
.cover .sub { font-size: 13pt; color: #5B6B7A; margin: 5mm 0 0; line-height: 1.5; }
.cover .addr { margin-top: 12mm; } .cover .addr span { color: #5B6B7A; }
.cover .ver { margin-top: 22mm; padding-top: 3mm; border-top: 1.5pt solid #FCBD11; font-size: 10pt; }
.toc { page-break-after: always; }
.th { font-size: 18pt; color: #B7860B; margin: 0 0 4mm; }
.toc ol { list-style: none; margin: 0; padding: 0; }
.toc a { display: flex; align-items: baseline; gap: 2mm; color: #094C8C; }
.toc i { flex: 1; border-bottom: 1px dotted #9ca3af; transform: translateY(-1mm); }
.toc b { font-weight: 400; min-width: 8mm; text-align: right; }
.toc .l1 { margin-top: 3mm; font-weight: 700; } .toc .l1 b { font-weight: 700; }
.toc .l2 { padding-left: 7mm; font-size: 9.5pt; line-height: 1.65; }
main h1 { page-break-before: always; font-size: 16pt; color: #094C8C; margin: 0 0 5mm; padding-bottom: 2mm; border-bottom: 1.5pt solid #FCBD11; }
main h2 { font-size: 13pt; color: #094C8C; margin: 7mm 0 2mm; break-after: avoid; }
p { margin: 0 0 2.5mm; }
.who { color: #5B6B7A; break-after: avoid; } .who strong { color: #1f2937; }
.n { color: #B7860B; }
.step, .keep, figure { break-inside: avoid; page-break-inside: avoid; }
.step { margin-bottom: 3mm; }
figure { margin: 1mm 0 4mm; text-align: center; }
figure img { width: 165mm; max-height: 110mm; object-fit: contain; }
table { width: 100%; border-collapse: collapse; font-size: 9.5pt; margin: 2mm 0 5mm; }
thead { display: table-header-group; } tr { break-inside: avoid; }
th { background: #094C8C; color: #fff; text-align: left; padding: 1.8mm 2.5mm; } th strong { color: #fff; }
td { padding: 1.6mm 2.5mm; border: 1px solid #dfe5ee; vertical-align: top; }
tbody tr:nth-child(even) td { background: #F2F6FB; }
`;

/** The cover prints on its own, without the footer; page numbers then count from the contents. */
async function print(file, out, footer) {
  const { chromium } = createRequire(import.meta.url)(PLAYWRIGHT);
  const browser = await chromium.launch({ executablePath: CHROME });
  const p = await browser.newPage();
  await p.goto(`file://${file}`, { waitUntil: 'load' });
  await p.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {}))));
  const foot = '<div style="width:100%;text-align:center;font:7.5pt Arial;color:#5B6B7A">Hướng dẫn sử dụng · ERP Khối Home · Trang <span class="pageNumber"></span></div>';
  await p.pdf({ path: out, preferCSSPageSize: true, printBackground: true, displayHeaderFooter: footer, headerTemplate: '<div></div>', footerTemplate: footer ? foot : '<div></div>', ...(footer ? {} : { margin: { top: 0, bottom: 0, left: 0, right: 0 }, pageRanges: '1' }) });
  await browser.close();
}

function pagesOf(heads) {
  const total = Number(execFileSync('pdfinfo', [BODY], { encoding: 'utf8' }).match(/Pages:\s+(\d+)/)[1]);
  const text = Array.from({ length: total }, (_, i) => execFileSync('pdftotext', ['-f', String(i + 1), '-l', String(i + 1), '-layout', BODY, '-'], { encoding: 'utf8' }).replace(/\s+/g, ' '));
  // The body starts after the contents: the first page with the first heading but not «Mục lục».
  let at = text.findIndex((t) => t.includes(heads[0].t) && !t.includes('Mục lục'));
  const out = {};
  for (const h of heads) {
    const found = text.findIndex((t, i) => i >= at && t.includes(h.t));
    if (found >= 0) { out[h.t] = found + 1; at = found; }
  }
  return out;
}

let pages = {};
for (let pass = 0; pass < 3; pass++) {
  const { heads, cover, html } = page(pages);
  writeFileSync(HTML, html);
  if (!pass) { writeFileSync(COVER_HTML, cover); await print(COVER_HTML, COVER, false); }
  await print(HTML, BODY, true);
  const next = pagesOf(heads);
  const same = JSON.stringify(next) === JSON.stringify(pages);
  pages = next;
  if (same) break;
}
execFileSync('pdfunite', [COVER, BODY, OUT]);
execFileSync('rm', ['-f', HTML, COVER_HTML, BODY, COVER]);
console.log(`${OUT}: ${execFileSync('pdfinfo', [OUT], { encoding: 'utf8' }).match(/Pages:\s+(\d+)/)[1]} trang`);
