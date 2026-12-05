/**
 * Loads the Khối's per-building sale dossier templates (`kd.template` of their sales app: HĐMB, phụ lục, bản vẽ căn,
 * thông báo, biên bản…) into `sale_print_template`, matched by code, so «In bộ hồ sơ» prints the same papers. Templates
 * only: nothing of their customers is read. Reports what was found per kind and how each scope maps to our buildings.
 *
 *   KHACH_KD_URL=postgresql://postgres@127.0.0.1:55436/duan-noxh-ct npx tsx --env-file-if-exists=.env scripts/load-khach-templates.ts           dry run
 *   KHACH_KD_URL=… npx tsx --env-file-if-exists=.env scripts/load-khach-templates.ts --apply
 */
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { newPrisma } from '../src/db';
import type { PrismaClient } from '../src/generated/prisma/client';
import { scopeKeys } from '../src/sale/dossier';
import { fillable, labelOf } from '../src/sale/dossier-data';

export interface KhachTemplate { code: string; name: string; kind: string; ent: string; bo: string | null; scope: string; bedrooms: number | null; content: string; active: boolean }

export async function readTemplates(url: string): Promise<KhachTemplate[]> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    const rows = (await c.query(`select code, name, kind, coalesce(ent, 'unit') as ent, bo, coalesce(scope, '') as scope, bedrooms, content, coalesce(active, true) as active
      from kd.template where deleted_at is null and coalesce(is_demo, false) = false and code is not null and content is not null
        and (bo is not null or kind = 'ban_ve') order by code`)).rows as KhachTemplate[];
    return rows.map((r) => ({ ...r, name: r.name ?? r.code, kind: r.kind ?? '' }));
  } finally {
    await c.end();
  }
}

/** Writes by code: a template already here is replaced with theirs, a new one added; ours not in their list are left alone. */
export async function applyTemplates(prisma: PrismaClient, ts: KhachTemplate[], write: boolean) {
  // A dry run against a database not yet migrated still reports; writing needs the table.
  const have = new Set((await prisma.salePrintTemplate.findMany({ select: { code: true } }).catch((e: unknown) => { if (write) throw e; return []; })).map((t) => t.code));
  if (write) {
    for (const t of ts) {
      const data = { name: t.name, kind: t.kind, ent: t.ent, bo: t.bo, scope: t.scope, bedrooms: t.bedrooms, content: t.content, active: t.active };
      await prisma.salePrintTemplate.upsert({ where: { code: t.code }, create: { code: t.code, ...data }, update: data });
    }
  }
  return { added: ts.filter((t) => !have.has(t.code)).length, replaced: ts.filter((t) => have.has(t.code)).length };
}

/** Their project codes (the first part of their unit codes) and our project codes, as scripts/load-kd-app.ts maps them. */
const PROJECT: Record<string, string> = { TNT: '01', TN: '04', ECO: '05', TNS: '06', CTS: '07', DHP: '08' };
const norm = (s: string) => s.toUpperCase().replace(/[.\s]/g, '');

/** Each scope key against our units: a project-building key needs our units in that block (OTM.4 matches OTM4). */
export async function scopeMap(prisma: PrismaClient, ts: KhachTemplate[]) {
  const units = await prisma.saleUnit.groupBy({ by: ['projectCode', 'block'], _count: true });
  const keys = [...new Set(ts.flatMap((t) => scopeKeys(t.scope)))].sort();
  const rows = keys.map((key) => {
    const [p = '', b] = key.split('-');
    const ours = units.filter((u) => u.projectCode === PROJECT[p] && (!b || norm(u.block) === b));
    return { scope: key, project: PROJECT[p] ?? null, units: ours.reduce((s, u) => s + u._count, 0), blocks: ours.map((u) => u.block) };
  });
  const covered = new Set(rows.flatMap((r) => (r.scope.includes('-') ? r.blocks.map((b) => `${r.project}|${b}`) : [])));
  const bare = units.filter((u) => Object.values(PROJECT).includes(u.projectCode) && keys.includes(Object.keys(PROJECT).find((k) => PROJECT[k] === u.projectCode)!) && !covered.has(`${u.projectCode}|${u.block}`));
  return { rows, buildingsOnProjectSet: bare.map((u) => `${u.projectCode}/${u.block || '(trống)'} (${u._count} căn)`) };
}

export function fieldCoverage(ts: KhachTemplate[]) {
  const uses = new Map<string, number>();
  for (const t of ts) if (t.active) for (const m of t.content.matchAll(/\{([a-z_0-9]{2,40})(?:\|[^{}<]*)?\}/g)) uses.set(m[1]!, (uses.get(m[1]!) ?? 0) + 1);
  const all = [...uses].sort((a, b) => b[1] - a[1]);
  const filled = all.filter(([k]) => fillable(k));
  return { distinct: all.length, filled: filled.length, usesFilled: filled.reduce((s, [, n]) => s + n, 0), uses: all.reduce((s, [, n]) => s + n, 0), missing: all.filter(([k]) => !fillable(k)) };
}

async function main() {
  const url = process.env.KHACH_KD_URL;
  if (!url) throw new Error('Đặt KHACH_KD_URL trỏ tới bản sao CSDL app Kinh doanh của Khối (schema kd).');
  const write = process.argv.includes('--apply');
  const ts = await readTemplates(url);
  const count = (f: (t: KhachTemplate) => string) => Object.entries(ts.reduce<Record<string, number>>((m, t) => ({ ...m, [f(t)]: (m[f(t)] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}: ${v}`).join(', ');
  console.log(`Đọc được ${ts.length} mẫu (${ts.filter((t) => t.active).length} đang dùng)`);
  console.log(`Theo loại: ${count((t) => t.kind)}`);
  console.log(`Theo bộ: ${count((t) => t.bo ?? 'bản vẽ')}`);
  const prisma = newPrisma();
  try {
    const sm = await scopeMap(prisma, ts);
    console.log('Phạm vi mẫu → căn của mình:');
    for (const r of sm.rows) console.log(`  ${r.scope.padEnd(8)} → ${r.project ? `dự án ${r.project}` : 'không có dự án tương ứng'}${r.scope.includes('-') ? `, tòa ${r.blocks.join('/') || '(chưa có căn)'}` : ''}: ${r.units} căn`);
    if (sm.buildingsOnProjectSet.length) console.log(`Tòa chỉ có mẫu chung của dự án (không có mẫu riêng tòa): ${sm.buildingsOnProjectSet.join(', ')}`);
    const fc = fieldCoverage(ts);
    console.log(`Trường trộn: ${fc.filled}/${fc.distinct} trường điền được từ dữ liệu của mình (${fc.usesFilled}/${fc.uses} lượt dùng)`);
    console.log(`Chưa điền được (nhiều lượt dùng nhất): ${fc.missing.slice(0, 25).map(([k, n]) => `${k} ×${n} [${labelOf(k)}]`).join('; ')}`);
    const r = await applyTemplates(prisma, ts, write);
    console.log(`${write ? 'Đã ghi' : 'Sẽ ghi (thêm --apply để ghi)'}: thêm ${r.added}, thay ${r.replaced} mẫu`);
  } finally {
    await prisma.$disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
