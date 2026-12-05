/**
 * «Dự án mẫu» (code 99): the Đại Hưng Phát plan with T1 in June 2023, so today is around T42: G09 has run its whole
 * course to the final account (scripts/sample-flow.mjs files its papers), G03, G05 and G07 are still being built, and
 * every project screen has something to show while the real projects have not broken ground. Clearly named as sample data and kept
 * apart from the real projects; run again with the same tasks file to rebuild it from scratch.
 *
 *   npm run load:sample -- <03_Danh-muc-cong-viec-Phong-QLDA.xlsx>
 *
 * Drawings, acceptance and payment claims need signed papers, so they are added over HTTP afterwards
 * through the same screens' API (scripts/sample-site.mjs).
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { searchText } from '@home/server-kit';
import { trialAccounts, type Who } from './trial-accounts';
import { loadDhp, readTasks } from './load-dhp';
import type { AuthedRequest } from '../src/auth/auth.guard';
import { newPrisma } from '../src/db';
import type { Prisma, PrismaClient, ScheduleTask } from '../src/generated/prisma/client';
import { NotificationsService } from '../src/notifications/notifications.service';
import { vnDay } from '../src/positions/positions';
import type { PrismaService } from '../src/prisma.service';
import { addDays, dated, daysBetween, monthStart, type PlanTask, plannedPercent, weekOf, weightOf } from '../src/schedule/plan';
import { ProgressController } from '../src/schedule/progress.controller';
import { MilestonesService } from '../src/milestones/milestones.service';
import { paperOf } from '../src/schedule/papers';
import { PapersService } from '../src/schedule/papers.service';
import { ProgressService } from '../src/schedule/progress.service';
import { day, ScheduleService } from '../src/schedule/schedule.service';

export const SAMPLE = '99';
const T1 = '2023-06-05';
/** Lines behind plan, and what the engineer says about them. */
const SLOW: Record<string, string> = { G03: 'Nhà thầu thiếu nhân lực phần thân, đã yêu cầu bổ sung 2 tổ đội', G05: 'Chờ phê duyệt thay đổi thiết kế mặt dựng' };
/** Its papers, contract included, come in through the inbox (scripts/sample-flow.mjs). */
const FLOW_LOT = 'G09';

const CONTRACTS: Record<string, { number: string; contractor: string; value: string; items: [code: string, name: string, unit: string, quantity: string, price: string][] }> = {
  G03: { number: '05/2024/HĐTC-G03', contractor: 'Công ty CP Xây dựng Hòa Bình Minh', value: '168000000000', items: [
    ['BT-01', 'Bê tông móng cọc khoan nhồi', 'm3', '4200', '2850000'], ['CT-01', 'Cốt thép móng, dầm, sàn', 'tấn', '1850', '24500000'],
    ['BT-02', 'Bê tông cột, dầm, sàn tầng 1–12', 'm3', '9600', '2650000'], ['XT-01', 'Xây tường gạch không nung', 'm3', '5200', '1450000'], ['TR-01', 'Trát tường trong, ngoài', 'm2', '68000', '125000'],
  ] },
  G07: { number: '02/2023/HĐTC-G07', contractor: 'Công ty TNHH Hạ tầng Đông Đô', value: '186000000000', items: [
    ['DN-01', 'Đào nền đường', 'm3', '38000', '95000'], ['DD-01', 'Đắp nền đường K95', 'm3', '42000', '135000'], ['CP-01', 'Cấp phối đá dăm móng đường', 'm3', '12500', '480000'],
    ['TN-01', 'Cống thoát nước D800', 'm', '3200', '2150000'], ['VH-01', 'Bê tông nhựa mặt đường', 'm2', '56000', '320000'],
  ] },
  G05: { number: '07/2025/HĐTC-G05', contractor: 'Công ty CP Đầu tư Xây dựng Thăng Long Việt', value: '96000000000', items: [
    ['MO-01', 'Móng bè trung tâm thương mại', 'm3', '3800', '2750000'], ['KT-01', 'Kết cấu thân 5 tầng', 'm3', '7200', '2950000'], ['HT-01', 'Hoàn thiện mặt dựng kính', 'm2', '9800', '1850000'],
  ] },
};
/** Lots without a contract of their own above get a plain one, so every lot under way has a value to accept against. */
const BUILDERS = ['Công ty CP Xây lắp Minh Phát', 'Công ty TNHH Xây dựng Trường An', 'Công ty CP Cơ điện Đông Á', 'Công ty CP Xây dựng Nam Việt'];
function plainContract(l: { code: string; budget: Prisma.Decimal | null }, n: number): (typeof CONTRACTS)[string] {
  const value = Number(l.budget ?? 120_000_000_000);
  const part = (share: number, price: number) => ((value * share) / price).toFixed(3);
  return {
    number: `${String(n + 10).padStart(2, '0')}/2024/HĐTC-${l.code}`, contractor: BUILDERS[n % BUILDERS.length]!, value: String(value), items: [
      ['PN-01', 'Phần ngầm: móng, tầng hầm, tuyến ngầm', 'm3', part(0.35, 2_600_000), '2600000'],
      ['PT-01', 'Phần thân, lắp đặt chính', 'm3', part(0.45, 2_800_000), '2800000'],
      ['HT-01', 'Hoàn thiện, cơ điện, chạy thử', 'm2', part(0.2, 1_200_000), '1200000'],
    ],
  };
}

