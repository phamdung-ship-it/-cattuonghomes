// Third part of «Dự án mẫu» (after load:sample and sample-site.mjs): lot G09 from the decision approving the lot
// to the decision approving its final account, then the social-housing sale price. Each paper goes into the
// project inbox and is filed the way its owner files it, so the contract book, bonds, payments, the lot's steps
// and the price dossier are the app's own doing.
//
//   node scripts/sample-flow.mjs <API base URL>      e.g. https://home-api.cattuonggroup.ai.vn
//   add --folders-only to lay the lot's folders down and stop, for walking the flow by hand.
import { readFileSync } from 'node:fs';
import { DOCS, LOT } from './sample-docs/g09.mjs';
import { PRICE, SALE_DOCS } from './sample-docs/sale.mjs';

const BASE = (process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'http://localhost:3040').replace(/\/$/, '');
const FOLDERS_ONLY = process.argv.includes('--folders-only');
const PASSWORD = process.env.TRIAL_PASSWORD;
const P = '99';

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
const as = { 'pmo.qs': await login('pmo.qs'), 'pmo.phaply': await login('pmo.phaply'), 'pmo.thietke': await login('pmo.thietke') };
const call = as['pmo.qs'];

/** Drops the paper in the inbox, then files it as its owner would after reading it. */
async function file(who, dir, d, choice) {
  const f = new FormData();
  f.set('ownerType', 'dossier');
  f.set('ownerId', inbox.id);
  f.set('file', new Blob([readFileSync(new URL(`./sample-docs/${dir}/${d.file}`, import.meta.url))], { type: 'application/pdf' }), d.file);
  const stored = await as[who]('POST', '/files', f);
  const item = (await call('GET', `/intake/${P}`)).items.find((i) => i.fileId === stored.id);
  await as[who]('POST', `/intake/item/${item.id}/confirm`, { docType: d.docType, title: d.title, number: d.number, issuedOn: d.issuedOn, issuer: d.issuer, fields: d.fields, ...choice });
}

// The lot's folder sits under a building in «04 Xây dựng»; the sample has no buildings yet, so one is added.
let tree = await call('GET', `/dossier/${P}`);
const kids = (id) => tree.folders.filter((f) => f.parentId === id);
const build = tree.folders.find((f) => !f.parentId && f.code === '04');
let work = kids(build.id).find((f) => f.name === 'Khu nhà liền kề LK1–LK4');
if (!work) { await call('POST', `/dossier/${P}/folders`, { parentId: build.id, name: 'Khu nhà liền kề LK1–LK4' }); tree = await call('GET', `/dossier/${P}`); work = kids(build.id).find((f) => f.name === 'Khu nhà liền kề LK1–LK4'); }
const costs = kids(work.id).find((f) => f.adds === 'lot');
let lot = kids(costs.id).find((f) => f.name.startsWith(LOT));
if (!lot) { await call('POST', `/dossier/${P}/folders`, { parentId: costs.id, name: `${LOT} - Nhà liền kề` }); tree = await call('GET', `/dossier/${P}`); lot = kids(costs.id).find((f) => f.name.startsWith(LOT)); }
const folder = (name) => kids(lot.id).find((f) => f.name === name)?.id ?? (() => { throw new Error(`Không thấy thư mục «${name}» của ${LOT}`); })();
const inbox = tree.folders.find((f) => !f.parentId && f.code === '00');

if (FOLDERS_ONLY) { console.log(`Đã có thư mục ${LOT} trong «04 Xây dựng / Khu nhà liền kề LK1–LK4»`); process.exit(0); }
for (const d of DOCS) await file('pmo.qs', LOT, d, { folderId: folder(d.folder), lotCode: LOT, stepCode: d.step });
for (const d of SALE_DOCS) await file(d.as, 'GB', d, { folderId: tree.folders.find((f) => f.code === d.folderCode).id, lotCode: null, stepCode: null });
await as['pmo.phaply']('PUT', `/projects/${P}/sale-price/PROPOSED`, PRICE);
const life = await call('GET', `/projects/${P}/lots/${LOT}/life`);
const price = await call('GET', `/projects/${P}/sale-price`);
console.log({ papers: DOCS.length + SALE_DOCS.length, steps: `${life.done}/${life.total}`, pricePerM2: price.proposed.perM2 });
