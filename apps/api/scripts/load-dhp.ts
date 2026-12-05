/**
 * Loads Đại Hưng Phát as the spec delivers it (section 4): T1, the nine lots G01–G09, milestones
 * M1–M17 and the 262 tasks of «Công việc theo gói». Lots and milestones come from dhp/plan.json,
 * transcribed from the spec; the tasks are read from the customer's workbook. The records of
 * sections 17–18 (consultancy contracts, legal papers, investment split, site clearance) come with them.
 *
 *   npm run load:dhp -- <03_Danh-muc-cong-viec-Phong-QLDA.xlsx> [--replace]
 *   npm run load:dhp -- --records-only
 *
 * --replace drops the project's current plan, figures, baselines and weekly reports first.
 * --records-only adds the records to a project whose plan is already in use.
 */
import ExcelJS from 'exceljs';
import { DHP_SOURCES, seedSources } from '../src/catalog/sources.controller';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { newPrisma } from '../src/db';
import { searchText } from '@home/server-kit';
import type { ContractStatus, PrismaClient, RiskLevel, ScheduleTrack } from '../src/generated/prisma/client';
import type { PrismaService } from '../src/prisma.service';
import { monthEnd, monthStart } from '../src/schedule/plan';
import { staffLabel } from '../src/digital-staff/state';
import { trackOf } from '../src/schedule/plan-io';
import { ScheduleService } from '../src/schedule/schedule.service';

interface Plan {
  project: { code: string; t1On: string; months: number; totalInvestment: string };
  lots: { code: string; name: string; scope: string; startMonth: number; endMonth: number; dependency?: string; marks: { month: number; label: string }[] }[];
  /** `after`: the lot tasks whose finish brings the milestone, so its forecast slips with them. */
  milestones: { code: string; month: number; at: 'start' | 'end'; lot: string | null; name: string; condition: string; after?: string[] }[];
  /** Spec 13.4, MD-19. */
  landUse: { name: string; symbol: string; landArea: string; floorArea: string | null; floorNote: string; lotCode: string | null; designCheck: string }[];
  contracts?: { number: string | null; group: string; name: string; contractor: string; value: string; settledValue: string | null; paid: string; status: ContractStatus; signedOn: string | null; sourceRow: string }[];
  legal?: { issuedOn: string | null; dateText: string; number: string; title: string; status: string }[];
  costBreakdown?: { item: string; before: string | null; after: string | null }[];
  clearance?: { item: string; amount: string; source: string; part: boolean }[];
  /** The plan's «Rủi ro tiến độ» table, the first rows of the register (DH-04). */
  /** Phương án 3 Phần 5: who files which part of the records by when. */
  dossierAssignments?: { scope: string; codes: string[]; names: string[]; assignee: string; helpers: string; dueOn: string }[];
  risks?: { title: string; impact: string; level: RiskLevel; owner: string; measure: string; signal: string }[];
}

/**
 * Adds what is not there yet, so it runs again safely. Contracts go in as the customer's book has them,
 * slips included: the book flags them (section 17.2) instead of the loader refusing the row.
 */
export async function loadRecords(prisma: PrismaClient, plan: Plan) {
  const code = plan.project.code;
  await prisma.project.update({ where: { code }, data: { ...(plan.costBreakdown && { costBreakdown: plan.costBreakdown }), ...(plan.clearance && { clearance: plan.clearance }) } });
  let contracts = 0, legal = 0;
  for (const c of plan.contracts ?? []) {
    const has = await prisma.contract.findFirst({ where: { projectCode: code, ...(c.number ? { number: c.number } : { number: null, name: c.name }) } });
    if (has) continue;
    await prisma.contract.create({
      data: {
        projectCode: code, number: c.number, name: c.name, kind: 'CONSULTING', contractor: c.contractor, value: c.value, settledValue: c.settledValue, paid: c.paid,
        status: c.status, signedOn: c.signedOn ? new Date(c.signedOn) : null, note: `${c.group}. Dòng ${c.sourceRow} bảng theo dõi hợp đồng tư vấn (12/11/2026).`,
        search: searchText(c.number ?? '', c.name, c.contractor),
      },
    });
    contracts++;
  }
  for (const [i, d] of (plan.legal ?? []).entries()) {
    if (await prisma.legalDocument.findFirst({ where: { projectCode: code, number: d.number, title: d.title } })) continue;
    await prisma.legalDocument.create({ data: { projectCode: code, issuedOn: d.issuedOn ? new Date(d.issuedOn) : null, dateText: d.dateText, number: d.number, title: d.title, status: d.status, sortOrder: i } });
    legal++;
  }
  let risks = 0;
  for (const [i, r] of (plan.risks ?? []).entries()) {
    if (await prisma.risk.findFirst({ where: { projectCode: code, title: r.title } })) continue;
    await prisma.risk.create({ data: { projectCode: code, title: r.title, impact: r.impact, level: r.level, ownerPosition: r.owner, measure: r.measure, signal: r.signal, sortOrder: i + 1 } });
    risks++;
  }
  let assignments = 0;
  for (const [i, a] of (plan.dossierAssignments ?? []).entries()) {
    if (await prisma.dossierAssignment.findFirst({ where: { projectCode: code, scope: a.scope } })) continue;
    await prisma.dossierAssignment.create({ data: { ...a, projectCode: code, dueOn: new Date(a.dueOn), sortOrder: i + 1 } });
    assignments++;
  }
  return { contracts, legal, risks, assignments };
}