const CONTACTS: [grp: string, org: string, name: string, title: string, phone: string, topic: string, blocks: string[]][] = [
  ['Cơ quan cấp tỉnh', 'Sở Xây dựng', 'Phòng Quản lý hoạt động xây dựng', 'Chuyên viên thụ lý', '0243 000 1111', 'Thẩm định thiết kế cơ sở, giấy phép xây dựng', ['A08', 'A11']],
  ['Cơ quan cấp tỉnh', 'Sở Tài nguyên và Môi trường', 'Phòng Quản lý đất đai', 'Phó trưởng phòng', '0243 000 2222', 'Giao đất, định giá đất', ['A05', 'A06']],
  ['Địa phương', 'UBND xã Tam Đa', 'Chủ tịch UBND xã', 'Chủ tịch', '0222 000 3333', 'Bồi thường, giải phóng mặt bằng', ['A04']],
  ['Tư vấn', 'Công ty TNHH Tư vấn giám sát Sông Hồng', 'Trưởng đoàn tư vấn giám sát', 'Kỹ sư trưởng', '0912 000 444', 'Giám sát thi công G03, G05, G07, G09', []],
  ['Tư vấn', 'Công ty CP Tư vấn thiết kế Kiến Việt', 'Chủ nhiệm thiết kế', 'Kiến trúc sư', '0903 000 555', 'Thiết kế bản vẽ thi công', ['A09']],
  ['Nhân sự dự án', 'Điện lực khu vực', 'Phòng Kỹ thuật', 'Trưởng phòng', '0243 000 6666', 'Thỏa thuận đấu nối G08', []],
];
const WEATHER = ['Nắng', 'Nắng nhẹ', 'Nhiều mây', 'Mưa nhỏ buổi chiều', 'Nắng'];

