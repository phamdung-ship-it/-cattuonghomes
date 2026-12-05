import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, Inject, NotFoundException, Param, Post, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsString, Length } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import type { Project, ScheduleTask } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { PHASE_A_CODE } from '../schedule/concept';
import { shiftDate } from '../schedule/plan';
import { ScheduleService, day } from '../schedule/schedule.service';

export type TableState = 'ok' | 'warn' | 'bad' | 'none';
export interface Table { code: string; name: string; owner: string; state: TableState; note: string; href: string | null }

class T1Dto {
  @IsDateString({ strict: true }) t1On!: string;
}
const T1_RULE = 'PLAN_T1';
const vnDate = (d: string) => d.split('-').reverse().join('/');

class T1Change extends T1Dto {
  @Transform(trim) @IsString() @Length(5, 500) reason!: string;
}

/** How complete each of the 19 tables is; the Khối overview counts the gaps of every project with it. */
export async function masterTables(prisma: PrismaService, p: Project, seeSeats: boolean): Promise<Table[]> {
  const code = p.code;
  const today = new Date(vnDay(new Date()));
  const [lots, contracts, works, milestones, holidays, seats, tasks, procedures, phaseA, contacts, review, land, partners] = await Promise.all([
    prisma.lot.findMany({ where: { projectCode: code }, select: { code: true, budget: true } }),
    prisma.contract.findMany({ where: { projectCode: code }, select: { kind: true, status: true, lotCode: true } }),
    prisma.work.count({ where: { projectCode: code } }),
    prisma.scheduleTask.count({ where: { projectCode: code, milestone: true } }),
    prisma.holiday.count(),
    prisma.position.findMany({ select: { code: true, holders: { where: { startsOn: { lte: today }, OR: [{ endsOn: null }, { endsOn: { gte: today } }] }, select: { userId: true } } } }),
    prisma.scheduleTask.count({ where: { projectCode: code, milestone: false, children: { none: {} }, track: { not: 'LEGAL' } } }),
    prisma.legalProcedure.count({ where: { active: true } }),
    prisma.scheduleTask.count({ where: { projectCode: code, track: 'LEGAL', children: { none: {} }, parent: { parent: { code: PHASE_A_CODE, parentId: null } } } }),
    prisma.contact.count({ where: { projectCode: code } }),
    prisma.scheduleTask.count({ where: { projectCode: code, review: true } }),
    prisma.landUse.findMany({ where: { projectCode: code }, select: { designCheck: true } }),
    prisma.partner.count(),
  ]);
  const signed = new Set(contracts.filter((c) => c.kind === 'CONSTRUCTION' && c.status === 'ACTIVE').map((c) => c.lotCode));
  const project = ([['investorCode', 'chủ đầu tư'], ['location', 'địa điểm'], ['totalInvestment', 'tổng mức đầu tư'], ['t1On', 'ngày T1'], ['months', 'tổng thời gian']] as const).filter(([k]) => p[k] === null || p[k] === undefined).map(([, l]) => l);
  const vacant = seats.filter((s) => !s.holders.length).length;
  const noContractor = lots.filter((l) => !signed.has(l.code)).length;
  const noBudget = lots.filter((l) => l.budget === null).length;
  const count = (n: number, unit: string, href: string | null, empty = 'Chưa nạp'): Pick<Table, 'state' | 'note' | 'href'> => ({ state: n ? 'ok' : 'bad', note: n ? `${n} ${unit}` : empty, href });
  // Tables whose screen is not in the app yet say so; their data cannot be entered anywhere else either.
  const none = { state: 'none' as const, note: 'Chưa có màn nhập', href: null };
  const tables: Table[] = [
    { code: 'MD-01', name: 'Dự án', owner: 'HOME-PMO-01', state: project.length ? 'warn' : 'ok', note: project.length ? `Thiếu ${project.join(', ')}` : 'Đủ', href: `/du-an?edit=${code}` },
    { code: 'MD-02', name: 'Gói thầu', owner: 'HOME-PMO-01', ...(lots.length ? { state: noContractor ? 'warn' : 'ok', note: noContractor ? `${noContractor}/${lots.length} gói chưa có nhà thầu` : `${lots.length} gói`, href: '/goi-thau' } : count(0, '', '/goi-thau')) },
    { code: 'MD-03', name: 'Cấu trúc công trình', owner: 'HOME-PMO-03', ...count(works, 'công trình', '/cong-trinh') },
    { code: 'MD-04', name: 'Lịch và mốc', owner: 'HOME-PMO-01', ...(milestones ? { state: 'ok', note: `${milestones} mốc · ${holidays} ngày nghỉ`, href: '/moc' } : count(0, '', '/moc')) },
    { code: 'MD-05', name: 'Vị trí và nhân lực', owner: 'HOME-PMO-01', state: vacant ? 'warn' : 'ok', note: vacant ? `${vacant}/${seats.length} vị trí chưa có người giữ` : `${seats.length} vị trí đủ người`, href: seeSeats ? '/vi-tri' : null },
    { code: 'MD-06', name: 'Đối tác', owner: 'HOME-PMO-04', ...count(partners, 'đối tác', '/nap-du-lieu') },
    { code: 'MD-07', name: 'Hợp đồng', owner: 'HOME-PMO-04', ...count(contracts.length, 'hợp đồng', '/so-hop-dong') },
    { code: 'MD-08', name: 'Khối lượng và đơn giá', owner: 'HOME-PMO-04', ...none },
    { code: 'MD-09', name: 'Ngân sách', owner: 'HOME-PMO-04', state: !lots.length || noBudget ? 'warn' : 'ok', note: lots.length && !noBudget ? 'Đã chia theo gói' : 'Chưa chia theo gói', href: '/goi-thau' },
    { code: 'MD-10', name: 'Bản vẽ và tài liệu thiết kế', owner: 'HOME-PMO-03', ...none },
    { code: 'MD-11', name: 'Thư viện công việc', owner: 'HOME-PMO-01', ...count(tasks, 'việc', '/ke-hoach') },
    { code: 'MD-12', name: 'Thư viện kiểm tra và nghiệm thu', owner: 'HOME-PMO-03', ...none },
    { code: 'MD-13', name: 'Thủ tục pháp lý', owner: 'HOME-PMO-02', state: !procedures || !phaseA ? 'warn' : review ? 'warn' : 'ok', note: [`${procedures} thủ tục`, phaseA ? `${phaseA} bước giai đoạn A` : 'chưa nạp giai đoạn A', ...(review ? [`${review} bước cần rà lại`] : [])].join(' · '), href: phaseA ? '/quy-trinh' : '/thu-tuc-phap-ly' },
    { code: 'MD-14', name: 'Mẫu biểu và văn bản', owner: 'HOME-PMO-01', ...none },
    { code: 'MD-15', name: 'Tham số và ngưỡng', owner: 'HOME-PMO-01', state: 'warn', note: 'Hạn mức duyệt ở ma trận phê duyệt', href: '/ma-tran-duyet' },
    { code: 'MD-16', name: 'Vật liệu và thiết bị được duyệt', owner: 'HOME-PMO-03', ...none },
    { code: 'MD-17', name: 'Sản phẩm bàn giao', owner: 'HOME-PMO-03', ...none },
    { code: 'MD-18', name: 'Danh bạ liên hệ', owner: 'HOME-PMO-02', ...count(contacts, 'đầu mối', '/danh-ba') },
    { code: 'MD-19', name: 'Cơ cấu sử dụng đất', owner: 'HOME-PMO-03', ...(land.length ? { state: land.some((l) => !l.designCheck) ? 'warn' : 'ok', note: `${land.length} lô${land.some((l) => !l.designCheck) ? ` · ${land.filter((l) => !l.designCheck).length} chờ đối chiếu thiết kế` : ''}`, href: '/su-dung-dat' } : count(0, '', '/su-dung-dat')) },
  ];
  return tables;
}

