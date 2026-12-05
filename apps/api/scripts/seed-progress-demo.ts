import { pathToFileURL } from 'node:url';
import { PEOPLE, TRIAL_PASSWORD, trialAccounts, type Who } from './trial-accounts';
import type { AuthedRequest } from '../src/auth/auth.guard';
import { newPrisma } from '../src/db';
import { Prisma, type PrismaClient, type ScheduleTrack } from '../src/generated/prisma/client';
import { NotificationsService } from '../src/notifications/notifications.service';
import { vnDay } from '../src/positions/positions';
import type { PrismaService } from '../src/prisma.service';
import { addDays, weekOf } from '../src/schedule/plan';
import { ProgressController } from '../src/schedule/progress.controller';
import { MilestonesService } from '../src/milestones/milestones.service';
import { ProgressService } from '../src/schedule/progress.service';
import { WorkCalendar } from '../src/schedule/calendar';
import { dueOf } from '../src/schedule/legal.controller';
import { day, ScheduleService } from '../src/schedule/schedule.service';

/**
 * Demo data for the pilot projects 08 and 09, for a local or test database only: replaces their plan
 * with one that started months ago, then plays every week up to today through the same code the
 * screens call (weekly figures, report sent by the site engineer, approved by the PMO head), so the
 * figures, actual dates, S-curve and reports agree with each other.
 *
 *   npm run seed:demo
 */

interface Line {
  name: string;
  owner?: string;
  /** Working days; absent on a summary line. */
  days?: number;
  milestone?: boolean;
  /** «Bắt đầu không sớm hơn». */
  from?: string;
  /** Predecessors in MS Project notation: «1», «21.1SS+8». */
  after?: string[];
  work?: string;
  item?: string;
  weight?: number;
  /** Speed against plan: 1 on time, 0.8 takes a quarter longer. */
  pace?: number;
  /** What the engineer writes when the line runs slow. */
  note?: string;
  children?: Line[];
}
type Plan = [track: ScheduleTrack, lines: Line[]][];


const P09: Plan = [
  ['LEGAL', [
    { name: 'Chấp thuận chủ trương đầu tư', owner: 'HOME-PMO-02', days: 60, from: '2026-06-01' },
    { name: 'Quy hoạch chi tiết 1/500', owner: 'HOME-PMO-02', days: 65, after: ['1'] },
    { name: 'Bồi thường, giải phóng mặt bằng', owner: 'HOME-PMO-02', days: 120, from: '2026-06-01', pace: 0.85, note: 'Còn 3 hộ chưa nhận tiền bồi thường' },
    { name: 'Giao đất, cho thuê đất', owner: 'HOME-PMO-02', days: 45, after: ['2', '3'] },
    { name: 'Định giá đất, nộp tiền sử dụng đất', owner: 'HOME-PMO-02', days: 65, after: ['4'] },
    { name: 'Giấy phép xây dựng', owner: 'HOME-PMO-02', days: 45, after: ['4', '10'] },
    { name: 'Đủ điều kiện bán nhà ở hình thành trong tương lai', owner: 'HOME-PMO-02', milestone: true, after: ['5'] },
    { name: 'Cấp giấy chứng nhận (sổ đỏ) cho khách hàng', owner: 'HOME-PMO-02', days: 120, after: ['20'] },
  ]],
  ['DESIGN', [
    { name: 'Thiết kế cơ sở', owner: 'HOME-PMO-03', days: 45, after: ['2SS+20'], pace: 0.9, note: 'Đang giải trình ý kiến Sở Xây dựng' },
    { name: 'Thiết kế kỹ thuật', owner: 'HOME-PMO-03', days: 45, after: ['9'] },
    { name: 'Thiết kế bản vẽ thi công', owner: 'HOME-PMO-03', days: 45, after: ['10'] },
  ]],
  ['TENDER', [
    { name: 'Lựa chọn nhà thầu: Nhà ở xã hội 01', owner: 'HOME-PMO-04', days: 40, after: ['11'] },
    { name: 'Lựa chọn nhà thầu: Viện dưỡng lão', owner: 'HOME-PMO-04', days: 40, after: ['11'] },
    { name: 'Lựa chọn nhà thầu: Hạ tầng kỹ thuật ngoài nhà', owner: 'HOME-PMO-04', days: 40, after: ['11'] },
  ]],
  ['CONSTRUCTION', [
    { name: 'Khởi công', owner: 'HOME-PMO-01', milestone: true, after: ['6', '12'] },
    { name: 'Nhà NOXH01', owner: 'HOME-PMO-05', work: '09.01', days: 360, after: ['15'] },
    { name: 'Viện dưỡng lão', owner: 'HOME-PMO-06', work: '09.02', days: 300, after: ['15+15', '13'] },
    { name: 'Hạ tầng và phụ trợ ngoài nhà', owner: 'HOME-PMO-07', work: '09.05', days: 250, after: ['15', '14'] },
  ]],
  ['SALES', [
    { name: 'Mở bán, cho thuê nhà ở xã hội', owner: 'HOME-SAL-01', days: 90, after: ['7+20'] },
  ]],
  ['HANDOVER', [
    { name: 'Nghiệm thu, bàn giao đưa vào sử dụng', owner: 'HOME-PMO-01', days: 60, after: ['16+10'] },
  ]],
];