async function plan(prisma: PrismaClient, file: string) {
  const dhp = JSON.parse(readFileSync(new URL('./dhp/plan.json', import.meta.url), 'utf8'));
  const tasks = await readTasks(file);
  const base = await prisma.project.findUnique({ where: { code: '08' } });
  await prisma.project.upsert({
    where: { code: SAMPLE },
    create: { code: SAMPLE, name: 'Dự án mẫu (dữ liệu minh hoạ)', shortName: 'Dự án mẫu', investorCode: base?.investorCode ?? null, location: base?.location ?? null, stage: 'IN_PROGRESS', search: searchText(SAMPLE, 'Du an mau du lieu minh hoa') },
    update: { stage: 'IN_PROGRESS' },
  });
  // Rebuilt from scratch: what the site screens added last time goes with it.
  await prisma.inspection.deleteMany({ where: { projectCode: SAMPLE } });
  await prisma.siteLog.deleteMany({ where: { projectCode: SAMPLE } });
  await prisma.drawing.deleteMany({ where: { projectCode: SAMPLE } });
  await prisma.contract.deleteMany({ where: { projectCode: SAMPLE } });
  await prisma.intakeItem.deleteMany({ where: { projectCode: SAMPLE } });
  await prisma.lotStep.deleteMany({ where: { projectCode: SAMPLE } });
  await prisma.salePrice.deleteMany({ where: { projectCode: SAMPLE } });
  const folders = (await prisma.dossierFolder.findMany({ where: { projectCode: SAMPLE }, select: { id: true } })).map((f) => f.id);
  await prisma.storedFile.updateMany({ where: { ownerType: 'dossier', ownerId: { in: folders }, deletedAt: null }, data: { deletedAt: new Date() } });
  await prisma.risk.deleteMany({ where: { projectCode: SAMPLE } });
  await prisma.dossierAssignment.deleteMany({ where: { projectCode: SAMPLE } });
  await prisma.legalDocument.deleteMany({ where: { projectCode: SAMPLE } });
  await prisma.contact.deleteMany({ where: { projectCode: SAMPLE } });
  for (const [grp, organization, name, title, phone, topic, blocks] of CONTACTS) {
    await prisma.contact.create({ data: { projectCode: SAMPLE, grp, organization, name, title, phone, topic, blocks, search: searchText(organization, name, topic) } });
  }
  await prisma.notification.deleteMany({ where: { link: { contains: `project=${SAMPLE}` } } });
  return loadDhp(prisma, { ...dhp, project: { ...dhp.project, code: SAMPLE, t1On: T1 } }, tasks, true);
}

/** Lots under way get their site handed over and their start order; each gets a works contract with its bill. */
async function site(prisma: PrismaClient, who: Awaited<ReturnType<typeof trialAccounts>>) {
  const today = vnDay(new Date());
  const lots = await prisma.lot.findMany({ where: { projectCode: SAMPLE } });
  let logs = 0;
  for (const l of lots) {
    const start = monthStart(T1, l.startMonth);
    // Every lot's tender plan is decided; only lots already under way have the site and the start order.
    // G09's decision is the first paper of its flow; the same number goes in here so its tender progress can be recorded.
    const decided = l.code === FLOW_LOT ? { planDecisionRef: '112/2023/QĐ-DAM', planDecidedOn: new Date('2023-07-10') } : { planDecisionRef: `QĐ-KHLCNT-${l.code}/2023`, planDecidedOn: new Date(addDays(T1, -30)) };
    await prisma.lot.update({ where: { projectCode_code: { projectCode: SAMPLE, code: l.code } }, data: decided });
    if (start > today) continue;
    await prisma.lot.update({
      where: { projectCode_code: { projectCode: SAMPLE, code: l.code } },
      data: { siteHandedOn: new Date(addDays(start, -10)), siteHandoverRef: `BB-BGMB-${l.code}`, supervisor: 'Công ty TNHH Tư vấn giám sát Sông Hồng', supervisorCert: 'HN-00123', startOrderedOn: new Date(start), startOrderRef: `LKC-${l.code}`, startOrderedById: who.head.id },
    });
    const c = CONTRACTS[l.code] ?? (l.code === FLOW_LOT ? null : plainContract(l, lots.indexOf(l)));
    if (!c) continue;
    const contract = await prisma.contract.create({
      data: {
        projectCode: SAMPLE, lotCode: l.code, number: c.number, name: `Thi công ${l.name}`, kind: 'CONSTRUCTION', contractor: c.contractor, value: c.value, priceType: 'FIXED_UNIT',
        advanceRate: '10', recoveryRate: '20', retentionRate: '5', maxPayRate: '95', paymentTerms: 'Thanh toán theo khối lượng nghiệm thu hằng tháng', status: 'ACTIVE',
        signedOn: new Date(addDays(start, -20)), startsOn: new Date(start), endsOn: new Date(monthStart(T1, l.endMonth)), search: searchText(c.number, c.contractor), createdById: who.qs.id,
      },
    });
    const items = [];
    for (const [i, [code, name, unit, quantity, unitPrice]] of c.items.entries()) items.push(await prisma.contractItem.create({ data: { contractId: contract.id, code, name, unit, quantity, unitPrice, sortOrder: i } }));
    // Two weeks of site diary on the lots still being built, the last two days waiting for the supervisor.
    if (monthStart(T1, l.endMonth + 1) <= today) continue;
    const reporter = l.code === 'G07' ? who.mep : l.code === 'G05' ? who.site2 : who.site1;
    for (let d = 14; d >= 0; d--) {
      const on = addDays(today, -d);
      if (new Date(on).getUTCDay() === 0) continue;
      const item = items[(14 - d) % items.length]!;
      const qty = (Number(item.quantity) / 120).toFixed(1);
      const confirmed = d >= 2;
      await prisma.siteLog.create({
        data: {
          projectCode: SAMPLE, lotCode: l.code, on: new Date(on), weather: WEATHER[d % WEATHER.length]!, itemId: item.id, activity: item.name, quantity: qty, unit: item.unit, labour: 20 + (d % 7) * 3,
          machines: l.code === 'G07' ? 'Máy đào 2, lu rung 1, ô tô 6' : 'Cần trục tháp 1, máy bơm bê tông 1', reportedById: reporter.id,
          ...(confirmed && { status: 'CONFIRMED', confirmedQuantity: qty, confirmedById: (reporter.id === who.site1.id ? who.site2 : who.site1).id, confirmedAt: new Date(`${on}T11:00:00Z`) }),
          createdAt: new Date(`${on}T10:00:00Z`),
        },
      });
      logs++;
    }
  }
  return logs;
}

