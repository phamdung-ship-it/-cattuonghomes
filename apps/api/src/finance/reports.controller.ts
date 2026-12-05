import { Body, ConflictException, Controller, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { body, lines } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsIn, IsString, Length } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import type { FinanceReport, FinanceReportKind } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { financeFigures, lastPeriod, reportDue, reportRange } from './reports';

const KINDS: FinanceReportKind[] = ['MONTH', 'QUARTER'];
/** QT-TC-04: FIN-02 drafts, FIN-01 approves; the approval is the month's close. */
export const REPORT_APPROVER = 'HOME-FIN-01';

class CreateDto {
  @IsIn(KINDS) kind!: FinanceReportKind;
  @IsString() @Length(7, 7) period!: string;
}
class NoteDto {
  @Transform(lines) @IsString() @Length(0, 5000) note!: string;
}

/** BC-M-03 / BC-Q-02: the management finance report, drafted from the books and frozen on approval. */
@Controller('finance/reports')
export class FinanceReportsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  @Get()
  @Need('fin.view', 'fin.pay', 'fin.cash')
  async list(@Query('kind') k: string | undefined, @Req() req: AuthedRequest) {
    const kind: FinanceReportKind = k === 'QUARTER' ? 'QUARTER' : 'MONTH';
    const today = vnDay(new Date());
    const rows = await this.prisma.financeReport.findMany({ where: { kind }, orderBy: { period: 'desc' }, take: 36 });
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.approvedById).filter((x): x is string => !!x) } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    const last = lastPeriod(kind, today);
    return {
      kind, last, lastMissing: !rows.some((r) => r.period === last), canApprove: this.approver(req),
      rows: rows.map((r) => ({ id: r.id, period: r.period, dueOn: reportDue(kind, r.period), late: !r.approvedAt && today > reportDue(kind, r.period), approvedAt: r.approvedAt, approvedBy: r.approvedById ? people.get(r.approvedById) ?? '' : null })),
    };
  }

  @Get(':id')
  @Need('fin.view', 'fin.pay', 'fin.cash')
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const r = await this.find(id);
    const by = r.approvedById ? (await this.prisma.user.findUnique({ where: { id: r.approvedById }, select: { fullName: true } }))?.fullName ?? '' : null;
    return { ...r, dueOn: reportDue(r.kind, r.period), approvedBy: by, canApprove: this.approver(req) };
  }

  @Post()
  @Need('fin.pay', 'fin.cash')
  async create(@Body(body(CreateDto)) dto: CreateDto) {
    const [, to] = reportRange(dto.kind, dto.period);
    if (to >= vnDay(new Date())) throw new ConflictException('Kỳ chưa kết thúc.');
    return draftReport(this.prisma, dto.kind, dto.period);
  }

  @Post(':id/refresh')
  @Need('fin.pay', 'fin.cash')
  async refresh(@Param('id', ParseUUIDPipe) id: string) {
    const r = await this.open(id);
    return this.prisma.financeReport.update({ where: { id }, data: { figures: await financeFigures(this.prisma, r.kind, r.period) } });
  }

  @Patch(':id')
  @Need('fin.pay', 'fin.cash')
  async note(@Param('id', ParseUUIDPipe) id: string, @Body(body(NoteDto)) dto: NoteDto) {
    await this.open(id);
    return this.prisma.financeReport.update({ where: { id }, data: { note: dto.note } });
  }

  /** Figures taken again at approval, so what is frozen is the books on the day the month closed. */
  @Post(':id/approve')
  @Need('fin.cash')
  async approve(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    if (!this.approver(req)) throw new ForbiddenException('Kế toán trưởng duyệt báo cáo và khoá sổ.');
    const r = await this.open(id);
    // Closing a month the books never reached would freeze zeros: the MISA costs of the month come in first.
    if (r.kind === 'MONTH' && !(await this.prisma.ledgerActual.count({ where: { month: r.period } }))) {
      throw new ConflictException(`Chưa có số phát sinh chi phí MISA tháng ${r.period.slice(5)}/${r.period.slice(0, 4)}: nạp ở «Trao đổi MISA» rồi mới khoá sổ.`);
    }
    const saved = await this.prisma.financeReport.update({ where: { id }, data: { figures: await financeFigures(this.prisma, r.kind, r.period), approvedAt: new Date(), approvedById: req.auth.sub } });
    const what = r.kind === 'MONTH' ? `tháng ${r.period.slice(5)}/${r.period.slice(0, 4)}` : `quý ${r.period.slice(6)} năm tài chính ${r.period.slice(0, 4)}`;
    await this.notifications.notify(await this.notifications.holdersOf('HOME-BOD-01'), { title: `Báo cáo tài chính ${what} đã duyệt`, body: r.kind === 'MONTH' ? 'Đã khoá sổ tháng' : 'Báo cáo quý', link: `/bao-cao-tai-chinh?id=${id}` });
    return saved;
  }

  /** A closed month opened again by FIN-01, to post a correction; the report goes back to draft. */
  @Post(':id/reopen')
  @Need('fin.cash')
  async reopen(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    if (!this.approver(req)) throw new ForbiddenException('Chỉ Kế toán trưởng mở lại kỳ đã khoá.');
    const r = await this.find(id);
    if (!r.approvedAt) throw new ConflictException('Báo cáo chưa duyệt.');
    return this.prisma.financeReport.update({ where: { id }, data: { approvedAt: null, approvedById: null } });
  }

  private approver(req: AuthedRequest) {
    return !!req.auth.admin || (req.auth.positions ?? []).includes(REPORT_APPROVER);
  }

  private async open(id: string): Promise<FinanceReport> {
    const r = await this.find(id);
    if (r.approvedAt) throw new ConflictException('Báo cáo đã duyệt; mở lại kỳ trước khi sửa.');
    return r;
  }

  private async find(id: string) {
    const r = await this.prisma.financeReport.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Không tìm thấy báo cáo.');
    return r;
  }
}

/** The draft of a period, made once; the cron makes last period's on the 1st so FIN-02 starts from figures. */
export async function draftReport(prisma: PrismaService, kind: FinanceReportKind, period: string) {
  const cur = await prisma.financeReport.findUnique({ where: { kind_period: { kind, period } } });
  if (cur) return cur;
  const figures = await financeFigures(prisma, kind, period);
  return prisma.financeReport.upsert({ where: { kind_period: { kind, period } }, create: { kind, period, figures }, update: {} });
}