interface Report { issues: string; by: Who; decision?: string }
const REPORTS: Record<string, Record<string, Report>> = {
  '09': {
    '2026-10-26': { by: 'legal', issues: 'Quy hoạch 1/500 chờ Sở Xây dựng thẩm định. Còn 3 hộ chưa nhận tiền bồi thường.', decision: 'Tập trung vận động 3 hộ còn lại trong tháng 11.' },
    '2026-11-02': { by: 'legal', issues: 'Thiết kế cơ sở đang giải trình ý kiến Sở Xây dựng. Giải phóng mặt bằng còn 3 hộ.', decision: 'Phối hợp UBND xã tổ chức đối thoại với 3 hộ.' },
  },
};
/** Lines left for the user to enter this week, so «Chưa cập nhật» is not empty. */
const LEFT_THIS_WEEK: Record<string, string[]> = { '09': ['9'] };

const people = trialAccounts;

const LINK = /^(\d+(?:\.\d+)*)(FS|SS|FF|SF)?([+-]\d+)?$/;

/** Writes the plan; returns WBS → id and the speed of each line. */
async function lay(prisma: PrismaClient, project: string, plan: Plan) {
  const ids = new Map<string, string>();
  const lines = new Map<string, Line>();
  const pending: [id: string, after: string[]][] = [];
  let order = 0;
  let top = 0;
  const put = async (track: ScheduleTrack, l: Line, wbs: string, parent: { id: string; line: Line } | null) => {
    const t = await prisma.scheduleTask.create({
      data: {
        projectCode: project, track, name: l.name, parentId: parent?.id ?? null, sortOrder: order++,
        ownerPosition: l.owner ?? parent?.line.owner ?? null, workCode: l.work ?? parent?.line.work ?? null, itemCode: l.item ?? null,
        milestone: !!l.milestone, duration: l.children ? null : l.milestone ? 0 : l.days ?? null,
        constraintOn: l.from ? new Date(l.from) : null, weight: l.weight ?? null,
      },
    });
    ids.set(wbs, t.id);
    lines.set(wbs, l);
    if (l.after) pending.push([t.id, l.after]);
    for (const [i, c] of (l.children ?? []).entries()) await put(track, c, `${wbs}.${i + 1}`, { id: t.id, line: l });
  };
  for (const [track, list] of plan) for (const l of list) await put(track, l, String(++top), null);
  for (const [id, after] of pending) {
    const links = after.map((a) => {
      const m = LINK.exec(a);
      const to = m && ids.get(m[1]!);
      if (!to) throw new Error(`${project}: bad predecessor «${a}»`);
      return { id: to, type: m[2] ?? 'FS', lag: Number(m[3] ?? 0) };
    });
    await prisma.scheduleTask.update({ where: { id }, data: { links: links as unknown as Prisma.InputJsonValue } });
  }
  return { ids, lines };
}

