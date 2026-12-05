import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import { lapsed } from '../approvals/lapsed';
import { ApprovalsService } from '../approvals/approvals.service';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { AuthService } from '../auth/auth.service';
import type { PayPeriod, Prisma } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { toDayRequest } from './attendance.controller';
import { dayWeight, daysOf, daysWorked, payOf, standardDays, type Pay, type PayLine } from './payroll-engine';
import { loadRates } from './records/records.controller';

export const PAYROLL_RULE = 'PAYROLL';
const RUN = 'ops.payroll' as const;
const VIEW = ['ops.payroll', 'ops.payroll.view'] as const;
const GRADES = ['N1', 'N2', 'N3', 'N4', 'N5'] as const;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Phụ lục B §4: the starting grade, step, P2 and P3 share of each seat, offered when a profile is first made. */
export const SEAT_PAY: Record<string, { grade: string; step: number; p2: number; p3: number }> = {
  'HOME-PMO-01': { grade: 'N2', step: 4, p2: 3_300_000, p3: 35 }, 'HOME-PMO-02': { grade: 'N3', step: 4, p2: 1_500_000, p3: 25 },
  'HOME-PMO-03': { grade: 'N3', step: 3, p2: 1_500_000, p3: 25 }, 'HOME-PMO-04': { grade: 'N3', step: 3, p2: 1_500_000, p3: 25 },
  'HOME-PMO-05': { grade: 'N3', step: 3, p2: 3_500_000, p3: 25 }, 'HOME-PMO-06': { grade: 'N4', step: 3, p2: 3_000_000, p3: 20 },
  'HOME-PMO-07': { grade: 'N4', step: 4, p2: 3_000_000, p3: 20 }, 'HOME-FIN-01': { grade: 'N2', step: 2, p2: 2_600_000, p3: 25 },
  'HOME-FIN-02': { grade: 'N4', step: 4, p2: 1_500_000, p3: 20 }, 'HOME-ADM-01': { grade: 'N2', step: 2, p2: 2_600_000, p3: 25 },
  'HOME-ADM-02': { grade: 'N3', step: 3, p2: 1_500_000, p3: 20 }, 'HOME-ADM-03': { grade: 'N4', step: 2, p2: 1_000_000, p3: 20 },
  'HOME-ADM-04': { grade: 'N3', step: 3, p2: 1_500_000, p3: 25 }, 'HOME-SAL-01': { grade: 'N2', step: 2, p2: 1_600_000, p3: 30 },
  'HOME-SAL-02': { grade: 'N4', step: 3, p2: 1_500_000, p3: 25 }, 'HOME-SAL-03': { grade: 'N3', step: 2, p2: 1_000_000, p3: 25 },
  'HOME-IC-01': { grade: 'N2', step: 1, p2: 2_000_000, p3: 20 },
};

class TimesheetDto {
  @IsNumber() @Min(0) @Max(31) worked!: number;
  @IsNumber() @Min(0) @Max(31) trip!: number;
  @IsNumber() @Min(0) @Max(31) paidLeave!: number;
  @IsNumber() @Min(0) @Max(31) unpaidLeave!: number;
  @IsNumber() @Min(0) @Max(300) otWeekday!: number;
  @IsNumber() @Min(0) @Max(300) otWeekend!: number;
  @IsNumber() @Min(0) @Max(300) otHoliday!: number;
  @Transform(lines) @IsString() @Length(2, 1000) note!: string;
}

class IdsDto {
  @IsArray() @ArrayMaxSize(500) @IsUUID('all', { each: true }) ids!: string[];
}

class AdjustmentDto {
  @IsUUID() userId!: string;
  @Transform(trim) @IsString() @Length(2, 200) label!: string;
  @IsInt() @Min(-1_000_000_000) @Max(1_000_000_000) amount!: number;
  @IsOptional() @IsBoolean() taxable?: boolean;
}

class AllowanceDto {
  @Transform(trim) @IsString() @Length(2, 100) name!: string;
  @IsInt() @Min(0) @Max(1_000_000_000) amount!: number;
  @IsBoolean() insured!: boolean;
  @IsBoolean() taxable!: boolean;
}

class ProfileDto {
  @IsIn(GRADES) grade!: string;
  @IsInt() @Min(1) @Max(5) step!: number;
  @IsNumber() @Min(0) @Max(100) p3Percent!: number;
  @IsInt() @Min(0) @Max(20) dependants!: number;
  @IsBoolean() insured!: boolean;
  @IsOptional() @IsBoolean() unionMember?: boolean;
  @IsNumber() @Min(0) @Max(5) leaveCarried!: number;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 20) taxCode?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 40) bankAccount?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) bankName?: string;
  @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => AllowanceDto) allowances!: AllowanceDto[];
}

class ScaleRow {
  @IsIn(GRADES) grade!: string;
  @IsInt() @Min(1) @Max(5) step!: number;
  @IsInt() @Min(1_000_000) @Max(1_000_000_000) amount!: number;
}

class ScaleDto {
  @IsArray() @ArrayMaxSize(25) @ValidateNested({ each: true }) @Type(() => ScaleRow) rows!: ScaleRow[];
}

const vnMonth = (m: string) => `${m.slice(5)}/${m.slice(0, 4)}`;
const n = (d: Prisma.Decimal | number | null) => Number(d ?? 0);

