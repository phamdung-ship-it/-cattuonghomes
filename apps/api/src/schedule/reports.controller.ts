import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, Inject, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { body, trim, lines } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsString, Length } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import type { Prisma } from '../generated/prisma/client';
import { DOSSIER_OWNER } from '../dossier/dossier.controller';
import { DOSSIER_TREE, INBOX, RETIRED, TRASH } from '../dossier/tree';
import { LETTER_FROM_RECORDS } from '../intake/intake.service';
import { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays, weekOf } from './plan';
import { weekFigures } from './progress.controller';
import { day, ScheduleService } from './schedule.service';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-\d{2}$/;
const vn = (d: string) => d.split('-').reverse().join('/');
/** A Vietnamese calendar day as an instant range, for createdAt-style columns. */
const vnRange = (from: string, to: string) => ({ gte: new Date(`${from}T00:00:00+07:00`), lt: new Date(`${addDays(to, 1)}T00:00:00+07:00`) });
const monthEnd = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).toISOString().slice(0, 10);

class Assessment {
  @Transform(lines) @IsString() @Length(0, 20_000) assessment!: string;
}

/** NK-04: one project's day on site — every lot's logs, who worked, what was done and accepted, and the lots that sent nothing. */
export async function dailyReport(prisma: PrismaService, project: string, on: string) {
  const at = new Date(on);
  const logs = await prisma.siteLog.findMany({ where: { projectCode: project, on: at }, orderBy: { createdAt: 'asc' } });
  const lots = await prisma.lot.findMany({ where: { projectCode: project, OR: [{ startOrderedOn: { lte: at } }, { code: { in: [...new Set(logs.map((l) => l.lotCode))] } }] }, orderBy: { sortOrder: 'asc' }, select: { code: true, name: true, startOrderedOn: true } });
  const photos = await prisma.storedFile.groupBy({ by: ['ownerId'], where: { ownerType: 'sitelog', ownerId: { in: logs.map((l) => l.id) }, deletedAt: null }, _count: true });
  const photoCount = new Map(photos.map((p) => [p.ownerId, p._count]));
  const inspections = await prisma.inspection.findMany({ where: { projectCode: project, OR: [{ createdAt: vnRange(on, on) }, { checkedAt: vnRange(on, on) }] }, select: { lotCode: true, status: true, createdAt: true, checkedAt: true, ncrNumber: true } });
  const today = (d: Date | null) => !!d && vnDay(d) === on;
  const rows = lots.map((lot) => {
    const mine = logs.filter((l) => l.lotCode === lot.code);
    const checks = inspections.filter((i) => i.lotCode === lot.code);
    return {
      lot: lot.code, name: lot.name, logs: mine.length,
      labour: mine.reduce((n, l) => n + (l.labour ?? 0), 0),
      weather: mine.find((l) => l.weather)?.weather ?? '',
      machines: [...new Set(mine.flatMap((l) => l.machines.split(/[,;]\s*/)).filter(Boolean))].join(', '),
      work: mine.map((l) => `${l.activity}${l.quantity ? ` ${Number(l.quantity).toLocaleString('vi-VN')} ${l.unit}`.trimEnd() : ''}`),
      unconfirmed: mine.filter((l) => l.status === 'SUBMITTED').length,
      photos: mine.reduce((n, l) => n + (photoCount.get(l.id) ?? 0), 0),
      requested: checks.filter((i) => today(i.createdAt)).length,
      passed: checks.filter((i) => i.status === 'PASSED' && today(i.checkedAt)).length,
      failed: checks.filter((i) => i.status === 'FAILED' && today(i.checkedAt)).length,
      missing: !mine.length && !!lot.startOrderedOn && vnDay(lot.startOrderedOn) <= on,
    };
  });
  return {
    day: on,
    lots: rows,
    totals: {
      logs: logs.length, labour: rows.reduce((n, r) => n + r.labour, 0), missing: rows.filter((r) => r.missing).map((r) => r.lot),
      unconfirmed: rows.reduce((n, r) => n + r.unconfirmed, 0), requested: rows.reduce((n, r) => n + r.requested, 0),
      passed: rows.reduce((n, r) => n + r.passed, 0), failed: rows.reduce((n, r) => n + r.failed, 0),
    },
  };
}

