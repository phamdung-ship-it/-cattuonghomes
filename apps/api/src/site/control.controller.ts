import { Controller, Get, Inject, Param, UseGuards } from '@nestjs/common';
import { AccessTokenGuard } from '../auth/auth.guard';
import { GATE_HORIZON_DAYS } from '../catalog/khoi.controller';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays, dated, LATE_POINTS, measured, plannedPercent, weightOf } from '../schedule/plan';
import { paperOf } from '../schedule/papers';
import { linksOf, ScheduleService } from '../schedule/schedule.service';
import { readiness } from '../schedule/start.controller';
import { lotAcceptance } from './acceptance';
import { acceptedOf } from './inspections.controller';
import { paymentBlockers } from './payments.controller';
import { ceilingState, milli } from './rules';

type GateState = 'blocking' | 'clear' | 'na';
interface Gate { code: string; action: string; condition: string; state: GateState; count: number; items: string[]; href: string | null; note?: string }

/** The project's control views: progress lot by lot (mock-up «Tiến độ gói thầu») and the ten gates of spec 8.2. */
@Controller('control')
@UseGuards(AccessTokenGuard)
export class ControlController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ScheduleService) private readonly plans: ScheduleService,
  ) {}

  /** BD-02: one block per area of the project, each with the figure that says whether it needs a look, linking to its screen. */
  @Get(':project/governance')
  async governance(@Param('project') project: string) {
    const today = new Date(vnDay(new Date()));
    const [contacts, legal, legalDone, people, milestones, reached, late, budget, contracts, weekly, stateReports, risks, ncr] = await Promise.all([
      this.prisma.contact.count({ where: { projectCode: project } }),
      this.prisma.scheduleTask.count({ where: { projectCode: project, track: 'LEGAL', children: { none: {} } } }),
      this.prisma.scheduleTask.count({ where: { projectCode: project, track: 'LEGAL', children: { none: {} }, actualFinish: { not: null } } }),
      this.prisma.positionHolder.count({ where: { projectCode: project, OR: [{ endsOn: null }, { endsOn: { gte: today } }] } }),
      this.prisma.scheduleTask.count({ where: { projectCode: project, milestone: true } }),
      this.prisma.scheduleTask.count({ where: { projectCode: project, milestone: true, actualFinish: { not: null } } }),
      this.prisma.scheduleTask.count({ where: { projectCode: project, children: { none: {} }, actualFinish: null, endsOn: { lt: today } } }),
      this.prisma.budgetLine.aggregate({ where: { scope: 'PROJECT', projectCode: project }, _sum: { amount: true } }),
      this.prisma.contract.findMany({ where: { projectCode: project, number: { not: null } }, select: { value: true, appendixValue: true, settledValue: true } }),
      this.prisma.weeklyReport.count({ where: { projectCode: project, status: 'SUBMITTED' } }),
      this.prisma.stateReport.count({ where: { projectCode: project, status: { not: 'SENT' } } }),
      this.prisma.risk.count({ where: { projectCode: project, status: 'OPEN', level: 'HIGH' } }),
      this.prisma.inspection.count({ where: { projectCode: project, ncrNumber: { not: null }, ncrClosedAt: null } }),
    ]);
    const committed = contracts.reduce((s, c) => s + Number(c.settledValue ?? Number(c.value) + Number(c.appendixValue ?? 0)), 0);
    const q = `?project=${project}`;
    return [
      { key: 'contacts', label: 'Liên lạc', value: `${contacts} đầu mối`, alert: false, href: `/danh-ba${q}` },
      { key: 'process', label: 'Quy trình pháp lý', value: `${legalDone}/${legal} bước xong`, alert: false, href: `/quy-trinh${q}` },
      { key: 'people', label: 'Nhân sự', value: `${people} người được phân công`, alert: people === 0, href: `/phan-cong${q}` },
      { key: 'schedule', label: 'Tiến độ', value: `${reached}/${milestones} mốc · ${late} việc quá hạn`, alert: late > 0, href: `/tien-do-goi${q}` },
      { key: 'cost', label: 'Chi phí', value: Number(budget._sum.amount ?? 0) ? `Đã cam kết ${Math.round((committed / Number(budget._sum.amount)) * 100)}% ngân sách` : 'Chưa có ngân sách', alert: committed > Number(budget._sum.amount ?? 0), href: `/ngan-sach${q}` },
      { key: 'contracts', label: 'Hợp đồng', value: `${contracts.length} hợp đồng đã ký`, alert: false, href: `/so-hop-dong${q}` },
      { key: 'quality', label: 'Chất lượng', value: `${ncr} phiếu không phù hợp mở`, alert: ncr > 0, href: `/nghiem-thu${q}` },
      { key: 'risks', label: 'Rủi ro', value: `${risks} rủi ro mức cao`, alert: risks > 0, href: `/rui-ro${q}` },
      { key: 'reports', label: 'Báo cáo', value: `${weekly} báo cáo tuần chờ duyệt · ${stateReports} báo cáo cơ quan chưa gửi`, alert: weekly + stateReports > 0, href: `/bao-cao-tuan${q}` },
    ];
  }

  /**
   * Like for like: planned % of the lot's site work from the newest baseline, actual from signed acceptance at
   * contract price (mock-up «Thực tế 🔒»). A lot without a contract has no actual yet.
   */
  @Get(':project/lots')
  async lots(@Param('project') project: string) {
    const today = vnDay(new Date());
    const [{ tasks, plans }, base, lots, accepted] = await Promise.all([
      this.plans.compute(project),
      this.plans.baseline(project),
      this.prisma.lot.findMany({ where: { projectCode: project }, orderBy: { sortOrder: 'asc' } }),
      lotAcceptance(this.prisma, project),
    ]);
    const parents = new Set(tasks.map((t) => t.parentId).filter(Boolean));
    const leaves = tasks.filter((t) => !parents.has(t.id) && !t.milestone);
    const lotOf = new Map(tasks.map((t) => [t.id, t.lotCode]));
    const byId = new Map(tasks.map((t) => [t.id, t]));
    return {
      today,
      lots: lots.map((l) => {
        const all = leaves.filter((t) => t.lotCode === l.code);
        const site = all.filter((t) => paperOf(t).acceptance).map((t) => measured(base, plans.get(t.id)!)).filter(dated);
        const total = site.reduce((s, p) => s + weightOf(p), 0);
        const planned = total ? site.reduce((s, p) => s + weightOf(p) * plannedPercent(p, today), 0) / total : 0;
        const a = accepted.get(l.code);
        const actual = a?.percent ?? 0;
        const before = new Map<string, string>();
        for (const t of all) for (const k of linksOf(t)) {
          const other = lotOf.get(k.id);
          if (other && other !== l.code && !before.has(other)) before.set(other, byId.get(k.id)!.name);
        }
        const state = !total ? 'undated' : actual >= 100 ? 'done' : planned - actual > LATE_POINTS ? 'late' : planned === 0 && actual === 0 ? 'notStarted' : 'onTrack';
        return {
          code: l.code, name: l.name, startMonth: l.startMonth, endMonth: l.endMonth, lines: all.length,
          planned: Math.round(planned * 10) / 10, actual, slip: Math.round((actual - planned) * 10) / 10, state,
          contracted: !!a,
          startOrdered: !!l.startOrderedOn,
          dependency: l.dependency,
          before: [...before].map(([lot, name]) => ({ lot, name })),
          places: a?.places ?? [],
        };
      }),
    };
  }

  /** Spec 8.2: what each gate holds back right now, and the exceptions granted to pass one. */
  @Get(':project/gates')
  async gates(@Param('project') project: string) {
    const today = vnDay(new Date());
    const horizon = addDays(today, GATE_HORIZON_DAYS);
    const [start, inspections, contracts, claims, drawings, milestones, lots] = await Promise.all([
      readiness(this.prisma, project),
      this.prisma.inspection.findMany({ where: { projectCode: project }, select: { number: true, lotCode: true, location: true, activity: true, status: true, signedAt: true, ncrNumber: true, ncrClosedAt: true, override: true, createdAt: true } }),
      this.prisma.contract.findMany({ where: { projectCode: project, status: { in: ['ACTIVE', 'SUSPENDED'] } }, include: { items: true } }),
      this.prisma.paymentClaim.findMany({ where: { contract: { projectCode: project }, status: 'CONFIRMED' }, include: { contract: { select: { number: true, name: true } } } }),
      this.prisma.drawing.findMany({ where: { projectCode: project, status: 'CHANGE' }, select: { code: true, revision: true } }),
      this.prisma.scheduleTask.findMany({ where: { projectCode: project, milestone: true, actualFinish: null, endsOn: { lt: new Date(today) } }, select: { code: true, name: true } }),
      this.prisma.lot.findMany({ where: { projectCode: project, startOverride: { not: null } }, select: { code: true, startOverride: true, startOrderedOn: true } }),
    ]);
    const settlements = await this.prisma.contractSettlement.findMany({ where: { contract: { projectCode: project } }, select: { status: true, contract: { select: { number: true, name: true } } } });
    const blockedLots = start.lots.filter((l) => !l.order && !l.ready && l.startOn && l.startOn <= horizon);
    const openNcr = inspections.filter((i) => i.ncrNumber && !i.ncrClosedAt);
    const unsigned = inspections.filter((i) => i.status === 'PASSED' && !i.signedAt);
    const items = contracts.flatMap((c) => c.items);
    const accepted = await acceptedOf(this.prisma, items.map((i) => i.id));
    const full = items.filter((i) => ceilingState(accepted.get(i.id) ?? 0n, milli(i.quantity), milli(i.extraQuantity)).state === 'full');
    const stuckClaims = (await Promise.all(claims.map(async (c) => ((await paymentBlockers(this.prisma, c)).length ? c : null)))).filter((c) => !!c);
    // One work item sits on several contracts and lots; listing it once with a count keeps the chips readable.
    const tally = (items: string[]) => [...items.reduce((m, i) => m.set(i, (m.get(i) ?? 0) + 1), new Map<string, number>())].map(([i, n]) => (n > 1 ? `${i} ×${n}` : i));
    const g = (code: string, action: string, condition: string, items: string[], href: string | null): Gate => { const shown = tally(items); return { code, action, condition, state: items.length ? 'blocking' : 'clear', count: shown.length, items: shown.slice(0, 6), href }; };
    const gates: Gate[] = [
      g('C-01', 'Phát lệnh khởi công', 'Pháp lý, mặt bằng, hợp đồng, bảo lãnh, bản vẽ, giám sát', blockedLots.map((l) => l.code), `/khoi-cong?project=${project}`),
      g('C-02', 'Gửi yêu cầu nghiệm thu', 'Công tác trước đã nghiệm thu, không còn phiếu không phù hợp mở tại vị trí', openNcr.map((i) => `${i.ncrNumber} · ${i.lotCode} ${i.location}`), `/nghiem-thu?project=${project}`),
      g('C-03', 'Tính khối lượng vào thanh toán', 'Biên bản nghiệm thu đủ chữ ký và có tệp', unsigned.map((i) => `Số ${i.number} · ${i.activity}`), `/nghiem-thu?project=${project}`),
      g('C-04', 'Nghiệm thu vượt trần khối lượng', 'Phụ lục phát sinh đã ký', full.map((i) => `${i.code} ${i.name}`), `/thanh-toan?project=${project}`),
      g('C-05', 'Duyệt hồ sơ thanh toán', 'Bảo lãnh còn hạn, không phiếu nặng quá hạn, lũy kế trong tỷ lệ tối đa', stuckClaims.map((c) => `Đợt ${c.number} · ${c.contract.number ?? c.contract.name}`), `/thanh-toan?project=${project}`),
      g('C-06', 'Thi công theo bản vẽ', 'Chỉ bản vẽ phát hành thi công', drawings.map((d) => `${d.code} bản ${d.revision} đang thay đổi`), `/ban-ve?project=${project}`),
      g('C-07', 'Xác nhận đạt mốc', 'Bản ghi điều kiện của mốc đã có và được duyệt', milestones.map((m) => `${m.code ?? ''} ${m.name}`.trim()), `/moc?project=${project}`),
      { code: 'C-08', action: 'Chuyển hồ sơ đủ điều kiện bán', condition: 'Đạt mốc móng, diện tích căn đạt đối chiếu', state: 'na', count: 0, items: [], href: null, note: 'Chờ danh mục căn bàn giao' },
      { code: 'C-09', action: 'Bàn giao công trình', condition: 'Phòng cháy, chấp thuận nghiệm thu, hoàn công', state: 'na', count: 0, items: [], href: null, note: 'Chưa đến giai đoạn bàn giao' },
      settlements.length
        ? g('C-10', 'Quyết toán hợp đồng', 'Hoàn công, phụ lục đã ký, phiếu đã đóng, không đợt thanh toán treo', settlements.filter((x) => x.status === 'DRAFT' || x.status === 'REJECTED').map((x) => x.contract.number ?? x.contract.name), `/quyet-toan?project=${project}`)
        : { code: 'C-10', action: 'Quyết toán hợp đồng', condition: 'Hoàn công, phụ lục đã ký, phiếu đã đóng, không đợt thanh toán treo', state: 'na', count: 0, items: [], href: null, note: 'Chưa có hợp đồng đến quyết toán' },
    ];
    const exceptions = [
      ...lots.map((l) => ({ gate: 'C-01', what: `Lệnh khởi công ${l.code}`, why: l.startOverride!, on: l.startOrderedOn?.toISOString().slice(0, 10) ?? null })),
      ...inspections.filter((i) => i.override).map((i) => ({ gate: 'C-02', what: `Yêu cầu nghiệm thu số ${i.number}`, why: i.override!, on: i.createdAt.toISOString().slice(0, 10) })),
    ];
    return { today, gates, exceptions };
  }
}