/**
 * A reading every four weeks since each line started on the lines that have no paper to close them; written in one go
 * and the plan recalculated once (through the weekly screen's code it took 40 minutes). The last two reports sent and approved.
 */
async function progress(prisma: PrismaClient, who: Awaited<ReturnType<typeof trialAccounts>>) {
  const db = prisma as unknown as PrismaService;
  const plans = new ScheduleService(db);
  const ctl = new ProgressController(db, new NotificationsService(db), plans, new ProgressService(db, plans), new MilestonesService(db));
  const req = (w: Who) => ({ auth: { sub: who[w].id, name: who[w].name, positions: [who[w].seat] } }) as unknown as AuthedRequest;
  const owner = (seat: string | null): Who => (Object.keys(who) as Who[]).find((k) => who[k].seat === seat) ?? 'head';

  const { tasks, plans: dates } = await plans.compute(SAMPLE);
  await prisma.planBaseline.create({
    data: {
      projectCode: SAMPLE, version: 1, reason: 'Kế hoạch tổng thể được Giám đốc Khối phê duyệt', createdById: who.director.id, createdAt: new Date(`${addDays(T1, -14)}T02:00:00Z`),
      tasks: tasks.map((t) => ({ ...dates.get(t.id)!, name: t.name, track: t.track })) as unknown as Prisma.InputJsonValue,
    },
  });
  const today = vnDay(new Date());
  const now = weekOf(today);
  const parents = new Set(tasks.map((t) => t.parentId).filter(Boolean));
  const closesItself = (t: ScheduleTask) => { const p = paperOf(t); return !!(p.steps || p.docTypes || p.startOrder || p.acceptance); };
  const leaves = tasks.filter((t) => !parents.has(t.id) && !t.milestone && !closesItself(t) && dates.get(t.id)?.startsOn && dates.get(t.id)!.startsOn! <= today);
  const readings: Prisma.ProgressUpdateCreateManyInput[] = [];
  const last = new Map<string, { progress: number; actualStart: string; actualFinish: string | null; remaining: number | null; remainingFrom: string | null }>();
  for (let week = weekOf(dates.get(leaves[0]?.id ?? '')?.startsOn ?? today); week <= now; week = addDays(week, 28)) {
    for (const t of leaves) {
      const p = dates.get(t.id)!;
      if (p.startsOn! > addDays(week, 6)) continue;
      const span = Math.max(7, (new Date(p.endsOn!).getTime() - new Date(p.startsOn!).getTime()) / 864e5);
      const slow = !!SLOW[t.lotCode ?? ''];
      const elapsed = (new Date(addDays(week, 6) < today ? addDays(week, 6) : today).getTime() - new Date(p.startsOn!).getTime()) / 864e5;
      const percent = Math.min(100, Math.max(5, Math.round(((elapsed / span) * (slow ? 0.7 : 1) * 100) / 5) * 5));
      if (percent <= (last.get(t.id)?.progress ?? 0)) continue;
      const remaining = slow && percent < 100 ? 20 : null;
      readings.push({ taskId: t.id, weekOf: new Date(week), percent, remaining, note: slow ? SLOW[t.lotCode!] : null, updatedById: who[owner(t.ownerPosition)].id });
      last.set(t.id, { progress: percent, actualStart: p.startsOn!, actualFinish: percent === 100 ? (p.endsOn! < today ? p.endsOn! : today) : null, remaining, remainingFrom: remaining ? addDays(week, 7) : null });
    }
  }
  await prisma.progressUpdate.createMany({ data: readings });
  for (const [id, l] of last) {
    await prisma.scheduleTask.update({ where: { id }, data: { progress: l.progress, actualStart: new Date(l.actualStart), actualFinish: l.actualFinish ? new Date(l.actualFinish) : null, remaining: l.remaining, remainingFrom: l.remainingFrom ? new Date(l.remainingFrom) : null } });
  }
  await plans.recalc(SAMPLE);
  console.log('signed acceptances', await accept(prisma, who, tasks, dates));
  console.log('lot steps', await steps(prisma));
  // Milestones past their date were reached with their records, except those of the slow lots; start milestones follow the start order.
  const reached = tasks.filter((t) => t.milestone && !/^Khởi công/i.test(t.name) && (dates.get(t.id)?.endsOn ?? '9') <= today && !(t.name.match(/G\d{2}/g) ?? [t.lotCode]).some((l) => l && SLOW[l]));
  for (const t of reached) await prisma.scheduleTask.update({ where: { id: t.id }, data: { progress: 100, actualFinish: new Date(dates.get(t.id)!.endsOn!) } });
  console.log('milestones reached', reached.length);
  await new PapersService(db, plans).sync(SAMPLE, who.head.id);
  for (const [week, issues, decision] of [
    [addDays(now, -7), 'G03 chậm phần thân do thiếu nhân lực. G05 chờ phê duyệt thay đổi thiết kế mặt dựng.', 'Yêu cầu nhà thầu G03 bổ sung nhân lực trong tuần; Thiết kế trình thay đổi mặt dựng G05 trước 30/11.'],
    [now, 'G03 đã bổ sung 1 tổ đội, vẫn chậm 2 tuần. Còn 1 phiếu không phù hợp mở tại G07.', null],
  ] as const) {
    await ctl.saveIssues(SAMPLE, week, { issues });
    if (!decision) continue;
    await ctl.submit(SAMPLE, week, req('head'));
    await ctl.approve(SAMPLE, week, { note: decision }, req('director'));
  }
  return readings.length;
}

