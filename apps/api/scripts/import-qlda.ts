import { fold, parseDate, searchText, sheetRows, text } from '@home/server-kit';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { newPrisma } from '../src/db';
import { ITEM_CODE, PACKAGE_SEQ, PROJECT_CODE, WORK_KINDS, WORK_PART } from '../src/catalog/codes';
import type { PrismaClient, ProjectStage } from '../src/generated/prisma/client';

/**
 * Loads MD01–MD04 from the QLDA Excel set (2026_Danhmuc_*.xlsx). Only adds what is missing, so a row
 * someone has since corrected in the app is never overwritten. Prints what it had to invent or
 * skip, for HOME-PMO-04 to review: the old files point at works and items they never list.
 *
 *   npm run import:qlda -- <folder>
 */

type Row = Record<string, unknown>;

// Codes for the investors named in 2026_Danhmuc_Duan_fn.xlsx; the admin can rename them later.
const INVESTOR_CODES: Record<string, string> = {
  'cong ty cp cat tuong': 'CT',
  'cong ty tnhh qln tnt': 'TNT',
  'cong ty cp tm va dtpt thong nhat': 'TN',
  'cong ty cp dau tu va xay dung dai hung phat': 'DHP',
  'cong ty cp dau tu xay dung va thuong mai tong hop tien dat': 'TD',
};

function stageOf(status: string): ProjectStage {
  const s = fold(status);
  if (s.includes('hoan thanh')) return 'COMPLETED';
  if (s.includes('dang thuc hien')) return 'IN_PROGRESS';
  return 'PREPARING';
}

/** The rows under the first row that has `first` as a cell, keyed by that row's headings. */
async function table(file: string, first: string): Promise<Row[]> {
  const rows = await sheetRows(readFileSync(file));
  const at = rows.findIndex((r) => r.some((c) => text(c) === first));
  if (at < 0) throw new Error(`${file}: no heading «${first}»`);
  const head = rows[at]!.map(text);
  return rows.slice(at + 1)
    .filter((r) => r.some((c) => text(c)))
    .map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]]).filter(([h]) => h)));
}

const files = (dir: string, pattern: RegExp) =>
  (readdirSync(dir, { recursive: true }) as string[]).filter((f) => pattern.test(basename(f))).map((f) => join(dir, f));

/** «06. Cửa chống ngập tầng hầm - Nhà ABC» → «Cửa chống ngập tầng hầm»: the number and the work go. */
const bareName = (name: string) => name.replace(/^\d+\.\s*/, '').split(/\s+-\s*/)[0]!.trim();
const opt = (v: unknown) => text(v) || null;
const day = (v: unknown) => { const d = parseDate(v); return d ? new Date(d) : null; };

export interface ImportReport {
  counts: Record<string, number>;
  invented: string[];
  skipped: string[];
}

/**
 * The export has only the legal title and an abbreviation («TĐ»), neither of which tells people
 * which project it is. These are the names the Khối uses; PMO edits them on the Dự án screen.
 */
const DISPLAY_NAMES: Record<string, string> = {
  '01': 'Nhà ở thu nhập thấp',
  '02': 'Cát Tường New',
  '03': 'Cát Tường Korea',
  '04': 'NOXH Thống Nhất',
  '05': 'Cát Tường Eco',
  '06': 'Thống Nhất Smart City',
  '07': 'Cát Tường Smart City',
  '08': 'Đại Hưng Phát',
  '09': 'Yên Trung 2,7ha',
  '10': 'TM-DV Đông Tiến',
};

