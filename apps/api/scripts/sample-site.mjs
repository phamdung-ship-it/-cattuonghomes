// Second half of «Dự án mẫu» (after `npm run load:sample`): drawings, acceptance, a non-conformity,
// payment claims and a few filed papers, made through the API as the trial accounts would, so every
// signature and gate is the app's own.
//
//   node scripts/sample-site.mjs <API base URL>      e.g. https://home-api.cattuonggroup.ai.vn
const BASE = (process.argv[2] ?? 'http://localhost:3040').replace(/\/$/, '');
const PASSWORD = process.env.TRIAL_PASSWORD;
const P = '99';

import { readFileSync } from 'node:fs';
import { diskName } from './sample-docs/site.mjs';

// Each attached paper is a real page from sample-docs/site (make-pdfs.mjs), named as the paper it stands for.
const paperOf = (name) => readFileSync(new URL(`./sample-docs/site/${diskName(name)}`, import.meta.url));

async function login(username) {
  const r = await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password: PASSWORD }) });
  if (!r.ok) throw new Error(`login ${username}: ${r.status} ${await r.text()}`);
  const cookie = r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  return async (method, path, body) => {
    const form = body instanceof FormData;
    const res = await fetch(`${BASE}${path}`, { method, headers: { cookie, ...(body && !form && { 'content-type': 'application/json' }) }, body: body ? (form ? body : JSON.stringify(body)) : undefined });
    const text = await res.text();
    if (!res.ok) throw new Error(`${username} ${method} ${path}: ${res.status} ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : null;
  };
}

const upload = (as, ownerType, ownerId, name) => {
  const f = new FormData();
  f.set('ownerType', ownerType);
  f.set('ownerId', ownerId);
  f.set('file', new Blob([paperOf(name)], { type: 'application/pdf' }), name);
  return as('POST', '/files', f);
};

const head = await login('pmo.truongphong');
const qs = await login('pmo.qs');
const chief = await login('pmo.giamsat1');
const site = await login('pmo.giamsat2');
const mep = await login('pmo.hate');

const contracts = (await head('GET', `/contracts?project=${P}&size=100`)).items.filter((c) => c.kind === 'CONSTRUCTION');
const byLot = Object.fromEntries(contracts.map((c) => [c.lot?.code, c]));
const items = async (lot) => { const r = await qs('GET', `/payments/${byLot[lot].id}`); return r.items ?? r.contract.items; };

// Drawings: issued sheets with their file, one revised (A superseded by B), one still a draft, one change.
const SHEETS = [
  ['G03', 'G03-KC-01', 'Mặt bằng móng cọc', 'Kết cấu'], ['G03', 'G03-KC-02', 'Kết cấu sàn điển hình', 'Kết cấu'], ['G03', 'G03-KT-01', 'Mặt bằng kiến trúc tầng điển hình', 'Kiến trúc'],
  ['G07', 'G07-HT-01', 'Mặt bằng tổng thể đường giao thông', 'Hạ tầng'], ['G07', 'G07-TN-01', 'Mạng lưới thoát nước mưa', 'Hạ tầng'], ['G05', 'G05-KT-01', 'Mặt đứng trung tâm thương mại', 'Kiến trúc'],
];
const dwg = {};
for (const [lot, code, name, discipline] of SHEETS) {
  const d = await head('POST', '/drawings', { projectCode: P, lotCode: lot, code, revision: 'A', name, discipline });
  await upload(head, 'drawing', d.id, `${code}_A.pdf`);
  await head('POST', `/drawings/${d.id}/status`, { status: 'ISSUED' });
  dwg[code] = d;
}
const revB = await head('POST', '/drawings', { projectCode: P, lotCode: 'G03', code: 'G03-KC-02', revision: 'B', name: 'Kết cấu sàn điển hình (bổ sung lỗ mở kỹ thuật)', discipline: 'Kết cấu' });
await upload(head, 'drawing', revB.id, 'G03-KC-02_B.pdf');
await head('POST', `/drawings/${revB.id}/status`, { status: 'ISSUED' });
await head('POST', '/drawings', { projectCode: P, lotCode: 'G03', code: 'G03-ME-01', revision: 'A', name: 'Cấp thoát nước trong nhà', discipline: 'Cơ điện' });
const change = await head('POST', '/drawings', { projectCode: P, lotCode: 'G07', code: 'G07-HT-02', revision: 'A', name: 'Điều chỉnh cao độ nút giao N3', discipline: 'Hạ tầng', note: 'Phát sinh do cao độ hiện trạng thấp hơn khảo sát' });
await head('POST', `/drawings/${change.id}/status`, { status: 'CHANGE' }).catch(() => undefined);

// Acceptance: requested by the lot's engineer, checked, the minutes filed, signed by the site head.
let signed = 0;
async function accept(as, lot, location, item, quantity, drawing, file) {
  const r = await as('POST', '/inspections', { projectCode: P, lotCode: lot, location, itemId: item.id, quantity: String(quantity), ...(drawing && { drawingId: drawing.id }) });
  await as('POST', `/inspections/${r.id}/result`, { status: 'PASSED', result: 'Đạt yêu cầu theo bản vẽ và tiêu chuẩn' });
  await upload(as, 'inspection', r.id, file);
  await chief('POST', `/inspections/${r.id}/sign`);
  signed++;
  return r;
}
const g03 = await items('G03'), g07 = await items('G07'), g05 = await items('G05');
// A part of what is still open on the item: load:sample already accepted the lot up to its plan.
const share = (i, part) => Math.max(1, Math.floor((Number(i.quantity) - Number(i.accepted ?? 0)) * part));
await accept(site, 'G03', 'CT-03 · Móng M1, trục 1-8', g03[0], share(g03[0], 0.45), dwg['G03-KC-01'], 'BBNT-G03-001.pdf');
await accept(site, 'G03', 'CT-03 · Móng M2, trục 8-16', g03[0], share(g03[0], 0.35), dwg['G03-KC-01'], 'BBNT-G03-002.pdf');
await accept(site, 'G03', 'CT-03 · Tầng 2', g03[1], share(g03[1], 0.12), revB, 'BBNT-G03-003.pdf');
await accept(mep, 'G07', 'Tuyến N1 · Km0+000 - Km0+450', g07[0], share(g07[0], 0.4), dwg['G07-HT-01'], 'BBNT-G07-001.pdf');
await accept(mep, 'G07', 'Tuyến N1 · Km0+000 - Km0+450', g07[1], share(g07[1], 0.3), dwg['G07-HT-01'], 'BBNT-G07-002.pdf');
await accept(mep, 'G07', 'Tuyến D2 · Cống D800', g07[3], share(g07[3], 0.25), dwg['G07-TN-01'], 'BBNT-G07-003.pdf');
await accept(site, 'G05', 'TTTM · Móng trục A-D', g05[0], share(g05[0], 0.5), dwg['G05-KT-01'], 'BBNT-G05-001.pdf');

// One failed at a place: a non-conformity stays open there; one passed but not yet signed; one waiting.
const bad = await mep('POST', '/inspections', { projectCode: P, lotCode: 'G07', location: 'Tuyến N2 · Km0+200', itemId: g07[1].id, quantity: String(share(g07[1], 0.1)) });
await mep('POST', `/inspections/${bad.id}/result`, { status: 'FAILED', result: 'Độ chặt K95 chưa đạt tại 3/5 điểm thí nghiệm', severe: false });
const unsigned = await site('POST', '/inspections', { projectCode: P, lotCode: 'G03', location: 'CT-03 · Tầng 3', itemId: g03[1].id, quantity: String(share(g03[1], 0.08)), drawingId: revB.id });
await site('POST', `/inspections/${unsigned.id}/result`, { status: 'PASSED', result: 'Đạt, chờ biên bản có chữ ký tư vấn giám sát' });
await site('POST', '/inspections', { projectCode: P, lotCode: 'G05', location: 'TTTM · Móng trục D-H', itemId: g05[0].id, quantity: String(share(g05[0], 0.3)) });

// Payment: G03 and G07 claim what is accepted; G03's is confirmed and approved, G07's waits for the head.
let claims = 0;
for (const lot of ['G03', 'G07', 'G05']) {
  const c = await qs('POST', `/payments/${byLot[lot].id}/claims`, {});
  claims++;
  if (lot === 'G05') continue;
  await chief('POST', `/payments/claims/${c.id}/confirm`);
  if (lot === 'G03') await qs('POST', `/payments/claims/${c.id}/approve`);
}

// A few papers filed in the project records, one in each of the first leaf folders.
const tree = await head('GET', `/dossier/${P}`);
const parents = new Set(tree.folders.map((f) => f.parentId).filter(Boolean));
const leaves = tree.folders.filter((f) => !parents.has(f.id) && !f.adds && !f.private && !tree.notRequired.includes(f.code)).slice(0, 14);
for (const f of leaves) await upload(head, 'dossier', f.id, `${(f.code ?? 'TL').replace(/\./g, '-')}_${f.name.slice(0, 40)}.pdf`);

console.log({ drawings: SHEETS.length + 3, signed, claims, filed: leaves.length });