const friday = (week: string, hour: number) => new Date(`${addDays(week, 4)}T${String(hour - 7).padStart(2, '0')}:30:00Z`);

async function play(prisma: PrismaClient, project: string, plan: Plan, who: Awaited<ReturnType<typeof people>>) {
  const plans = new ScheduleService(prisma as unknown as PrismaService);
  const db = prisma as unknown as PrismaService;
  const progress = new ProgressController(db, new NotificationsService(db), plans, new ProgressService(db, plans), new MilestonesService(db));
  const req = (w: Who) => ({ auth: { sub: who[w].id, name: who[w].name, positions: [who[w].seat] } }) as unknown as AuthedRequest;

  await prisma.notification.deleteMany({ where: { link: { startsWith: `/bao-cao-tuan/${project}/` } } });
  await prisma.weeklyReport.deleteMany({ where: { projectCode: project } });
  await prisma.planBaseline.deleteMany({ where: { projectCode: project } });
  await prisma.scheduleTask.deleteMany({ where: { projectCode: project } });
  await prisma.project.update({ where: { code: project }, data: { stage: 'IN_PROGRESS' } });
  const { ids, lines } = await lay(prisma, project, plan);
  const wbsOf = new Map([...ids].map(([w, id]) => [id, w]));
  await plans.recalc(project);

  const first = (await plans.compute(project)).tasks.map((t) => day(t.startsOn)).filter((d): d is string => !!d).sort()[0]!;
  {
    const { tasks, plans: dates } = await plans.compute(project);
    await prisma.planBaseline.create({
      data: {
        projectCode: project, version: 1, reason: 'Kế hoạch tổng thể được Giám đốc Khối phê duyệt', createdById: who.head.id, createdAt: new Date(`${first}T02:00:00Z`),
        tasks: tasks.map((t) => ({ ...dates.get(t.id)!, name: t.name, track: t.track })) as unknown as Prisma.InputJsonValue,
      },
    });
  }

  const today = vnDay(new Date());
  const now = weekOf(today);
  let count = 0;
  for (let week = weekOf(first); week <= now; week = addDays(week, 7)) {
    const end = addDays(week, 6) < today ? addDays(week, 6) : today;
    const { tasks, cal, plans: dates } = await plans.compute(project);
    const parents = new Set(tasks.map((t) => t.parentId).filter(Boolean));
    for (const t of tasks.sort((a, b) => a.sortOrder - b.sortOrder)) {
      const wbs = wbsOf.get(t.id)!;
      const line = lines.get(wbs)!;
      const planned = dates.get(t.id)!;
      if (parents.has(t.id) || t.progress === 100 || !planned.startsOn || planned.startsOn > end) continue;
      // The demo replays the site's figures; a milestone is reached by its record (C-07), which the demo has none of.
      if (t.milestone) continue;
      if (week === now && LEFT_THIS_WEEK[project]?.includes(wbs)) continue;
      const start = day(t.actualStart) ?? planned.startsOn;
      const need = (t.milestone ? 1 : t.duration!) / (line.pace ?? 1);
      const done = cal.diff(start, end) + (cal.isWork(start) ? 1 : 0);
      const percent = t.milestone ? 100 : Math.min(100, Math.max(5, Math.round((done / need) * 20) * 5));
      const finish = percent === 100 && !t.milestone ? cal.add(start, Math.ceil(need) - 1) : start;
      const slow = (line.pace ?? 1) < 1;
      const reading = {
        week, percent, actualStart: start, actualFinish: percent === 100 ? (finish > end ? end : finish) : undefined,
        remaining: percent < 100 && slow ? Math.max(1, Math.ceil(need - done)) : undefined, note: slow ? line.note : undefined,
      };
      const owner = (Object.keys(who) as Who[]).find((k) => who[k].seat === t.ownerPosition) ?? 'site1';
      try {
        await progress.record(t.id, reading, req(owner));
      } catch (e) {
        if (!/lý do/.test((e as Error).message)) throw new Error(`${project} ${wbs} ${week}: ${(e as Error).message}`);
        await progress.record(t.id, { ...reading, note: 'Nhà thầu tăng nhân lực bù tiến độ' }, req(owner));
      }
      count++;
    }
    const r = REPORTS[project]?.[week];
    if (!r) continue;
    await progress.saveIssues(project, week, { issues: r.issues });
    if (!r.decision) continue;
    await progress.submit(project, week, req(r.by));
    await progress.approve(project, week, { note: r.decision }, req('head'));
    await prisma.weeklyReport.update({ where: { projectCode_weekOf: { projectCode: project, weekOf: new Date(week) } }, data: { submittedAt: friday(week, 16), decidedAt: friday(week, 18) } });
  }
  console.log(`${project}: ${ids.size} lines, ${count} weekly figures from ${first}, ${await filings(prisma, project, who.legal.id)} legal filings`);
}