/** OP-02 / QT-NS-02: the month's timesheet confirmed by each head, the 3P payroll, its check and approval, and the payslips. */
@Controller('payroll')
@UseGuards(AccessTokenGuard)
export class PayrollController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {
    approvals.onApproved(PAYROLL_RULE, async (r) => {
      const month = (r.payload as { month: string }).month;
      await this.prisma.payPeriod.update({ where: { month }, data: { status: 'APPROVED', approvedAt: new Date() } });
      const slips = await this.prisma.payslip.findMany({ where: { month }, select: { userId: true } });
      await this.notifications.notify(slips.map((s) => s.userId), { title: `Phiếu lương tháng ${vnMonth(month)}`, body: '', link: `/phieu-luong?month=${month}` });
    });
  }

  @Get('periods')
  async periods(@Req() req: AuthedRequest) {
    const rows = await this.prisma.payPeriod.findMany({ orderBy: { month: 'desc' }, take: 24 });
    return { canRun: can(req.auth, RUN), canView: can(req.auth, ...VIEW), periods: await Promise.all(rows.map((p) => this.catchUp(p))) };
  }

  /** The timesheet: whoever runs payroll sees everyone; a head sees the people they confirm. */
  @Get(':month/timesheets')
  async timesheets(@Param('month') month: string, @Req() req: AuthedRequest) {
    if (!MONTH.test(month)) throw new BadRequestException('Tháng không hợp lệ.');
    const period = await this.prisma.payPeriod.findUnique({ where: { month } });
    if (!period) return { period: null, canRun: can(req.auth, RUN), rows: [] };
    const rows = await this.prisma.timesheet.findMany({ where: { month }, orderBy: { positionCode: 'asc' } });
    const ctx = await this.context(rows.map((r) => r.userId), rows.map((r) => r.confirmedById));
    const mine = await this.auth.positionsOf(req.auth.sub);
    const all = can(req.auth, ...VIEW);
    const filled = await this.filled();
    const confirmer = (seat: string | null) => {
      const head = seat ? ctx.seats.get(seat)?.reportsTo : null;
      return head && filled.has(head) ? mine.includes(head) : can(req.auth, RUN);
    };
    const shown = rows.filter((r) => all || confirmer(r.positionCode));
    return {
      period: { month, status: period.status, standardDays: n(period.standardDays) },
      canRun: can(req.auth, RUN),
      rows: shown.map((r) => ({
        id: r.id, userId: r.userId, name: ctx.names.get(r.userId) ?? '—', code: ctx.codes.get(r.userId) ?? '', position: r.positionCode ? ctx.seats.get(r.positionCode)?.title ?? r.positionCode : '',
        worked: n(r.worked), trip: n(r.trip), paidLeave: n(r.paidLeave), unpaidLeave: n(r.unpaidLeave), missing: n(r.missing), offSite: r.offSite,
        otWeekday: n(r.otWeekday), otWeekend: n(r.otWeekend), otHoliday: n(r.otHoliday), edited: r.edited, note: r.note,
        confirmedAt: r.confirmedAt, confirmedBy: r.confirmedById ? ctx.names.get(r.confirmedById) ?? '' : '', canConfirm: period.status === 'CONFIRMING' && confirmer(r.positionCode),
      })),
    };
  }

  /** TL01 «Bảng chấm công» of the Khối's HCNS app: everyone on the timesheet, one mark per day of the month. */
  @Get(':month/grid')
  async grid(@Param('month') month: string, @Req() req: AuthedRequest) {
    const sheet = await this.timesheets(month, req);
    const days = daysOf(month);
    const ids = sheet.rows.map((r) => r.userId);
    const from = new Date(days[0]!), until = new Date(days.at(-1)!);
    const [punches, requests, holidays] = await Promise.all([
      this.prisma.attendancePunch.findMany({ where: { userId: { in: ids }, day: { gte: from, lte: until } }, select: { userId: true, day: true, offSite: true } }),
      this.prisma.attendanceRequest.findMany({ where: { userId: { in: ids }, status: 'APPROVED', fromDay: { lte: until }, toDay: { gte: from } }, select: { userId: true, kind: true, fromDay: true, toDay: true } }),
      this.holidays(month),
    ]);
    return {
      period: sheet.period,
      days: days.map((d) => ({ day: d, weight: dayWeight(d, holidays), holiday: holidays.has(d) })),
      rows: sheet.rows.map((r) => ({
        userId: r.userId, name: r.name, code: r.code, worked: r.worked,
        marks: days.map((d) => gridMark(punches.filter((p) => p.userId === r.userId && day(p.day) === d), requests.filter((x) => x.userId === r.userId && day(x.fromDay)! <= d && d <= day(x.toDay)!).map((x) => x.kind))),
      })),
    };
  }

  /** One row's month day by day (punches, requests, missing days), so a head can see what the totals stand on. */
  @Get(':month/timesheets/:id/days')
  async rowDays(@Param('month') month: string, @Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const row = await this.prisma.timesheet.findFirst({ where: { id, month } });
    if (!row) throw new NotFoundException('Không tìm thấy dòng công.');
    if (!can(req.auth, ...VIEW)) {
      const seats = new Map((await this.prisma.position.findMany({ select: { code: true, reportsTo: true } })).map((p) => [p.code, p.reportsTo]));
      const head = row.positionCode ? seats.get(row.positionCode) : null;
      const mine = await this.auth.positionsOf(req.auth.sub);
      if (!head || !mine.includes(head)) throw new ForbiddenException('Người này không thuộc bộ phận của bạn.');
    }
    const days = daysOf(month);
    const from = new Date(days[0]!);
    const until = new Date(days.at(-1)!);
    const [punches, requests, holidays] = await Promise.all([
      this.prisma.attendancePunch.findMany({ where: { userId: row.userId, day: { gte: from, lte: until } }, orderBy: { at: 'asc' }, select: { day: true, at: true, offSite: true } }),
      this.prisma.attendanceRequest.findMany({ where: { userId: row.userId, status: { in: ['PENDING', 'APPROVED'] }, fromDay: { lte: until }, toDay: { gte: from } }, select: { kind: true, status: true, half: true, fromDay: true, toDay: true } }),
      this.holidays(month),
    ]);
    return days.map((d) => {
      const own = punches.filter((p) => day(p.day) === d);
      return {
        day: d, weight: dayWeight(d, holidays), holiday: holidays.has(d), first: own[0]?.at ?? null, last: own.length > 1 ? own.at(-1)!.at : null, offSite: own.some((p) => p.offSite),
        requests: requests.filter((x) => day(x.fromDay)! <= d && d <= day(x.toDay)!).map((x) => ({ kind: x.kind, status: x.status, half: x.half })),
      };
    });
  }

  /** Step 1 of QT-NS-02 on day 1: the month's days are worked out for everyone who held a seat, and the heads are asked to confirm. */
  @Post(':month/open')
  @HttpCode(200)
  @Need(RUN)
  async open(@Param('month') month: string) {
    if (!MONTH.test(month)) throw new BadRequestException('Tháng không hợp lệ.');
    const existing = await this.prisma.payPeriod.findUnique({ where: { month } });
    if (existing && existing.status !== 'OPEN') throw new ConflictException('Tháng này đã mở bảng công.');
    const holidays = await this.holidays(month);
    await this.prisma.payPeriod.upsert({ where: { month }, create: { month, status: 'CONFIRMING', standardDays: standardDays(month, holidays), closedAt: new Date() }, update: { status: 'CONFIRMING', standardDays: standardDays(month, holidays), closedAt: new Date() } });
    await this.refreshRows(month, true);
    const rows = await this.prisma.timesheet.findMany({ where: { month }, select: { positionCode: true } });
    const seats = new Map((await this.prisma.position.findMany({ select: { code: true, reportsTo: true } })).map((p) => [p.code, p.reportsTo]));
    const heads = [...new Set(rows.map((r) => (r.positionCode ? seats.get(r.positionCode) : null)).filter((x): x is string => !!x))];
    for (const h of heads) await this.notifications.notify(await this.notifications.holdersOf(h), { title: `Xác nhận bảng công tháng ${vnMonth(month)}`, body: 'Xác nhận công của người trong bộ phận', link: `/bang-cong?month=${month}` });
    return { ok: true, people: rows.length };
  }

  /** Requests approved late reach the timesheet; a row ADM-03 corrected by hand is left as corrected. */
  @Post(':month/refresh')
  @HttpCode(200)
  @Need(RUN)
  async refresh(@Param('month') month: string) {
    const period = await this.period(month);
    if (period.status !== 'CONFIRMING') throw new ConflictException('Chỉ cập nhật bảng công khi đang chờ xác nhận.');
    await this.refreshRows(month, false);
    return { ok: true };
  }

  @Put(':month/timesheets/:id')
  @Need(RUN)
  async edit(@Param('month') month: string, @Param('id', ParseUUIDPipe) id: string, @Body(body(TimesheetDto)) dto: TimesheetDto) {
    const period = await this.period(month);
    if (period.status !== 'CONFIRMING') throw new ConflictException('Bảng công đã chốt; mở lại để sửa.');
    const row = await this.prisma.timesheet.findFirst({ where: { id, month } });
    if (!row) throw new NotFoundException('Không tìm thấy dòng công.');
    const standard = n(period.standardDays);
    if (dto.worked + dto.trip + dto.paidLeave + dto.unpaidLeave > standard) throw new BadRequestException(`Tổng ngày vượt ${standard} công chuẩn.`);
    await this.prisma.timesheet.update({ where: { id }, data: { ...dto, missing: Math.max(0, standard - dto.worked - dto.trip - dto.paidLeave - dto.unpaidLeave), edited: true, confirmedAt: null, confirmedById: null } });
    return { ok: true };
  }

  @Post(':month/timesheets/confirm')
  @HttpCode(200)
  async confirm(@Param('month') month: string, @Body(body(IdsDto)) dto: IdsDto, @Req() req: AuthedRequest) {
    const period = await this.period(month);
    if (period.status !== 'CONFIRMING') throw new ConflictException('Bảng công không ở bước xác nhận.');
    const rows = await this.prisma.timesheet.findMany({ where: { month, id: { in: dto.ids } } });
    const seats = new Map((await this.prisma.position.findMany({ select: { code: true, reportsTo: true } })).map((p) => [p.code, p.reportsTo]));
    const mine = await this.auth.positionsOf(req.auth.sub);
    const filled = await this.filled();
    for (const r of rows) {
      const head = r.positionCode ? seats.get(r.positionCode) : null;
      // A vacant head's people are confirmed by whoever runs payroll.
      if (head && filled.has(head) ? !mine.includes(head) : !can(req.auth, RUN)) throw new ForbiddenException('Có người không thuộc bộ phận của bạn.');
      if (r.userId === req.auth.sub) throw new ForbiddenException('Không tự xác nhận công của mình.');
    }
    await this.prisma.timesheet.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { confirmedAt: new Date(), confirmedById: req.auth.sub } });
    return { ok: true, confirmed: rows.length };
  }

  @Get(':month')
  async payroll(@Param('month') month: string, @Req() req: AuthedRequest) {
    if (!can(req.auth, ...VIEW)) throw new ForbiddenException('Bảng lương là thông tin mật.');
    if (!MONTH.test(month)) throw new BadRequestException('Tháng không hợp lệ.');
    const found = await this.prisma.payPeriod.findUnique({ where: { month } });
    if (!found) return { period: null, canRun: can(req.auth, RUN), canPay: false, unconfirmed: 0, entities: [], noProfile: [], slips: [], adjustments: [] };
    const period = await this.catchUp(found);
    const [slips, adjustments, sheets] = await Promise.all([
      this.prisma.payslip.findMany({ where: { month } }),
      this.prisma.payAdjustment.findMany({ where: { month } }),
      this.prisma.timesheet.findMany({ where: { month }, select: { userId: true, positionCode: true, confirmedAt: true } }),
    ]);
    const [ctx, emp] = await Promise.all([this.context(sheets.map((s) => s.userId), []), this.employers(sheets.map((s) => s.userId), month)]);
    const profiles = new Set((await this.prisma.payProfile.findMany({ where: { userId: { in: sheets.map((s) => s.userId) } }, select: { userId: true } })).map((p) => p.userId));
    const seatOf = new Map(sheets.map((s) => [s.userId, s.positionCode]));
    return {
      period: { month, status: period.status, standardDays: n(period.standardDays), approvalId: period.requestId, approvedAt: period.approvedAt, paidAt: period.paidAt, waiting: period.status === 'PENDING' ? await this.approvals.waitingOn(period.requestId, req.auth.sub, req.auth.positions) : null },
      canRun: can(req.auth, RUN),
      canPay: can(req.auth, RUN) || can(req.auth, 'fin.pay'),
      unconfirmed: sheets.filter((s) => !s.confirmedAt).length,
      entities: emp.entities,
      noProfile: sheets.filter((s) => !profiles.has(s.userId)).map((s) => ({ userId: s.userId, name: ctx.names.get(s.userId) ?? '—' })),
      slips: slips.map((s) => {
        const seat = seatOf.get(s.userId);
        const lines = s.lines as unknown as { lines: PayLine[]; employer: number; bank: string; bankName: string; taxCode: string };
        return {
          userId: s.userId, name: ctx.names.get(s.userId) ?? '—', code: ctx.codes.get(s.userId) ?? '', position: seat ? ctx.seats.get(seat)?.title ?? seat : '', entity: emp.of.get(s.userId) ?? null,
          gross: n(s.gross), net: n(s.net), employer: lines.employer, bankAccount: lines.bank, bankName: lines.bankName, taxCode: lines.taxCode, lines: lines.lines,
        };
      }).sort((a, b) => a.code.localeCompare(b.code) || a.name.localeCompare(b.name, 'vi')),
      adjustments: adjustments.map((a) => ({ id: a.id, userId: a.userId, name: ctx.names.get(a.userId) ?? '—', label: a.label, amount: n(a.amount), taxable: a.taxable })),
    };
  }

  /** NOP of the Khối's HCNS app: each month of a year, insurance (both shares) and the union fund, from the payroll runs. */
  @Get('insurance/year/:year')
  async insuranceYear(@Param('year') year: string, @Query('entity') entity: string | undefined, @Req() req: AuthedRequest) {
    if (!can(req.auth, ...VIEW)) throw new ForbiddenException('Bảng trích nộp là thông tin mật.');
    if (!/^\d{4}$/.test(year)) throw new BadRequestException('Năm không hợp lệ.');
    const periods = await this.prisma.payPeriod.findMany({ where: { month: { startsWith: `${year}-` } }, orderBy: { month: 'asc' } });
    const rates = await loadRates(this.prisma);
    const months = [];
    const seen = new Set<string>();
    for (const p of periods) {
      const all = await this.insuranceRows(p.month, rates);
      all.forEach((r) => r.entity && seen.add(r.entity));
      const rows = all.filter((r) => !entity || r.entity === entity);
      const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((t, r) => t + f(r), 0);
      const employer = sum((r) => r.er.social + r.er.health + r.er.unemployment);
      const employee = sum((r) => r.emp.social + r.emp.health + r.emp.unemployment);
      const union = sum((r) => r.er.union);
      months.push({ month: p.month, status: p.status, people: rows.filter((r) => r.base > 0).length, base: sum((r) => r.base), employer, employee, insurance: employer + employee, union, unionUp: Math.round(union * rates.unionUpShare), total: employer + employee + Math.round(union * rates.unionUpShare) });
    }
    return { year, rates, months, entities: await this.entityNames(seen) };
  }

  /** BH-01 and CĐ-01: one month's insurance and union lines per person, from the computed payslips. */
  @Get(':month/insurance')
  async insurance(@Param('month') month: string, @Req() req: AuthedRequest) {
    if (!can(req.auth, ...VIEW)) throw new ForbiddenException('Bảng trích nộp là thông tin mật.');
    if (!MONTH.test(month)) throw new BadRequestException('Tháng không hợp lệ.');
    const rates = await loadRates(this.prisma);
    const period = await this.prisma.payPeriod.findUnique({ where: { month }, select: { status: true } });
    const rows = await this.insuranceRows(month, rates);
    return { month, status: period?.status ?? null, rates, rows, entities: await this.entityNames(new Set(rows.flatMap((r) => (r.entity ? [r.entity] : [])))) };
  }

  private async insuranceRows(month: string, rates: Awaited<ReturnType<typeof loadRates>>) {
    const slips = await this.prisma.payslip.findMany({ where: { month } });
    const ids = slips.map((s) => s.userId);
    const [ctx, records, co] = await Promise.all([this.context(ids, []), this.prisma.employeeRecord.findMany({ where: { userId: { in: ids } }, select: { userId: true, socialInsuranceNo: true } }), this.employers(ids, month)]);
    const insNo = new Map(records.map((r) => [r.userId, r.socialInsuranceNo]));
    return slips.map((s) => {
      const j = s.lines as unknown as { lines: PayLine[]; insured?: Pay['insured'] };
      // Slips computed before 01/12/2026 kept only the employee lines; the base is read back from the 8 %.
      const line = (k: string) => -(j.lines.find((l) => l.key === k)?.amount ?? 0);
      const base = j.insured?.base ?? Math.round(line('social') / rates.empSocial);
      const ins = (r: number) => Math.round(base * r);
      const emp = j.insured?.employee ?? { social: line('social'), health: line('health'), unemployment: line('unemployment') };
      const er = j.insured?.employer ?? { social: ins(rates.erSocial), health: ins(rates.erHealth), unemployment: ins(rates.erUnemployment), union: ins(rates.erUnion) };
      return { userId: s.userId, name: ctx.names.get(s.userId) ?? '—', code: ctx.codes.get(s.userId) ?? '', entity: co.of.get(s.userId) ?? null, insuranceNo: insNo.get(s.userId) ?? '', base, emp, er, unionUp: Math.round(er.union * rates.unionUpShare) };
    }).sort((a, b) => a.code.localeCompare(b.code) || a.name.localeCompare(b.name, 'vi'));
  }

  /** Step 2: P1, P2 by days paid, overtime, the P3 of the quarter just rated, insurance and tax. Run again freely until sent for approval. */
  @Post(':month/calculate')
  @HttpCode(200)
  @Need(RUN)
  async calculate(@Param('month') month: string) {
    const period = await this.period(month);
    if (period.status !== 'CONFIRMING' && period.status !== 'CALCULATED') throw new ConflictException('Bảng lương đã trình duyệt.');
    const left = await this.prisma.timesheet.count({ where: { month, confirmedAt: null } });
    if (left) throw new ConflictException(`Còn ${left} người chưa được xác nhận công.`);
    await this.compute(month, period);
    return { ok: true };
  }

  /** Back to the timesheet: the computed payslips go, the adjustments stay. */
  @Post(':month/reopen')
  @HttpCode(200)
  @Need(RUN)
  async reopen(@Param('month') month: string) {
    const period = await this.catchUp(await this.period(month));
    if (period.status !== 'CALCULATED') throw new ConflictException('Chỉ mở lại bảng công khi bảng lương chưa trình duyệt.');
    await this.prisma.$transaction([this.prisma.payslip.deleteMany({ where: { month } }), this.prisma.payPeriod.update({ where: { month }, data: { status: 'CONFIRMING' } })]);
    return { ok: true };
  }

  @Post(':month/adjustments')
  @Need(RUN)
  async addAdjustment(@Param('month') month: string, @Body(body(AdjustmentDto)) dto: AdjustmentDto) {
    const period = await this.editablePay(month);
    if (!dto.amount) throw new BadRequestException('Số tiền phải khác 0.');
    await this.prisma.payAdjustment.create({ data: { month, userId: dto.userId, label: dto.label, amount: dto.amount, taxable: dto.taxable ?? true } });
    if (period.status === 'CALCULATED') await this.compute(month, period);
    return { ok: true };
  }

  @Delete(':month/adjustments/:id')
  @Need(RUN)
  async removeAdjustment(@Param('month') month: string, @Param('id', ParseUUIDPipe) id: string) {
    const period = await this.editablePay(month);
    await this.prisma.payAdjustment.deleteMany({ where: { id, month } });
    if (period.status === 'CALCULATED') await this.compute(month, period);
    return { ok: true };
  }

  /** Step 3: FIN-01 checks, BOD-01 approves (QT-NS-02). */
  @Post(':month/submit')
  @HttpCode(200)
  @Need(RUN)
  async submit(@Param('month') month: string, @Req() req: AuthedRequest) {
    const period = await this.catchUp(await this.period(month));
    if (period.status !== 'CALCULATED') throw new ConflictException('Chưa tính lương hoặc đã trình duyệt.');
    const total = await this.prisma.payslip.aggregate({ where: { month }, _sum: { net: true }, _count: true });
    const seats = await this.auth.positionsOf(req.auth.sub);
    const approval = await this.approvals.submit({
      ruleCode: PAYROLL_RULE, docRef: `LUONG-${month}`, title: `Bảng lương tháng ${vnMonth(month)} · ${total._count} người`, amount: n(total._sum.net),
      link: `/bang-luong?month=${month}`, createdById: req.auth.sub, preparerPosition: seats[0], payload: { month },
    });
    await this.prisma.payPeriod.update({ where: { month }, data: { status: 'PENDING', requestId: approval.id } });
    return { ok: true };
  }

  /** Step 4: paid on the 5th by FIN-02. */
  @Post(':month/paid')
  @HttpCode(200)
  async paid(@Param('month') month: string, @Req() req: AuthedRequest) {
    if (!can(req.auth, RUN, 'fin.pay')) throw new ForbiddenException('Bạn không ghi nhận chi lương được.');
    const period = await this.period(month);
    if (period.status !== 'APPROVED') throw new ConflictException('Bảng lương chưa được duyệt.');
    await this.prisma.payPeriod.update({ where: { month }, data: { status: 'PAID', paidAt: new Date() } });
    return { ok: true };
  }

  /** The person's own payslips, once the month is approved. */
  @Get('me/slips')
  async mine(@Req() req: AuthedRequest) {
    const slips = await this.prisma.payslip.findMany({ where: { userId: req.auth.sub, period: { status: { in: ['APPROVED', 'PAID'] } } }, include: { period: { select: { status: true, paidAt: true, standardDays: true } } }, orderBy: { month: 'desc' } });
    return slips.map((s) => ({ month: s.month, gross: n(s.gross), net: n(s.net), status: s.period.status, paidAt: s.period.paidAt, lines: (s.lines as unknown as { lines: PayLine[] }).lines }));
  }

  @Get('profiles/all')
  @Need(RUN)
  async profiles() {
    const today = new Date(vnDay(new Date()));
    const holders = await this.prisma.positionHolder.findMany({
      where: { startsOn: { lte: today }, OR: [{ endsOn: null }, { endsOn: { gte: today } }], user: { status: 'ACTIVE' } },
      include: { position: { select: { code: true, title: true, sortOrder: true } }, user: { select: { id: true, fullName: true, employeeCode: true } } },
      orderBy: { position: { sortOrder: 'asc' } },
    });
    const people = new Map<string, (typeof holders)[number]>();
    for (const h of holders) if (!people.has(h.userId)) people.set(h.userId, h);
    const [profiles, scale] = await Promise.all([
      this.prisma.payProfile.findMany({ where: { userId: { in: [...people.keys()] } }, include: { allowances: true } }),
      this.scaleMap(),
    ]);
    const byUser = new Map(profiles.map((p) => [p.userId, p]));
    return [...people.values()].map((h) => {
      const p = byUser.get(h.userId);
      const suggest = SEAT_PAY[h.position.code];
      return {
        userId: h.userId, name: h.user.fullName, code: h.user.employeeCode ?? '', position: h.position.title, seat: h.position.code,
        profile: p ? { ...p, p3Percent: n(p.p3Percent), leaveCarried: n(p.leaveCarried), p1: scale.get(`${p.grade}:${p.step}`) ?? 0, allowances: p.allowances.map((a) => ({ name: a.name, amount: n(a.amount), insured: a.insured, taxable: a.taxable })) } : null,
        suggest: suggest ? { grade: suggest.grade, step: suggest.step, p3Percent: suggest.p3, allowances: [{ name: 'Phụ cấp năng lực, trách nhiệm (P2)', amount: suggest.p2 - 1_000_000, insured: true, taxable: true }, { name: 'Ăn trưa', amount: 1_000_000, insured: false, taxable: false }] } : null,
      };
    });
  }

  @Put('profiles/:userId')
  @Need(RUN)
  async saveProfile(@Param('userId', ParseUUIDPipe) userId: string, @Body(body(ProfileDto)) dto: ProfileDto) {
    if (!(await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy người.');
    const old = await this.prisma.payProfile.findUnique({ where: { userId }, select: { leaveCarried: true, leaveCarriedYear: true } });
    // A save for another reason must not move last year's carry into this year.
    const carriedYear = old && Number(old.leaveCarried) === dto.leaveCarried ? old.leaveCarriedYear : Number(vnDay(new Date()).slice(0, 4));
    const data = {
      grade: dto.grade, step: dto.step, p3Percent: dto.p3Percent, dependants: dto.dependants, insured: dto.insured, ...(dto.unionMember !== undefined && { unionMember: dto.unionMember }), leaveCarried: dto.leaveCarried, leaveCarriedYear: carriedYear,
      taxCode: dto.taxCode ?? '', bankAccount: dto.bankAccount ?? '', bankName: dto.bankName ?? '',
    };
    await this.prisma.$transaction([
      this.prisma.payProfile.upsert({ where: { userId }, create: { userId, ...data }, update: data }),
      this.prisma.payAllowance.deleteMany({ where: { userId } }),
      this.prisma.payAllowance.createMany({ data: dto.allowances.map((a) => ({ userId, ...a })) }),
    ]);
    return { ok: true };
  }

  @Get('scale/all')
  @Need(...VIEW)
  async scale() {
    return (await this.prisma.salaryScale.findMany({ orderBy: [{ grade: 'asc' }, { step: 'asc' }] })).map((s) => ({ grade: s.grade, step: s.step, amount: n(s.amount) }));
  }

  @Put('scale/all')
  @Need(RUN)
  async saveScale(@Body(body(ScaleDto)) dto: ScaleDto) {
    await this.prisma.$transaction(dto.rows.map((r) => this.prisma.salaryScale.upsert({ where: { grade_step: { grade: r.grade, step: r.step } }, create: r, update: { amount: r.amount } })));
    return { ok: true };
  }

  private async compute(month: string, period: PayPeriod) {
    const [sheets, profiles, adjustments, scale, holidays, records, rates] = await Promise.all([
      this.prisma.timesheet.findMany({ where: { month } }),
      this.prisma.payProfile.findMany({ include: { allowances: true } }),
      this.prisma.payAdjustment.findMany({ where: { month } }),
      this.scaleMap(),
      this.holidays(month),
      this.prisma.employeeRecord.findMany({ select: { userId: true, probationUntil: true } }),
      loadRates(this.prisma),
    ]);
    const probation = new Map(records.map((r) => [r.userId, day(r.probationUntil)]));
    const byUser = new Map(profiles.map((p) => [p.userId, p]));
    // Phụ lục B §8.2: the first month of a quarter pays the P3 of the quarter before, once its grades are published.
    const mm = Number(month.slice(5));
    const cycle = (mm - 1) % 3 === 0 ? (mm === 1 ? `${Number(month.slice(0, 4)) - 1}-Q4` : `${month.slice(0, 4)}-Q${(mm - 1) / 3}`) : null;
    const ratings = cycle ? await this.prisma.kpiRating.findMany({ where: { cycleCode: cycle, cycle: { status: 'PUBLISHED' }, userId: { not: null } } }) : [];
    const standard = n(period.standardDays);
    const slips = [];
    for (const s of sheets) {
      const p = byUser.get(s.userId);
      if (!p) continue;
      const until = probation.get(s.userId);
      const probationDays = until ? daysOf(month).filter((d) => d <= until).reduce((t, d) => t + dayWeight(d, holidays), 0) : 0;
      const rating = ratings.find((r) => r.userId === s.userId);
      const pay = payOf({
        month, standard, p1: scale.get(`${p.grade}:${p.step}`) ?? 0, probationDays, insured: p.insured, unionMember: p.unionMember, dependants: p.dependants,
        days: { worked: n(s.worked), trip: n(s.trip), paidLeave: n(s.paidLeave), unpaidLeave: n(s.unpaidLeave), missing: n(s.missing), otWeekday: n(s.otWeekday), otWeekend: n(s.otWeekend), otHoliday: n(s.otHoliday) },
        allowances: p.allowances.map((a) => ({ name: a.name, amount: n(a.amount), insured: a.insured, taxable: a.taxable })),
        p3: rating && n(rating.p3Rate) > 0 ? { cycle: cycle!, percent: n(p.p3Percent), rate: n(rating.p3Rate) } : null,
        adjustments: adjustments.filter((a) => a.userId === s.userId).map((a) => ({ label: a.label, amount: n(a.amount), taxable: a.taxable })),
      }, rates);
      slips.push({ month, userId: s.userId, gross: pay.gross, net: pay.net, lines: { lines: pay.lines, employer: pay.employer, insured: pay.insured, bank: p.bankAccount, bankName: p.bankName, taxCode: p.taxCode } as unknown as Prisma.InputJsonValue });
    }
    await this.prisma.$transaction([
      this.prisma.payslip.deleteMany({ where: { month } }),
      this.prisma.payslip.createMany({ data: slips }),
      this.prisma.payPeriod.update({ where: { month }, data: { status: 'CALCULATED' } }),
    ]);
  }

  private async refreshRows(month: string, all: boolean) {
    const days = daysOf(month);
    const from = new Date(days[0]!);
    const until = new Date(days.at(-1)!);
    const holders = await this.prisma.positionHolder.findMany({
      where: { startsOn: { lte: until }, OR: [{ endsOn: null }, { endsOn: { gte: from } }] },
      include: { position: { select: { sortOrder: true } } },
      orderBy: { position: { sortOrder: 'asc' } },
    });
    const people = new Map<string, { seat: string; from: string; until: string }>();
    for (const h of holders) {
      const cur = people.get(h.userId);
      const a = day(h.startsOn)!;
      const b = h.endsOn ? day(h.endsOn)! : days.at(-1)!;
      people.set(h.userId, cur ? { seat: cur.seat, from: a < cur.from ? a : cur.from, until: b > cur.until ? b : cur.until } : { seat: h.positionCode, from: a, until: b });
    }
    const holidays = await this.holidays(month);
    const standard = standardDays(month, holidays);
    const existing = new Map((await this.prisma.timesheet.findMany({ where: { month } })).map((r) => [r.userId, r]));
    const [punches, requests] = await Promise.all([
      this.prisma.attendancePunch.findMany({ where: { userId: { in: [...people.keys()] }, day: { gte: from, lte: until } }, select: { userId: true, day: true, offSite: true } }),
      this.prisma.attendanceRequest.findMany({ where: { userId: { in: [...people.keys()] }, status: 'APPROVED', fromDay: { lte: until }, toDay: { gte: from } } }),
    ]);
    for (const [userId, who] of people) {
      const row = existing.get(userId);
      if (row?.edited && !all) continue;
      const own = punches.filter((p) => p.userId === userId);
      const d = daysWorked(month, holidays, new Set(own.map((p) => day(p.day)!)), requests.filter((r) => r.userId === userId).map(toDayRequest), who.from > days[0]! ? who.from : undefined, who.until < days.at(-1)! ? who.until : undefined);
      // Days before joining or after leaving are neither worked nor missing: they are unpaid.
      const outside = standard - (d.worked + d.trip + d.paidLeave + d.unpaidLeave + d.missing);
      const data = { positionCode: who.seat, ...d, unpaidLeave: d.unpaidLeave + outside, offSite: new Set(own.filter((p) => p.offSite).map((p) => day(p.day))).size, edited: false, note: '' };
      const same = row && ['worked', 'trip', 'paidLeave', 'unpaidLeave', 'otWeekday', 'otWeekend', 'otHoliday'].every((k) => n(row[k as 'worked']) === data[k as 'worked']);
      if (row) await this.prisma.timesheet.update({ where: { id: row.id }, data: same ? data : { ...data, confirmedAt: null, confirmedById: null } });
      else await this.prisma.timesheet.create({ data: { month, userId, ...data } });
    }
  }

  /** «Pháp nhân ký HĐ»: the company on the person's labour contract running in that month (the latest one if two overlap). */
  private async employers(users: string[], month: string) {
    const days = daysOf(month);
    const contracts = await this.prisma.labourContract.findMany({
      where: { userId: { in: users }, legalEntityCode: { not: null }, startsOn: { lte: new Date(days.at(-1)!) }, OR: [{ endsOn: null }, { endsOn: { gte: new Date(days[0]!) } }] },
      orderBy: { startsOn: 'asc' }, select: { userId: true, legalEntityCode: true },
    });
    const of = new Map(contracts.map((c) => [c.userId, c.legalEntityCode!]));
    return { of, entities: await this.entityNames(new Set(of.values())) };
  }

  private async entityNames(codes: Set<string>) {
    return (await this.prisma.legalEntity.findMany({ where: { code: { in: [...codes] } }, select: { code: true, name: true }, orderBy: { code: 'asc' } }));
  }

  private async context(users: string[], extra: (string | null)[]) {
    const [people, seats] = await Promise.all([
      this.prisma.user.findMany({ where: { id: { in: [...new Set([...users, ...extra.filter((x): x is string => !!x)])] } }, select: { id: true, fullName: true, employeeCode: true } }),
      this.prisma.position.findMany({ select: { code: true, title: true, reportsTo: true } }),
    ]);
    return { names: new Map(people.map((u) => [u.id, u.fullName])), codes: new Map(people.map((u) => [u.id, u.employeeCode ?? ''])), seats: new Map(seats.map((s) => [s.code, s])) };
  }

  private async filled() {
    const today = new Date(vnDay(new Date()));
    return new Set((await this.prisma.positionHolder.findMany({ where: { startsOn: { lte: today }, OR: [{ endsOn: null }, { endsOn: { gte: today } }], user: { status: 'ACTIVE' } }, select: { positionCode: true } })).map((h) => h.positionCode));
  }

  private async scaleMap() {
    return new Map((await this.prisma.salaryScale.findMany()).map((s) => [`${s.grade}:${s.step}`, n(s.amount)]));
  }

  private async holidays(month: string) {
    const days = daysOf(month);
    return new Set((await this.prisma.holiday.findMany({ where: { day: { gte: new Date(days[0]!), lte: new Date(days.at(-1)!) } }, select: { day: true } })).map((h) => day(h.day)!));
  }

  private async period(month: string) {
    if (!MONTH.test(month)) throw new BadRequestException('Tháng không hợp lệ.');
    const p = await this.prisma.payPeriod.findUnique({ where: { month } });
    if (!p) throw new NotFoundException(`Tháng ${vnMonth(month)} chưa mở bảng công.`);
    return p;
  }

  private async editablePay(month: string) {
    const period = await this.catchUp(await this.period(month));
    if (period.status !== 'CONFIRMING' && period.status !== 'CALCULATED') throw new ConflictException('Bảng lương đã trình duyệt.');
    return period;
  }

  /** A payroll rejected or withdrawn on the approvals screen goes back to computed. */
  private async catchUp(p: PayPeriod) {
    if (p.status !== 'PENDING') return p;
    const moved = await lapsed(this.prisma, [p.requestId]);
    if (!p.requestId || !moved.get(p.requestId)) return p;
    return this.prisma.payPeriod.update({ where: { month: p.month }, data: { status: 'CALCULATED', requestId: null } });
  }
}

/** One cell of the month grid: a leave or trip approved for the day wins, then a punch; a day with neither stays blank, as in their grid. */
export function gridMark(punches: { offSite: boolean }[], kinds: string[]): string {
  const leave: Record<string, string> = { ANNUAL_LEAVE: 'P', SICK_LEAVE: 'Ô', PAID_LEAVE: 'R', UNPAID_LEAVE: 'KL', TRIP: 'CT', REMOTE: 'TX' };
  const k = kinds.find((x) => leave[x]);
  if (k) return leave[k]!;
  if (punches.length) return punches.some((p) => p.offSite) ? '✓*' : '✓';
  if (kinds.includes('CORRECTION')) return '✓';
  return '';
}