/** Upserts by symbol, so it can run again on a project already in use without touching what QLDA corrected. */
export async function loadLandUse(prisma: PrismaClient, project: string, rows: Plan['landUse']) {
  for (const [i, r] of rows.entries()) {
    await prisma.landUse.upsert({ where: { projectCode_symbol: { projectCode: project, symbol: r.symbol } }, create: { ...r, projectCode: project, sortOrder: i }, update: {} });
  }
}

export interface TaskRow { code: string; lot: string | null; name: string; doer: string; owner: string; aiStaff: string | null; startMonth: number; endMonth: number; early: boolean }

/** Rows of the «Công việc theo gói» sheet; a lot cell reads «G01 – Nhà ở xã hội …» or «Toàn dự án». */
export async function readTasks(file: string): Promise<TaskRow[]> {
  const book = new ExcelJS.Workbook();
  await book.xlsx.readFile(file);
  const sheet = book.getWorksheet('Công việc theo gói');
  if (!sheet) throw new Error('Không thấy trang «Công việc theo gói».');
  const rows: TaskRow[] = [];
  sheet.eachRow((row, n) => {
    const c = (i: number) => { const v = row.getCell(i).value; return v === null || v === undefined ? '' : String(v).trim(); };
    if (n === 1 || !c(1)) return;
    const lot = /^G\d{2}/.exec(c(2))?.[0] ?? null;
    const start = Number(c(7)), end = Number(c(8));
    if (!c(3) || !Number.isInteger(start) || !Number.isInteger(end) || end < start) throw new Error(`Dòng ${n} (${c(1)}): thiếu tên hoặc tháng sai.`);
    rows.push({ code: c(1), lot, name: c(3), doer: c(4), owner: c(5), aiStaff: staffLabel(c(6)), startMonth: start, endMonth: end, early: c(9) === 'Có' });
  });
  return rows;
}

