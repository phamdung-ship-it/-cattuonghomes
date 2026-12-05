/**
 * IFC → Fragments (the 3D view), run as its own Node process so a large model cannot take the API down:
 *   node --max-old-space-size=<MB> ifc-to-frag.js <request.json>
 * Request: { ifcPath, outPath }. Stdout, one JSON per line: { progress: { percent, message }, rssMb } and finally
 * { done: { ok: true, items, categories, peakRssMb, seconds, converter } } or { done: { ok: false, code, message } }.
 * Ported from the Khối's app (bim/lib/xem-3d-chuyen.ts). No database, no network.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import * as FRAGS from '@thatopen/fragments';
import { converterVersion, webIfcDir } from './versions';

const STAGES: Record<string, [number, number, string]> = {
  conversion: [0, 2, 'Mở tệp IFC'], geometries: [2, 60, 'Dựng hình học'], attributes: [60, 80, 'Đọc thuộc tính'], relations: [80, 95, 'Đọc liên kết tầng, loại, vật liệu'],
};

let peak = 0;
const rss = () => { const r = Math.round(process.memoryUsage().rss / 1048576); peak = Math.max(peak, r); return r; };
const say = (o: unknown) => process.stdout.write(`${JSON.stringify(o)}\n`);

function failure(e: unknown) {
  const m = String((e as Error)?.message ?? e);
  if (/memory|heap|allocation|out of bounds/i.test(m) || (e as Error)?.name === 'RangeError') return { code: 'OUT_OF_MEMORY', message: 'Mô hình cần nhiều bộ nhớ hơn cấu hình cho phép — báo quản trị.' };
  return { code: 'BAD_FILE', message: `Không dựng được mô hình 3D từ tệp IFC (${m.slice(0, 160)}) — đề nghị tư vấn xuất lại tệp IFC.` };
}

async function run(requestPath: string) {
  const t0 = Date.now();
  const req = JSON.parse(readFileSync(requestPath, 'utf8')) as { ifcPath: string; outPath: string };
  say({ progress: { percent: 0, message: 'Mở tệp IFC' }, rssMb: rss() });
  const bytes = new Uint8Array(readFileSync(req.ifcPath));
  if (!/^\s*ISO-10303-21;/.test(Buffer.from(bytes.subarray(0, 64)).toString('latin1').replace(/^\uFEFF|^ï»¿/, ''))) {
    say({ done: { ok: false, code: 'BAD_FILE', message: 'Tệp không phải IFC (thiếu dòng đầu ISO-10303-21;) — tải lại tệp IFC hợp lệ.' } });
    return;
  }
  const importer = new FRAGS.IfcImporter();
  importer.wasm = { absolute: true, path: webIfcDir() };
  let last = 0;
  const out = await importer.process({
    bytes, raw: false,
    progressCallback: (p: number, d: { process?: string; state?: string }) => {
      const now = Date.now();
      if (now - last < 1000 && p < 1) return;
      last = now;
      const s = STAGES[d?.process ?? ''];
      const pct = s ? s[0] + (s[1] - s[0]) * Math.min(1, Math.max(0, p)) : Math.min(95, p * 95);
      say({ progress: { percent: Math.round(pct * 10) / 10, message: s?.[2] ?? 'Đang dựng mô hình 3D' }, rssMb: rss() });
    },
  });
  writeFileSync(req.outPath, out);
  say({ progress: { percent: 96, message: 'Kiểm bản xem vừa dựng' }, rssMb: rss() });
  const check = new FRAGS.SingleThreadedFragmentsModel('check', out);
  await check.ready;
  const items = check.getItemsWithGeometry().length;
  const categories = check.getCategories().length;
  check.dispose();
  rss();
  const peakRssMb = Math.max(peak, Math.round((process.resourceUsage().maxRSS * 1024) / 1048576));
  say({ done: { ok: true, items, categories, peakRssMb, seconds: Math.round((Date.now() - t0) / 100) / 10, converter: converterVersion() } });
}

const arg = process.argv[2];
if (!arg) {
  process.stderr.write('usage: ifc-to-frag <request.json>\n');
  process.exit(2);
}
run(arg).then(() => process.exit(0), (e: unknown) => { say({ done: { ok: false, ...failure(e), peakRssMb: peak } }); process.exit(3); });