export async function importQlda(prisma: PrismaClient, dir: string): Promise<ImportReport> {
  const invented: string[] = [];
  const skipped: string[] = [];

  const projectRows = await table(files(dir, /^2026_Danhmuc_Duan/i)[0]!, 'Mã dự án');
  const entities = await prisma.legalEntity.findMany();
  const entityByName = new Map(entities.map((e) => [fold(e.name), e.code]));
  for (const r of projectRows) {
    const name = text(r['Đơn vị quản lý khối']);
    if (!name || entityByName.has(fold(name))) continue;
    const entityCode = INVESTOR_CODES[fold(name)] ?? `PN${entityByName.size + 1}`;
    await prisma.legalEntity.upsert({ where: { code: entityCode }, create: { code: entityCode, name, search: searchText(entityCode, name) }, update: {} });
    entityByName.set(fold(name), entityCode);
  }

  const projects = projectRows.filter((r) => PROJECT_CODE.test(text(r['Mã dự án']))).map((r) => {
    const projectCode = text(r['Mã dự án']);
    const name = text(r['Tên dự án']);
    return {
      code: projectCode,
      name,
      shortName: opt(r['Tên viết tắt']),
      displayName: DISPLAY_NAMES[projectCode] ?? null,
      investorCode: entityByName.get(fold(text(r['Đơn vị quản lý khối']))) ?? null,
      location: opt(r['Địa điểm xây dựng']),
      kind: opt(r['Loại dự án']),
      grade: opt(r['Cấp công trình']),
      fundingSource: opt(r['Nguồn vốn']),
      decisionBy: opt(r['Cấp quyết định đầu tư']),
      scale: opt(r['Quy mô công trình']),
      startsOn: day(r['Ngày bắt đầu']),
      endsOn: day(r['Ngày kết thúc']),
      stage: stageOf(text(r['Tình trạng thực tế'])),
      search: searchText(projectCode, name, text(r['Tên viết tắt']), DISPLAY_NAMES[projectCode]),
    };
  });
  const projectsBefore = await prisma.project.count();
  await prisma.project.createMany({ data: projects, skipDuplicates: true });
  const projectCodes = new Set((await prisma.project.findMany({ select: { code: true } })).map((p) => p.code));

  const works = new Map<string, { code: string; projectCode: string; name: string; kind: string | null; startsOn: Date | null; endsOn: Date | null; search: string }>();
  for (const f of files(dir, /congtrinh/i)) {
    for (const r of await table(f, 'Mã công trình')) {
      const workCode = text(r['Mã công trình']);
      const [projectCode, part] = workCode.split('.');
      if (!projectCodes.has(projectCode!) || !WORK_PART.test(part ?? '')) { skipped.push(`Công trình ${workCode}: mã không đúng dạng DA.CT`); continue; }
      const kind = text(r['Loại công trình']);
      const name = text(r['Tên công trình']);
      works.set(workCode, { code: workCode, projectCode: projectCode!, name, kind: WORK_KINDS[kind] ? kind : null, startsOn: day(r['Ngày bắt đầu']), endsOn: day(r['Ngày kết thúc']), search: searchText(workCode, name) });
    }
  }

  // The library is the old per-type codes; a code's name is the one its works use most, without
  // the « - Nhà ABC» tail that names the work.
  const itemNames = new Map<string, Map<string, number>>();
  for (const f of files(dir, /hangmuc_fn/i)) {
    for (const r of await table(f, 'Mã')) {
      const itemCode = text(r['Mã']).split('.')[2] ?? '';
      if (!ITEM_CODE.test(itemCode) || /^\d+$/.test(itemCode)) continue;
      const name = bareName(text(r['Tên']));
      const names = itemNames.get(itemCode) ?? new Map<string, number>();
      names.set(name, (names.get(name) ?? 0) + 1);
      itemNames.set(itemCode, names);
    }
  }
  const items = new Map([...itemNames].map(([itemCode, names]) => {
    const name = [...names].sort((a, b) => b[1] - a[1])[0]![0];
    return [itemCode, { code: itemCode, name, search: searchText(itemCode, name) }];
  }));

  const packages: { code: string; workCode: string; itemCode: string; name: string; budget: number | null; status: 'IN_PROGRESS' | 'PLANNED'; search: string }[] = [];
  for (const f of files(dir, /goithau/i)) {
    const old = /_fn/i.test(f);
    for (const r of await table(f, old ? 'Mã' : 'Mã gói thầu')) {
      const raw = text(old ? r['Mã'] : r['Mã gói thầu']).replace(/\.+$/, '');
      const name = text(old ? r['Tên'] : r['Tên gói thầu']);
      const [projectCode, part, itemCode, ...rest] = raw.split('.');
      const seq = rest.join('.');
      if (!projectCodes.has(projectCode!) || !WORK_PART.test(part ?? '') || !ITEM_CODE.test(itemCode ?? '') || !PACKAGE_SEQ.test(seq)) {
        skipped.push(`Gói thầu ${raw} «${name}»: mã không đúng dạng DA.CT.HM.STT`);
        continue;
      }
      const twin = packages.find((p) => p.code === raw);
      if (twin) { skipped.push(`Gói thầu ${raw} «${name}»: trùng mã với «${twin.name}»`); continue; }
      const workCode = `${projectCode}.${part}`;
      if (!works.has(workCode)) {
        const kind = WORK_KINDS[part!] ? part! : null;
        const workName = kind && !/^\d/.test(part!) ? WORK_KINDS[kind]! : `Công trình ${workCode}`;
        works.set(workCode, { code: workCode, projectCode: projectCode!, name: workName, kind, startsOn: null, endsOn: null, search: searchText(workCode, workName) });
        invented.push(`Công trình ${workCode} «${workName}»: gói thầu có dùng nhưng danh mục công trình không có`);
      }
      if (!items.has(itemCode!)) {
        items.set(itemCode!, { code: itemCode!, name: bareName(name), search: searchText(itemCode, bareName(name)) });
        invented.push(`Hạng mục ${itemCode} «${bareName(name)}»: gói thầu ${raw} có dùng nhưng thư viện không có`);
      }
      const total = Number(r['Tổng tiền']);
      // The old system marks every package «Mở»; it means work is under way, not a plan.
      packages.push({ code: raw, workCode, itemCode: itemCode!, name, budget: total > 0 ? total : null, status: old ? 'IN_PROGRESS' : 'PLANNED', search: searchText(raw, name) });
    }
  }

  const before = { works: await prisma.work.count(), items: await prisma.standardItem.count(), packages: await prisma.package.count() };
  await prisma.work.createMany({ data: [...works.values()], skipDuplicates: true });
  await prisma.standardItem.createMany({ data: [...items.values()], skipDuplicates: true });
  await prisma.package.createMany({ data: packages, skipDuplicates: true });

  return {
    counts: {
      projects: projectCodes.size - projectsBefore,
      works: (await prisma.work.count()) - before.works,
      items: (await prisma.standardItem.count()) - before.items,
      packages: (await prisma.package.count()) - before.packages,
    },
    invented,
    skipped,
  };
}

async function main(): Promise<void> {
  const dir = process.argv[2];
  if (!dir) throw new Error('usage: npm run import:qlda -- <folder with the QLDA Excel files>');
  const prisma = newPrisma();
  const report = await importQlda(prisma, dir);
  console.log('added', report.counts);
  console.log(`\nInvented (${report.invented.length}):\n${report.invented.join('\n')}`);
  console.log(`\nSkipped (${report.skipped.length}):\n${report.skipped.join('\n')}`);
  await prisma.$disconnect();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