export async function loadDhp(prisma: PrismaClient, plan: Plan, tasks: TaskRow[], replace: boolean): Promise<{ lots: number; milestones: number; tasks: number }> {
  const { code, t1On, months } = plan.project;
  const has = await prisma.scheduleTask.count({ where: { projectCode: code } });
  if (has && !replace) throw new Error(`Dự án ${code} đã có ${has} dòng kế hoạch; chạy lại với --replace để thay.`);
  const seats = new Set((await prisma.position.findMany({ select: { code: true } })).map((p) => p.code));
  const unknown = [...new Set(tasks.map((t) => t.owner))].filter((s) => !seats.has(s));
  if (unknown.length) throw new Error(`Vị trí không có trong hệ thống: ${unknown.join(', ')}`);

  const plans = new ScheduleService(prisma as unknown as PrismaService);
  await prisma.$transaction(async (tx) => {
    if (replace) {
      await tx.weeklyReport.deleteMany({ where: { projectCode: code } });
      await tx.planBaseline.deleteMany({ where: { projectCode: code } });
      await tx.progressUpdate.deleteMany({ where: { task: { projectCode: code } } });
      await tx.scheduleTask.deleteMany({ where: { projectCode: code } });
      await tx.lot.deleteMany({ where: { projectCode: code } });
    }
    await tx.project.update({ where: { code }, data: { t1On: new Date(t1On), months, totalInvestment: plan.project.totalInvestment } });
    await tx.lot.createMany({ data: plan.lots.map((l, i) => ({ projectCode: code, ...l, sortOrder: i })) });
  });
  const cal = await plans.calendar(code);
  let order = 0;
  const line = (data: { name: string; track: ScheduleTrack; parentId?: string; code?: string; lotCode?: string | null; ownerPosition?: string; milestone?: boolean; duration?: number; constraintOn?: string; aiStaff?: string | null; doer?: string; early?: boolean; condition?: string }) =>
    prisma.scheduleTask.create({ data: { projectCode: code, sortOrder: order++, ...data, constraintOn: data.constraintOn ? new Date(data.constraintOn) : undefined }, select: { id: true } });

  const marks = await line({ name: 'Mốc dự án M1–M17', track: 'MANAGEMENT', ownerPosition: 'HOME-PMO-01' });
  for (const m of plan.milestones) {
    const on = m.at === 'start' ? monthStart(t1On, m.month) : monthEnd(t1On, m.month);
    await line({ name: m.name, code: m.code, track: 'MANAGEMENT', parentId: marks.id, lotCode: m.lot, ownerPosition: 'HOME-PMO-01', milestone: true, duration: 0, constraintOn: on, condition: m.condition });
  }
  const parents = new Map<string | null, string>();
  parents.set(null, (await line({ name: 'Toàn dự án', track: 'MANAGEMENT', ownerPosition: 'HOME-PMO-01' })).id);
  // A lot with no task yet gets no summary row: an empty summary would read as a line of work.
  for (const l of plan.lots.filter((x) => tasks.some((t) => t.lot === x.code))) parents.set(l.code, (await line({ name: `${l.code} · ${l.name}`, code: l.code, lotCode: l.code, track: 'CONSTRUCTION', ownerPosition: 'HOME-PMO-01' })).id);
  for (const t of tasks) {
    if (!parents.has(t.lot)) throw new Error(`${t.code}: gói ${t.lot} không có trong plan.json.`);
    const start = monthStart(t1On, t.startMonth);
    const end = monthEnd(t1On, t.endMonth);
    await line({
      name: t.name, code: t.code, lotCode: t.lot, parentId: parents.get(t.lot)!, track: trackOf([t.name], t.lot ? 'CONSTRUCTION' : 'MANAGEMENT'),
      ownerPosition: t.owner, aiStaff: t.aiStaff, doer: t.doer, early: t.early,
      constraintOn: start, duration: Math.max(1, cal.diff(cal.next(start), cal.prev(end)) + 1),
    });
  }
  const byCode = new Map((await prisma.scheduleTask.findMany({ where: { projectCode: code, code: { not: null } }, select: { id: true, code: true } })).map((t) => [t.code, t.id]));
  for (const m of plan.milestones.filter((x) => x.after?.length)) {
    // Only the tasks loaded this time; main() has already checked the full list names every one.
    const links = m.after!.filter((c) => byCode.has(c)).map((c) => ({ id: byCode.get(c)!, type: 'FS', lag: 0 }));
    if (links.length) await prisma.scheduleTask.update({ where: { id: byCode.get(m.code)! }, data: { links } });
  }
  await plans.recalc(code);
  if (plan.landUse) await loadLandUse(prisma, code, plan.landUse);
  return { lots: plan.lots.length, milestones: plan.milestones.length, tasks: tasks.length, ...(await loadRecords(prisma, plan)) };
}

async function main(): Promise<void> {
  const plan = JSON.parse(readFileSync(new URL('./dhp/plan.json', import.meta.url), 'utf8')) as Plan;
  if (process.argv.includes('--records-only')) {
    const prisma = newPrisma();
    try { console.log(await loadRecords(prisma, plan)); await loadLandUse(prisma, plan.project.code, plan.landUse); await seedSources(prisma, plan.project.code, DHP_SOURCES); } finally { await prisma.$disconnect(); }
    return;
  }
  const file = process.argv.slice(2).find((a) => !a.startsWith('--'));
  if (!file) throw new Error('Cách dùng: npm run load:dhp -- <tệp Danh mục công việc.xlsx> [--replace] | --records-only');
  const tasks = await readTasks(file);
  const missing = plan.milestones.flatMap((m) => (m.after ?? []).filter((c) => !tasks.some((t) => t.code === c)).map((c) => `${m.code} → ${c}`));
  if (missing.length) throw new Error(`Mốc trỏ tới việc không có trong tệp: ${missing.join(', ')}`);
  const prisma = newPrisma();
  try {
    console.log(await loadDhp(prisma, plan, tasks, process.argv.includes('--replace')));
    await seedSources(prisma, plan.project.code, DHP_SOURCES);
  } finally {
    await prisma.$disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
