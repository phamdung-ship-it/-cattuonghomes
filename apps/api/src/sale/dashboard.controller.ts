import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Inject, Post, Put, Query, Req } from '@nestjs/common';
import { holdsAny } from '@home/auth';
import { body, lines } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, Length, Matches } from 'class-validator';
import type { AuthedRequest } from '../auth/auth.guard';
import { Need } from '../access/need';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays, daysBetween, weekOf } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { expireHolds } from './bookings.controller';
import { CONTRACT_DAYS } from './contracts.controller';
import { salesFigures, SALES_LIGHTS } from './metrics';
import { scheduleRows } from './receipts.controller';
import { khoiScope } from './khoi-scope';
import { namesOf } from './leads';

class MonthDto {
  @Matches(/^\d{4}-\d{2}$/) month!: string;
  @IsOptional() @IsString() @Length(0, 20) project?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 5000) note?: string;
}

const monthEnd = (m: string) => addDays(`${nextMonth(m)}-01`, -1);
const addMonths = (ym: string, n: number) => { const [y, m] = ym.split('-').map(Number) as [number, number]; const t = y * 12 + m - 1 + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };
function nextMonth(ym: string) {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

/** BC-D-02 «Dashboard bán hàng – thu tiền», live, and the weekly (BC-W-03) and monthly (BC-M-02) sales reports. */
@Controller('sale')
export class SaleDashboardController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get('dashboard')
  @Need('sale.reports')
  async dashboard(@Query('project') project: string | undefined) {
    await expireHolds(this.prisma);
    const today = vnDay(new Date());
    const p = project || undefined;
    const yesterday = addDays(today, -1);
    // Six months back from this one, oldest first: the trend lines and the «so với tháng trước» on each card.
    const months = Array.from({ length: 6 }, (_, i) => addMonths(today.slice(0, 7), i - 5));
    const [todayFigures, month, expiring, slow, rows, before, ...trend] = await Promise.all([
      salesFigures(this.prisma, today, today, today, p, true),
      salesFigures(this.prisma, `${today.slice(0, 7)}-01`, today, today, p, true),
      this.prisma.saleBooking.findMany({ where: { status: 'HELD', expiresAt: { lte: new Date(Date.now() + 24 * 3_600_000) }, ...(p && { unit: { projectCode: p } }) }, select: { id: true, code: true, expiresAt: true, unit: { select: { code: true } }, customer: { select: { name: true } } }, orderBy: { expiresAt: 'asc' }, take: 10 }),
      this.prisma.saleContract.findMany({ where: { status: { in: ['DRAFT', 'LEGAL_REVIEW', 'READY'] }, ...(p && { projectCode: p }) }, select: { id: true, code: true, status: true, unit: { select: { code: true } }, customer: { select: { name: true } }, booking: { select: { depositOn: true } } } }),
      scheduleRows(this.prisma, today, await khoiScope(this.prisma, p)),
      salesFigures(this.prisma, yesterday, yesterday, yesterday, p, true),
      ...months.map((m) => { const end = monthEnd(m) < today ? monthEnd(m) : today; return salesFigures(this.prisma, `${m}-01`, end, end, p, true); }),
    ]);
    return {
      today: todayFigures, month, lights: SALES_LIGHTS, yesterday: before,
      trend: trend.map((f, i) => ({ month: months[i]!, leads: f.leads.total, qualified: f.leads.qualified, deposits: f.deals.deposits, contracts: f.deals.contracts, signed: f.deals.contractValue, received: f.receipts.actual, planned: f.receipts.planned, overdue: f.debt.overdue })),
      expiring: expiring.map((b) => ({ id: b.id, code: b.code, unit: b.unit.code, customer: b.customer.name, expiresAt: b.expiresAt })),
      slow: slow.filter((c) => c.booking?.depositOn && daysBetween(day(c.booking.depositOn)!, today) > CONTRACT_DAYS).map((c) => ({ id: c.id, code: c.code, unit: c.unit.code, customer: c.customer.name, days: daysBetween(day(c.booking!.depositOn)!, today) })),
      overdue: rows.filter((r) => r.late > 0).sort((a, b) => b.late - a.late).slice(0, 10).map((r) => ({ contractId: r.contract.id, contract: r.contract.contractNo ?? r.contract.code, customer: r.contract.customer.name, phone: r.contract.customer.phone, unit: r.contract.unit.code, no: r.no, owed: r.owed.toString(), late: r.late })),
    };
  }

  /** `period` is the Monday of the week (WEEK) or YYYY-MM (MONTH); the figures of the period before sit beside them. */
  @Get('reports')
  @Need('sale.reports')
  async report(@Query('kind') kind = 'WEEK', @Query('period') period: string | undefined, @Query('project') project: string | undefined) {
    const today = vnDay(new Date());
    let from: string, to: string, prevFrom: string, prevTo: string;
    if (kind === 'MONTH') {
      const m = period && /^\d{4}-\d{2}$/.test(period) ? period : today.slice(0, 7);
      from = `${m}-01`; to = monthEnd(m);
      prevFrom = `${addDays(from, -1).slice(0, 7)}-01`; prevTo = addDays(from, -1);
    } else if (kind === 'WEEK') {
      from = weekOf(period && /^\d{4}-\d{2}-\d{2}$/.test(period) ? period : today); to = addDays(from, 6);
      prevFrom = addDays(from, -7); prevTo = addDays(from, -1);
    } else throw new BadRequestException('Chọn báo cáo tuần hoặc tháng.');
    const at = to < today ? to : today;
    const [now, before] = await Promise.all([salesFigures(this.prisma, from, to, at, project || undefined, true), salesFigures(this.prisma, prevFrom, prevTo, prevTo < today ? prevTo : today, project || undefined, true)]);
    const commission = kind === 'MONTH' ? await this.prisma.saleCommission.findUnique({ where: { month: from.slice(0, 7) }, select: { status: true, total: true } }) : null;
    return { kind, from, to, now, before, commission: commission && { status: commission.status, total: commission.total.toString() } };
  }

  /** BC-01: the month's record (remarks, status, frozen figures), or null while the figures are still live. */
  @Get('month-report')
  @Need('sale.reports')
  async monthReport(@Query('month') month: string, @Query('project') project: string | undefined) {
    return (await this.prisma.saleMonthReport.findUnique({ where: { month_projectCode: { month, projectCode: project ?? '' } } })) ?? null;
  }

  /** Their list of reports already drawn: period, project, closing date, who drew it, status. */
  @Get('month-reports')
  @Need('sale.reports')
  async monthReports() {
    const rows = await this.prisma.saleMonthReport.findMany({ orderBy: [{ month: 'desc' }, { projectCode: 'asc' }], take: 200 });
    const names = await namesOf(this.prisma, rows.map((r) => r.createdById));
    return rows.map((r) => ({ id: r.id, month: r.month, projectCode: r.projectCode, status: r.status, closedAt: r.closedAt, submittedAt: r.submittedAt, createdBy: names.get(r.createdById) ?? null }));
  }

  /** «Tổng hợp số liệu»: keep the figures as they stand now, the report staying open until it is closed. */
  @Post('month-report/compute')
  @Need('sale.reports')
  async compute(@Body(body(MonthDto)) dto: MonthDto, @Req() req: AuthedRequest) {
    this.head(req);
    const key = { month: dto.month, projectCode: dto.project ?? '' };
    const r = await this.prisma.saleMonthReport.findUnique({ where: { month_projectCode: key } });
    if (r && r.status !== 'DRAFT') throw new ConflictException('Báo cáo đã chốt số liệu.');
    const figures = JSON.parse(JSON.stringify(await this.report('MONTH', dto.month, dto.project)));
    return this.prisma.saleMonthReport.upsert({ where: { month_projectCode: key }, create: { ...key, note: dto.note ?? '', figures, createdById: req.auth.sub }, update: { figures, ...(dto.note !== undefined && { note: dto.note }) } });
  }

  /** «Lưu nhận định»: the head of sales writes the month's remarks while the report is open. */
  @Put('month-report')
  @Need('sale.reports')
  async saveNote(@Body(body(MonthDto)) dto: MonthDto, @Req() req: AuthedRequest) {
    this.head(req);
    const key = { month: dto.month, projectCode: dto.project ?? '' };
    const r = await this.prisma.saleMonthReport.findUnique({ where: { month_projectCode: key } });
    if (r && r.status !== 'DRAFT') throw new ConflictException('Báo cáo đã chốt số liệu.');
    return this.prisma.saleMonthReport.upsert({ where: { month_projectCode: key }, create: { ...key, note: dto.note ?? '', createdById: req.auth.sub }, update: { note: dto.note ?? '' } });
  }

  /** «Chốt số liệu kỳ này»: the month's figures are frozen as they stand now. */
  @Post('month-report/close')
  @Need('sale.reports')
  async close(@Body(body(MonthDto)) dto: MonthDto, @Req() req: AuthedRequest) {
    this.head(req);
    const key = { month: dto.month, projectCode: dto.project ?? '' };
    const r = await this.prisma.saleMonthReport.findUnique({ where: { month_projectCode: key } });
    if (r && r.status !== 'DRAFT') throw new ConflictException('Báo cáo đã chốt số liệu.');
    const figures = JSON.parse(JSON.stringify(await this.report('MONTH', dto.month, dto.project)));
    return this.prisma.saleMonthReport.upsert({ where: { month_projectCode: key }, create: { ...key, note: dto.note ?? '', figures, status: 'CLOSED', closedAt: new Date(), createdById: req.auth.sub }, update: { figures, status: 'CLOSED', closedAt: new Date(), ...(dto.note !== undefined && { note: dto.note }) } });
  }

  /** «Trình lãnh đạo»: a closed report goes to the board. */
  @Post('month-report/submit')
  @Need('sale.reports')
  async submitMonth(@Body(body(MonthDto)) dto: MonthDto, @Req() req: AuthedRequest) {
    this.head(req);
    const key = { month: dto.month, projectCode: dto.project ?? '' };
    const r = await this.prisma.saleMonthReport.findUnique({ where: { month_projectCode: key } });
    if (r?.status !== 'CLOSED') throw new ConflictException('Chốt số liệu trước khi trình lãnh đạo.');
    return this.prisma.saleMonthReport.update({ where: { id: r.id }, data: { status: 'SUBMITTED', submittedAt: new Date() } });
  }

  private head(req: AuthedRequest) {
    if (!(req.auth.admin || holdsAny(req.auth, 'HOME-SAL-01'))) throw new ForbiddenException('Trưởng phòng Kinh doanh lập và chốt báo cáo điều hành tháng.');
  }
}