/** MD-A / MD-B / MD-C: the 19 master tables of a project with how complete each is, and the changes that moved the plan. */
@Controller('master-data/:project')
@UseGuards(AccessTokenGuard)
export class MasterDataController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ScheduleService) private readonly plans: ScheduleService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
  ) {
    approvals.onApproved(T1_RULE, async (r) => {
      const { t1On, reason } = r.payload as { t1On: string; reason: string };
      await this.applyT1(r.projectCode!, t1On, reason, r.createdById);
    });
  }

  @Get()
  async tables(@Param('project') code: string, @Req() req: AuthedRequest) {
    const p = await this.prisma.project.findUnique({ where: { code } });
    if (!p) throw new NotFoundException('Không tìm thấy dự án.');
    const tables = await masterTables(this.prisma, p, can(req.auth, 'system.positions', 'system.positions.view'));
    const [changes, pendingT1] = await Promise.all([
      this.prisma.masterChange.findMany({ where: { projectCode: code }, orderBy: { at: 'desc' }, take: 20 }),
      this.prisma.approvalRequest.findFirst({ where: { ruleCode: T1_RULE, projectCode: code, status: 'PENDING' }, select: { id: true, payload: true, createdAt: true } }),
    ]);
    const titles = new Map((await this.prisma.position.findMany({ where: { code: { in: [...new Set(tables.map((t) => t.owner))] } }, select: { code: true, title: true } })).map((s) => [s.code, s.title]));
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: changes.map((c) => c.byId) } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    return {
      project: { code: p.code, t1On: day(p.t1On), months: p.months },
      canChangeT1: can(req.auth, 'pm.t1'),
      pendingT1: pendingT1 && { id: pendingT1.id, t1On: (pendingT1.payload as { t1On: string }).t1On, at: pendingT1.createdAt },
      tables: tables.map((t) => ({ ...t, ownerTitle: titles.get(t.owner) ?? t.owner })),
      changes: changes.map((c) => ({ id: c.id, tableCode: c.tableCode, field: c.field, before: c.before, after: c.after, reason: c.reason, impact: c.impact, by: people.get(c.byId) ?? null, at: c.at })),
    };
  }

  /** Spec 3.2: what moving T1 would do, computed on the plan in memory; nothing is written. */
  @Post('t1/preview')
  @HttpCode(200)
  @Need('pm.plan.edit', 'pm.t1')
  preview(@Param('project') code: string, @Body(body(T1Dto)) dto: T1Dto) {
    return this.impact(code, dto.t1On).then(({ moves: _, ...view }) => view);
  }

  /** Giám đốc Khối decides T1 (spec 8.1), so when she changes it no request is needed. */
  @Post('t1')
  @HttpCode(200)
  @Need('pm.t1')
  changeT1(@Param('project') code: string, @Body(body(T1Change)) dto: T1Change, @Req() req: AuthedRequest) {
    return this.applyT1(code, dto.t1On, dto.reason, req.auth.sub);
  }

  /** Trưởng phòng QLDA proposes; the new T1 applies when Giám đốc Khối approves it under «Chờ tôi duyệt». */
  @Post('t1/request')
  @HttpCode(200)
  @Need('pm.plan.edit')
  async requestT1(@Param('project') code: string, @Body(body(T1Change)) dto: T1Change, @Req() req: AuthedRequest) {
    const { from, tasks, milestones } = await this.impact(code, dto.t1On);
    if (await this.prisma.approvalRequest.findFirst({ where: { ruleCode: T1_RULE, projectCode: code, status: 'PENDING' }, select: { id: true } })) {
      throw new ConflictException('Dự án đã có đề nghị đổi ngày bắt đầu đang chờ duyệt.');
    }
    const r = await this.approvals.submit({
      ruleCode: T1_RULE, docRef: `${code}/T1`, title: `Đổi ngày bắt đầu kế hoạch dự án ${code}: ${vnDate(from)} → ${vnDate(dto.t1On)}`,
      link: `/master-data?project=${code}`, amount: 0, projectCode: code, createdById: req.auth.sub,
      payload: { t1On: dto.t1On, reason: dto.reason, tasks, milestones: milestones.length },
    });
    return { id: r.id };
  }

  /** Every line not started moves with T1, then the plan is rescheduled; the impact is recomputed now, not taken from the request. */
  private async applyT1(code: string, t1On: string, reason: string, byId: string) {
    const { moves, ...view } = await this.impact(code, t1On);
    await this.prisma.$transaction([
      ...moves.map((m) => this.prisma.scheduleTask.update({ where: { id: m.id }, data: { constraintOn: new Date(m.to) } })),
      this.prisma.project.update({ where: { code }, data: { t1On: new Date(t1On) } }),
      this.prisma.masterChange.create({ data: { projectCode: code, tableCode: 'MD-01', field: 't1On', before: view.from, after: t1On, reason, impact: { tasks: view.tasks, milestones: view.milestones.length }, byId } }),
    ]);
    await this.plans.recalc(code);
    return view;
  }

  private async impact(code: string, t1On: string) {
    const p = await this.prisma.project.findUnique({ where: { code }, select: { t1On: true } });
    if (!p) throw new NotFoundException('Không tìm thấy dự án.');
    const from = day(p.t1On);
    if (!from) throw new BadRequestException('Dự án chưa có ngày T1.');
    if (from === t1On) throw new BadRequestException('Ngày T1 mới trùng ngày hiện tại.');
    const tasks = await this.prisma.scheduleTask.findMany({ where: { projectCode: code } });
    const moves = tasks.flatMap((t) => {
      const c = day(t.constraintOn);
      if (!c || t.actualStart) return [];
      const to = shiftDate(c, from, t1On);
      return to === c ? [] : [{ id: t.id, to }];
    });
    const to = new Map(moves.map((m) => [m.id, m.to]));
    const moved: ScheduleTask[] = tasks.map((t) => (to.has(t.id) ? { ...t, constraintOn: new Date(to.get(t.id)!) } : t));
    const [before, after] = await Promise.all([this.plans.compute(code, tasks), this.plans.compute(code, moved)]);
    const parents = new Set(tasks.map((t) => t.parentId).filter(Boolean));
    const leaves = tasks.filter((t) => !parents.has(t.id));
    const shifted = leaves.filter((t) => before.plans.get(t.id)?.endsOn !== after.plans.get(t.id)?.endsOn || before.plans.get(t.id)?.startsOn !== after.plans.get(t.id)?.startsOn);
    return {
      from, to: t1On,
      tasks: { moved: shifted.filter((t) => !t.milestone).length, kept: leaves.filter((t) => !t.milestone && !shifted.includes(t)).length, done: leaves.filter((t) => !!t.actualFinish).length },
      milestones: shifted.filter((t) => t.milestone).map((t) => ({ code: t.code, name: t.name, from: before.plans.get(t.id)?.endsOn ?? null, to: after.plans.get(t.id)?.endsOn ?? null })),
      moves,
    };
  }
}