/**
 * NK-05: the month's figures — progress against the baseline at month end, milestones due or reached, quality,
 * money approved and paid, open risks and photos from the site — read live until the report is published.
 */
export async function monthFigures(prisma: PrismaService, plans: ScheduleService, project: string, month: string) {
  const from = `${month}-01`, to = monthEnd(month);
  const progress = await weekFigures(prisma, plans, project, weekOf(to));
  const base = await plans.baseline(project);
  const milestones = (await prisma.scheduleTask.findMany({ where: { projectCode: project, milestone: true }, orderBy: { endsOn: 'asc' } }))
    .map((t) => ({ name: t.name, planned: base.get(t.id)?.endsOn ?? day(t.endsOn), forecast: day(t.endsOn), reached: day(t.actualFinish) }))
    .filter((m) => (m.reached && m.reached >= from && m.reached <= to) || (!m.reached && m.planned && m.planned <= to && (m.planned >= from || (m.forecast ?? '') >= from)));
  const inMonth = vnRange(from, to);
  const [requested, checked, ncrOpened, ncrClosed, ncrOpen, claims, paid, risks, photos] = await Promise.all([
    prisma.inspection.count({ where: { projectCode: project, createdAt: inMonth } }),
    prisma.inspection.groupBy({ by: ['status'], where: { projectCode: project, checkedAt: inMonth }, _count: true }),
    prisma.inspection.count({ where: { projectCode: project, ncrNumber: { not: null }, checkedAt: inMonth } }),
    prisma.inspection.count({ where: { projectCode: project, ncrClosedAt: inMonth } }),
    prisma.inspection.count({ where: { projectCode: project, ncrNumber: { not: null }, ncrClosedAt: null } }),
    prisma.paymentClaim.aggregate({ where: { contract: { projectCode: project }, status: 'APPROVED', approvedAt: inMonth }, _sum: { requested: true }, _count: true }),
    prisma.spendPayment.aggregate({ where: { paidOn: { gte: new Date(from), lte: new Date(to) }, request: { projectCode: project } }, _sum: { amount: true } }),
    prisma.risk.findMany({ where: { projectCode: project, status: 'OPEN' }, orderBy: [{ level: 'asc' }, { sortOrder: 'asc' }], select: { title: true, level: true, measure: true } }),
    prisma.storedFile.findMany({ where: { ownerType: 'sitelog', deletedAt: null, latest: true, mime: { startsWith: 'image/' }, ownerId: { in: (await prisma.siteLog.findMany({ where: { projectCode: project, on: { gte: new Date(from), lte: new Date(to) } }, select: { id: true } })).map((l) => l.id) } }, orderBy: { createdAt: 'desc' }, take: 6, select: { id: true, name: true } }),
  ]);
  const count = (s: string) => checked.find((c) => c.status === s)?._count ?? 0;
  return {
    month, from, to,
    progress: { planned: progress.planned, actual: progress.actual, late: progress.late, missing: progress.missing },
    milestones,
    quality: { requested, passed: count('PASSED'), failed: count('FAILED'), ncrOpened, ncrClosed, ncrOpen },
    money: { claims: claims._count, approved: (claims._sum.requested ?? 0).toString(), paid: (paid._sum.amount ?? 0).toString() },
    risks,
    photos,
    records: await recordFigures(prisma, project, inMonth),
  };
}

/**
 * The records behind the report (phương án 3, steps 3–4): papers that came in during the month by group, what the reader
 * filed alone, what still waits for its owner, what reached the registers, and the folders still holding nothing.
 */
