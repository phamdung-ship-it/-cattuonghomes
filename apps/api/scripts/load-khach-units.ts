/**
 * Fills the unit specs of our sales units from the Khối's own sales app (`kd.unit`): floor, bedrooms, areas, door and
 * balcony direction and the list price, matched by unit code (TNS-A-0101, CTS-K-0201…). Specs only — no buyer, no
 * reservation, nothing personal. Units we have that they don't, and theirs we don't have, are counted and left alone.
 *
 *   npx tsx --env-file-if-exists=.env scripts/load-khach-units.ts                 dry run from the reference DB
 *   npx tsx --env-file-if-exists=.env scripts/load-khach-units.ts --apply
 *   npx tsx --env-file-if-exists=.env scripts/load-khach-units.ts --out=x.json    bundle only
 *   npx tsx --env-file-if-exists=.env scripts/load-khach-units.ts --from=x.json [--apply]
 *
 * KHACH_REF_URL points at a DB holding their `kd` schema (the local copy of their production DB).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { newPrisma } from '../src/db';
import type { PrismaClient } from '../src/generated/prisma/client';
import { PROJECT } from './load-kd-app';
import { refUrl } from './load-khach-legal';

export interface UnitSpec {
  code: string; floor: number | null; bedrooms: number | null; floorArea: number | null; landArea: number | null; direction: string; listPrice: number | null;
  /** Their project and building codes and sale state, for units we do not have yet (--create). */
  project?: string | null; block?: string | null; state?: string | null;
}

const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v));
/** Their board shows «door-balcony» (TB-TB); a unit with only one of them keeps that one. */
export const directionOf = (door: string | null, balcony: string | null, plain: string | null) =>
  door && balcony ? `${door}-${balcony}` : door || balcony || plain || '';

export async function readUnits(url: string): Promise<UnitSpec[]> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    const rows = (await c.query(`select u.code, u.floor, u.bedrooms, u.area_tt, u.area_xd, u.area_dat, u.door_dir, u.balcony_dir, u.direction, u.total_price, u.list_price,
        p.code as project, b.code as block, u.status as state
      from kd.unit u left join kd.project p on p.id = u.project_id left join kd.building b on b.id = u.building_id
      where u.deleted_at is null and coalesce(u.is_demo, false) = false`)).rows as Record<string, unknown>[];
    return rows.map((r) => ({
      code: String(r.code), floor: num(r.floor), bedrooms: num(r.bedrooms),
      floorArea: num(r.area_tt) ?? num(r.area_xd), landArea: num(r.area_dat),
      direction: directionOf(r.door_dir as string | null, r.balcony_dir as string | null, r.direction as string | null),
      listPrice: num(r.total_price) ?? num(r.list_price),
      project: (r.project as string | null) ?? null, block: (r.block as string | null) ?? null, state: (r.state as string | null) ?? null,
    }));
  } finally {
    await c.end();
  }
}

/** Only units still for sale are created: a sold one needs its buyer and contract, which come with the debt workbooks. */
const NEW_STATE: Record<string, 'NOT_LAUNCHED' | 'AVAILABLE'> = { chua_mo_ban: 'NOT_LAUNCHED', con_ban: 'AVAILABLE' };

export async function applyUnits(prisma: PrismaClient, specs: UnitSpec[], write: boolean, create = false) {
  const ours = await prisma.saleUnit.findMany({ where: { code: { in: specs.map((s) => s.code) } }, select: { id: true, code: true } });
  const byCode = new Map(ours.map((u) => [u.code, u.id]));
  const found = specs.filter((s) => byCode.has(s.code));
  if (write) {
    for (let i = 0; i < found.length; i += 200) {
      await prisma.$transaction(found.slice(i, i + 200).map((s) => prisma.saleUnit.update({
        where: { id: byCode.get(s.code)! },
        // Our own price list wins on the board; listPrice is only the fallback their sheet carries.
        data: { floor: s.floor, bedrooms: s.bedrooms, floorArea: s.floorArea, landArea: s.landArea, direction: s.direction, listPrice: s.listPrice === null ? undefined : Math.round(s.listPrice) },
      })));
    }
  }
  const missing = specs.filter((s) => !byCode.has(s.code));
  const creatable = create ? missing.filter((s) => s.project && PROJECT[s.project] && s.state && NEW_STATE[s.state]) : [];
  if (write && creatable.length) {
    await prisma.saleUnit.createMany({
      data: creatable.map((s) => ({
        projectCode: PROJECT[s.project!]!, block: s.block ?? '', code: s.code, kind: s.bedrooms === null && s.landArea ? 'Nhà liền kề' : 'Căn hộ', status: NEW_STATE[s.state!]!,
        floor: s.floor, bedrooms: s.bedrooms, floorArea: s.floorArea, landArea: s.landArea, direction: s.direction, listPrice: s.listPrice === null ? null : Math.round(s.listPrice),
      })),
      skipDuplicates: true,
    });
  }
  return { matched: found.length, theirsOnly: missing.length, created: creatable.length };
}

async function main() {
  const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=').slice(1).join('=');
  const write = process.argv.includes('--apply');
  const from = arg('from'); const out = arg('out');
  const specs: UnitSpec[] = from ? JSON.parse(readFileSync(from, 'utf8')) : await readUnits(refUrl());
  console.log(`Đọc được thông số ${specs.length} căn`);
  if (out) { writeFileSync(out, JSON.stringify(specs)); console.log(`Đã ghi gói ${out}`); return; }
  const prisma = newPrisma();
  try {
    const r = await applyUnits(prisma, specs, write, process.argv.includes('--create'));
    console.log(`${write ? 'Đã cập nhật' : 'Sẽ cập nhật (thêm --apply để ghi)'}: ${r.matched} căn; ${r.theirsOnly} căn bên Khối chưa có ở đây; tạo mới ${r.created} căn chưa bán (--create)`);
  } finally {
    await prisma.$disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
