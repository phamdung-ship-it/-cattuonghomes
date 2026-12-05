// Renders the sample papers to PDF with a headless Chromium (Playwright, not a dependency of the app):
//   PLAYWRIGHT=<path to playwright/index.mjs> node scripts/sample-docs/make-pdfs.mjs
// The PDFs are committed beside this file, so loading the sample needs no browser.
import { mkdirSync } from 'node:fs';
import { DOCS, LOT, STRAYS } from './g09.mjs';
import { SALE_DOCS } from './sale.mjs';
import { diskName, SITE, SITE_DOCS } from './site.mjs';
import { NEW_DIR, NEW_DOCS, NEW_LEGAL, NEW_STRAYS } from './new.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright');
const CSS = `body{font:13pt 'Times New Roman',serif;line-height:1.45;margin:0}h1{font-size:15pt;text-align:center;margin:18px 0 4px}h2{font-size:13pt;text-align:center;font-weight:normal;margin:0 0 14px}
.head{display:flex;justify-content:space-between;text-align:center;font-size:12pt;margin-bottom:10px}.head>div:first-child{width:40%}.head>div:last-child{width:58%}.c{text-align:center}p{margin:6px 0;text-align:justify}
.t{border-collapse:collapse;width:100%;margin:8px 0;font-size:12pt}.t th,.t td{border:1px solid #333;padding:4px 6px;vertical-align:top}.t th{background:#eee}.r{text-align:right}
.sig{width:100%;margin-top:22px;text-align:center}.sig td{vertical-align:top;width:33%}.sig b,.sig i,.sig span{display:block}.sig i{font-size:11pt}.seal{margin:10px auto;width:86px;height:86px;border:2px solid #c0392b;border-radius:50%;color:#c0392b;font-weight:bold;line-height:86px}
.dwg{display:flex;flex-direction:column;gap:6px}.plan{width:100%;height:150mm}.tb{border-collapse:collapse;width:100%;font-size:10pt}.tb td{border:1.5px solid #222;padding:4px 6px}.page{break-after:page}.foot{position:fixed;bottom:0;left:0;right:0;text-align:center;font-size:9pt;color:#888}`;
const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
const page = await browser.newPage();
// ONLY=new renders one set: Chromium output is not byte-stable, so re-rendering the rest only churns git.
const ONLY = process.env.ONLY?.split(',');
const SETS = [[LOT, [...DOCS, ...STRAYS]], ['GB', SALE_DOCS], [SITE, SITE_DOCS], [NEW_DIR, [...NEW_DOCS, ...NEW_LEGAL, ...NEW_STRAYS]]].filter(([dir]) => !ONLY || ONLY.includes(dir));
let made = 0;
for (const [dir, docs] of SETS) for (const d of docs) {
  made++;
  const out = new URL(`./${dir}/`, import.meta.url).pathname;
  mkdirSync(out, { recursive: true });
  await page.setContent(`<!doctype html><html lang="vi"><meta charset="utf-8"><style>${CSS}</style><body>${d.html}<div class="foot">Tài liệu mẫu minh hoạ cho ERP Khối Home – không có giá trị pháp lý</div></body></html>`);
  await page.pdf({ path: out + (dir === SITE ? diskName(d.file) : d.file), format: 'A4', landscape: !!d.landscape, margin: d.landscape ? { top: '10mm', bottom: '12mm', left: '10mm', right: '10mm' } : { top: '18mm', bottom: '18mm', left: '22mm', right: '16mm' } });
}
await browser.close();
console.log(`${made} PDFs`);