export async function recordFigures(prisma: PrismaService, project: string, inMonth: { gte: Date; lt: Date }) {
  const folders = await prisma.dossierFolder.findMany({ where: { projectCode: project }, select: { id: true, parentId: true, code: true, adds: true } });
  const byId = new Map(folders.map((f) => [f.id, f]));
  const top = (id: string) => { let f = byId.get(id); while (f?.parentId) f = byId.get(f.parentId); return f?.code ?? ''; };
  const [files, items, waiting, legal, contracts, letters, drawings] = await Promise.all([
    prisma.storedFile.findMany({ where: { ownerType: DOSSIER_OWNER, latest: true, deletedAt: null, ownerId: { in: folders.map((f) => f.id) } }, select: { ownerId: true, documentId: true } }),
    prisma.intakeItem.findMany({ where: { projectCode: project, createdAt: inMonth }, select: { documentId: true, status: true, confirmedById: true } }),
    prisma.intakeItem.count({ where: { projectCode: project, status: { in: ['WAITING', 'DRAFT', 'UNCLASSIFIED'] } } }),
    prisma.projectDocument.count({ where: { projectCode: project, source: 'Hộp nạp tài liệu', createdAt: inMonth } }),
    prisma.contract.count({ where: { projectCode: project, sourceDocumentId: { not: null }, createdAt: inMonth } }),
    prisma.letter.count({ where: { projectCode: project, note: LETTER_FROM_RECORDS, createdAt: inMonth } }),
    prisma.drawing.count({ where: { projectCode: project, origin: 'FILE', createdAt: inMonth } }),
  ]);
  const where = new Map(files.map((f) => [f.documentId, f.ownerId]));
  const held = new Set(files.map((f) => f.ownerId));
  const parents = new Set(folders.map((f) => f.parentId));
  const outside = [INBOX, RETIRED, TRASH];
  const groups = DOSSIER_TREE.filter((n) => n.code && !outside.includes(n.code)).map((n) => ({ code: n.code!, name: n.name, received: 0, empty: 0 }));
  const group = new Map(groups.map((g) => [g.code, g]));
  for (const i of items) if (i.status === 'FILED') { const g = group.get(top(where.get(i.documentId) ?? '')); if (g) g.received++; }
  for (const f of folders) if (!parents.has(f.id) && !f.adds && !held.has(f.id)) { const g = group.get(top(f.id)); if (g) g.empty++; }
  return {
    received: items.filter((i) => i.status !== 'DUPLICATE').length,
    filed: items.filter((i) => i.status === 'FILED').length,
    auto: items.filter((i) => i.status === 'FILED' && !i.confirmedById).length,
    waiting,
    registers: { legal, contracts, letters, drawings },
    groups,
  };
}

type Figures = Awaited<ReturnType<typeof monthFigures>>;

/** The assessment a draft opens with, from the figures; PMO-01 rewrites it before publishing. */
function draftOf(f: Figures): string {
  const gap = Math.round((f.progress.actual - f.progress.planned) * 10) / 10;
  const late = f.milestones.filter((m) => !m.reached && m.forecast && m.planned && m.forecast > m.planned);
  return [
    `Tiến độ đến ${vn(f.to)}: thực tế ${f.progress.actual}%, kế hoạch ${f.progress.planned}% (${gap >= 0 ? 'vượt' : 'chậm'} ${Math.abs(gap)} điểm).`,
    late.length ? `Mốc có nguy cơ trễ: ${late.map((m) => `${m.name} (dự báo ${vn(m.forecast!)})`).join('; ')}.` : 'Các mốc trong tháng theo đúng kế hoạch.',
    `Chất lượng: ${f.quality.passed} lần nghiệm thu đạt, ${f.quality.failed} không đạt; còn ${f.quality.ncrOpen} phiếu không phù hợp chưa đóng.`,
    `Thanh toán: duyệt ${f.money.claims} đợt, ${Number(f.money.approved).toLocaleString('vi-VN')} đồng; đã chi ${Number(f.money.paid).toLocaleString('vi-VN')} đồng.`,
    f.records && (f.records.received || f.records.waiting)
      ? `Hồ sơ: nhận ${f.records.received} tài liệu, đã lưu ${f.records.filed} (AI tự lưu ${f.records.auto}); còn ${f.records.waiting} tài liệu chờ xác nhận; ${f.records.groups.reduce((n, g) => n + g.empty, 0)} thư mục chưa có hồ sơ.`
      : '',
    f.risks.some((r) => r.level === 'HIGH') ? `Rủi ro cao: ${f.risks.filter((r) => r.level === 'HIGH').map((r) => r.title).join('; ')}.` : '',
  ].filter(Boolean).join('\n');
}