/**
 * Signed acceptance up to where the plan says each lot's site work should be today (the slow lots 30 % short), in a
 * few batches per building and item, so «Tiến độ gói thầu» reads it the way the site would have produced it.
 */
async function accept(prisma: PrismaClient, who: Awaited<ReturnType<typeof trialAccounts>>, tasks: ScheduleTask[], dates: Map<string, PlanTask>) {
  const today = vnDay(new Date());
  const contracts = await prisma.contract.findMany({ where: { projectCode: SAMPLE, kind: 'CONSTRUCTION', status: 'ACTIVE' }, include: { items: { orderBy: { sortOrder: 'asc' } } } });
  const lots = new Map((await prisma.lot.findMany({ where: { projectCode: SAMPLE } })).map((l) => [l.code, l]));
  let number = (await prisma.inspection.aggregate({ where: { projectCode: SAMPLE }, _max: { number: true } }))._max.number ?? 0;
  let n = 0;
  for (const c of contracts) {
    const site = tasks.filter((t) => t.lotCode === c.lotCode && !t.milestone && paperOf(t).acceptance).map((t) => dates.get(t.id)!).filter(dated);
    const total = site.reduce((s, p) => s + weightOf(p), 0);
    const planned = total ? site.reduce((s, p) => s + weightOf(p) * plannedPercent(p, today), 0) / total : 0;
    // Lots past their last month are fully accepted; the others stay a little short, the slow ones well short.
    const ended = monthStart(T1, (lots.get(c.lotCode!)?.endMonth ?? 0) + 1) <= today;
    const share = Math.min(1, (planned / 100) * (ended ? 1 : SLOW[c.lotCode!] ? 0.7 : 0.98));
    if (!share) continue;
    const places = (lots.get(c.lotCode!)?.scope.match(/[A-Z]{2,4}-\d{2}/g) ?? [c.lotCode!]).slice(0, 3);
    const start = day(c.startsOn) ?? today;
    for (const [i, item] of c.items.entries()) {
      const done = share;
      for (const [k, place] of places.entries()) {
        const quantity = ((Number(item.quantity) * done) / places.length).toFixed(3);
        if (Number(quantity) <= 0) continue;
        const on = addDays(start, Math.round((daysBetween(start, today) * (k + 1)) / (places.length + 1)));
        await prisma.inspection.create({
          data: {
            projectCode: SAMPLE, number: ++number, lotCode: c.lotCode!, location: `${place} · Đợt ${i + 1}`, activity: item.name, itemId: item.id, quantity, kind: 'HOLD', status: 'PASSED',
            requestedById: who.site1.id, result: 'Đạt', checkedById: who.site2.id, checkedAt: new Date(`${on}T03:00:00Z`), signedById: who.head.id, signedAt: new Date(`${on}T08:00:00Z`), createdAt: new Date(`${on}T02:00:00Z`),
          },
        });
        n++;
      }
    }
  }
  return n;
}