/** PM-02's filings for the legal lines, dated by what the weekly figures already say happened. */
async function filings(prisma: PrismaClient, project: string, by: string): Promise<number> {
  const library = await prisma.legalProcedure.findMany();
  const holidays = await prisma.holiday.findMany({ select: { day: true } });
  const offices = new WorkCalendar([1, 2, 3, 4, 5], new Set(holidays.map((h) => day(h.day)!)));
  const today = vnDay(new Date());
  const lines = await prisma.scheduleTask.findMany({ where: { projectCode: project, track: 'LEGAL', actualStart: { not: null } }, orderBy: { sortOrder: 'asc' } });
  let n = 0;
  for (const t of lines) {
    const p = library.find((x) => x.name === t.name) ?? null;
    const start = day(t.actualStart)!;
    const finish = day(t.actualFinish);
    const file = (round: number, filedOn: string, answer?: { on: string; status: 'RETURNED' | 'DONE'; text: string }) => {
      const due = dueOf(p, filedOn, offices);
      return prisma.legalFiling.create({ data: { taskId: t.id, round, filedOn: new Date(filedOn), receiptNo: `BN-${project}-${String(t.sortOrder + 1).padStart(2, '0')}${round}`, dueOn: due ? new Date(due) : null, status: answer?.status ?? 'WAITING', answeredOn: answer ? new Date(answer.on) : null, answer: answer?.text ?? null, createdById: by } });
    };
    await prisma.legalStep.create({ data: { taskId: t.id, procedureCode: p?.code ?? null, ready: p?.documents ?? [], checkedById: by, checkedAt: new Date(`${start}T03:00:00Z`) } });
    const filedOn = (from: string, back: number) => { const d = addDays(from, -back); return d < start ? start : d; };
    if (finish && p?.code === 'QH500' && project === '09') {
      const first = filedOn(finish, 50);
      await file(1, first, { on: addDays(first, 18), status: 'RETURNED', text: 'Bổ sung báo cáo tổng hợp ý kiến cộng đồng dân cư' });
      await file(2, addDays(first, 22), { on: finish, status: 'DONE', text: `Quyết định phê duyệt quy hoạch chi tiết 1/500, ${finish.split('-').reverse().join('/')}` });
      n += 2;
    } else if (finish) {
      await file(1, filedOn(finish, 30), { on: finish, status: 'DONE', text: `Văn bản kết quả ngày ${finish.split('-').reverse().join('/')}` });
      n++;
    } else {
      await file(1, filedOn(today, 35));
      n++;
    }
  }
  return n;
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') throw new Error('Demo data never goes into production.');
  const prisma = newPrisma();
  const who = await people(prisma);
  // 08 Đại Hưng Phát carries the customer's real plan now (npm run load:dhp); only 09 is replayed.
  await play(prisma, '09', P09, who);
  console.log(`Sign in as ${Object.values(PEOPLE).map((p) => p.username).join(', ')} with password ${TRIAL_PASSWORD}`);
  await prisma.$disconnect();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