@Controller('reports')
@UseGuards(AccessTokenGuard)
export class ReportsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ScheduleService) private readonly plans: ScheduleService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  @Get('daily/:project')
  daily(@Param('project') project: string, @Query('day') d: string | undefined) {
    const on = d ?? vnDay(new Date());
    if (!DAY.test(on)) throw new BadRequestException('Ngày không hợp lệ.');
    return dailyReport(this.prisma, project, on);
  }

  @Get('monthly/:project/:month')
  async monthly(@Param('project') project: string, @Param('month') month: string) {
    if (!MONTH.test(month)) throw new BadRequestException('Tháng không hợp lệ.');
    const d = new Date(`${month}-01T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - 1);
    const [{ saved, figures }, prior] = await Promise.all([this.figuresOf(project, month), this.figuresOf(project, d.toISOString().slice(0, 7))]);
    const by = saved?.publishedById ? await this.prisma.user.findUnique({ where: { id: saved.publishedById }, select: { fullName: true } }) : null;
    return {
      status: saved?.status ?? 'DRAFT', assessment: saved?.assessment || draftOf(figures), saved: !!saved?.assessment,
      publishedAt: saved?.publishedAt ?? null, publishedBy: by?.fullName ?? null, figures, before: prior.figures,
    };
  }

  /** A published month reads its frozen snapshot; any other month is counted live. */
  private async figuresOf(project: string, month: string) {
    const saved = await this.prisma.monthlyReport.findUnique({ where: { projectCode_month: { projectCode: project, month } } });
    const figures = saved?.status === 'PUBLISHED' && saved.snapshot ? (saved.snapshot as unknown as Figures) : await monthFigures(this.prisma, this.plans, project, month);
    return { saved, figures };
  }

  @Put('monthly/:project/:month')
  @Need('pm.report.approve', 'pm.progress.update')
  async save(@Param('project') project: string, @Param('month') month: string, @Body(body(Assessment)) dto: Assessment) {
    await this.draft(project, month);
    return this.prisma.monthlyReport.upsert({ where: { projectCode_month: { projectCode: project, month } }, create: { projectCode: project, month, assessment: dto.assessment }, update: { assessment: dto.assessment } });
  }

  /** Publishing freezes the figures and sends the report to the Giám đốc Khối. */
  @Post('monthly/:project/:month/publish')
  @HttpCode(200)
  @Need('pm.report.approve')
  async publish(@Param('project') project: string, @Param('month') month: string, @Body(body(Assessment)) dto: Assessment, @Req() req: AuthedRequest) {
    await this.draft(project, month);
    if (!dto.assessment) throw new BadRequestException('Viết nhận định trước khi phát hành.');
    const snapshot = (await monthFigures(this.prisma, this.plans, project, month)) as unknown as Prisma.InputJsonValue;
    const data = { assessment: dto.assessment, status: 'PUBLISHED' as const, snapshot, publishedById: req.auth.sub, publishedAt: new Date() };
    await this.prisma.monthlyReport.upsert({ where: { projectCode_month: { projectCode: project, month } }, create: { projectCode: project, month, ...data }, update: data });
    await this.notifications.notify(await this.notifications.holdersOf('HOME-BOD-01'), { title: `Báo cáo tháng ${month.slice(5)}/${month.slice(0, 4)} dự án ${project} đã phát hành`, link: `/bao-cao-thang?project=${project}&month=${month}` });
    return { ok: true };
  }

  /** A report published with a mistake is opened again; its figures read live until it is published once more. */
  @Post('monthly/:project/:month/reopen')
  @HttpCode(200)
  @Need('pm.report.approve')
  async reopen(@Param('project') project: string, @Param('month') month: string) {
    const r = await this.prisma.monthlyReport.findUnique({ where: { projectCode_month: { projectCode: project, month } } });
    if (r?.status !== 'PUBLISHED') throw new ConflictException('Báo cáo này chưa phát hành.');
    await this.prisma.monthlyReport.update({ where: { id: r.id }, data: { status: 'DRAFT', snapshot: undefined, publishedAt: null, publishedById: null } });
    return { ok: true };
  }

  private async draft(project: string, month: string) {
    if (!MONTH.test(month)) throw new BadRequestException('Tháng không hợp lệ.');
    if (month > vnDay(new Date()).slice(0, 7)) throw new BadRequestException('Tháng này chưa tới.');
    const r = await this.prisma.monthlyReport.findUnique({ where: { projectCode_month: { projectCode: project, month } }, select: { status: true } });
    if (r?.status === 'PUBLISHED') throw new ConflictException('Báo cáo đã phát hành; mở lại để sửa.');
  }
}