/**
 * The steps each lot under contract has been through by today, dated from its contract and its months; G09's come
 * with their papers through the inbox. Plan lines then close from these steps, as they would from the papers.
 */
async function steps(prisma: PrismaClient) {
  const today = vnDay(new Date());
  const contracts = await prisma.contract.findMany({ where: { projectCode: SAMPLE, kind: 'CONSTRUCTION' }, select: { lotCode: true, signedOn: true, startsOn: true } });
  const lots = new Map((await prisma.lot.findMany({ where: { projectCode: SAMPLE } })).map((l) => [l.code, l]));
  const accepted = new Set((await prisma.inspection.findMany({ where: { projectCode: SAMPLE, signedAt: { not: null } }, select: { lotCode: true } })).map((i) => i.lotCode));
  const rows: Prisma.LotStepCreateManyInput[] = [];
  for (const c of contracts) {
    const lot = lots.get(c.lotCode!);
    if (!lot || lot.code === FLOW_LOT || !c.signedOn) continue;
    const signed = day(c.signedOn)!;
    const end = monthStart(T1, lot.endMonth + 1);
    const at: [string, string][] = [
      ['1.1', day(lot.planDecidedOn) ?? addDays(signed, -120)], ['1.2', addDays(signed, -90)], ['1.3', addDays(signed, -50)], ['1.4', addDays(signed, -30)],
      ['2.1', signed], ['2.2', addDays(signed, 5)], ['3.1', addDays(signed, 10)], ['3.2', addDays(signed, 20)],
      ...(accepted.has(lot.code) ? [['4.1', addDays(signed, 60)], ['4.2', addDays(signed, 70)]] as [string, string][] : []),
      ['5.1', addDays(end, 60)], ['6.1', addDays(end, 75)],
    ];
    for (const [code, on] of at) if (on <= today) rows.push({ projectCode: SAMPLE, lotCode: lot.code, code, closedOn: new Date(on) });
  }
  await prisma.lotStep.createMany({ data: rows, skipDuplicates: true });
  return rows.length;
}

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error('Cách dùng: npm run load:sample -- <tệp Danh mục công việc.xlsx>');
  const prisma = newPrisma();
  try {
    const who = await trialAccounts(prisma);
    console.log('plan', await plan(prisma, file));
    console.log('site logs', await site(prisma, who));
    console.log('progress readings', await progress(prisma, who));
    console.log('baseline lines', (await prisma.scheduleTask.count({ where: { projectCode: SAMPLE } })), 'today', day(new Date()));
  } finally {
    await prisma.$disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
