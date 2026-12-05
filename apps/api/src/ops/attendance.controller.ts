import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, Length, Max, Min, ValidateIf } from 'class-validator';
import { Need } from '../access/need';
import { lapsed } from '../approvals/lapsed';
import { ApprovalsService } from '../approvals/approvals.service';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { AuthService } from '../auth/auth.service';
import type { AttendanceRequest, AttendanceRequestKind } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { leaveBalance, noticeFlag, REMOTE_GRADES } from './leave';
import { dayWeight, daysOf, daysWorked, type DayRequest } from './payroll-engine';

export const ATTENDANCE_RULE = 'ATTENDANCE';
const KINDS = ['ANNUAL_LEAVE', 'SICK_LEAVE', 'PAID_LEAVE', 'UNPAID_LEAVE', 'TRIP', 'OVERTIME', 'CORRECTION', 'REMOTE'] as const;
export const KIND_LABEL: Record<AttendanceRequestKind, string> = {
  ANNUAL_LEAVE: 'Nghỉ phép năm', SICK_LEAVE: 'Nghỉ ốm', PAID_LEAVE: 'Nghỉ việc riêng có lương', UNPAID_LEAVE: 'Nghỉ không lương',
  TRIP: 'Công tác', OVERTIME: 'Làm thêm giờ', CORRECTION: 'Quên chấm công', REMOTE: 'Làm việc từ xa',
};
/** A month whose attendance is closed takes no new request (QT-NS-02 step 1). */
const CLOSED = ['CALCULATED', 'PENDING', 'APPROVED', 'PAID'] as const;

class PunchDto {
  @IsIn(['IN', 'OUT']) kind!: 'IN' | 'OUT';
  @IsOptional() @IsNumber() @Min(-90) @Max(90) lat?: number;
  @IsOptional() @IsNumber() @Min(-180) @Max(180) lng?: number;
  @IsOptional() @IsInt() @Min(0) accuracyM?: number;
}

class RequestDto {
  @IsIn(KINDS) kind!: AttendanceRequestKind;
  @IsDateString({ strict: true }) fromDay!: string;
  @IsDateString({ strict: true }) toDay!: string;
  @IsOptional() @IsIn(['AM', 'PM']) half?: 'AM' | 'PM' | null;
  @ValidateIf((d: RequestDto) => d.kind === 'OVERTIME') @IsNumber() @Min(0.5) @Max(12) hours?: number;
  @Transform(lines) @IsString() @Length(2, 1000) reason!: string;
}

class PlaceDto {
  @Transform(trim) @IsString() @Length(2, 200) name!: string;
  @IsNumber() @Min(-90) @Max(90) lat!: number;
  @IsNumber() @Min(-180) @Max(180) lng!: number;
  @IsInt() @Min(20) @Max(5000) radiusM!: number;
  @IsOptional() @IsBoolean() active?: boolean;
}

/** Metres between two points (haversine); good to a few metres at the size of a site. */
export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const r = (x: number) => (x * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return Math.round(2 * 6_371_000 * Math.asin(Math.sqrt(h)));
}

export const toDayRequest = (r: Pick<AttendanceRequest, 'kind' | 'fromDay' | 'toDay' | 'half' | 'hours'>): DayRequest => ({ kind: r.kind, fromDay: day(r.fromDay)!, toDay: day(r.toDay)!, half: r.half, hours: Number(r.hours ?? 0) });

/** OP-02: punches from the phone, the person's own month, and leave, trip, overtime and forgotten-punch requests. */
@Controller('attendance')
@UseGuards(AccessTokenGuard)
export class AttendanceController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {
    approvals.onApproved(ATTENDANCE_RULE, async (r) => {
      const id = (r.payload as { requestId: string }).requestId;
      const row = await this.prisma.attendanceRequest.update({ where: { id }, data: { status: 'APPROVED', decidedAt: new Date() } });
      await this.notifications.notify([row.userId], { title: `Đã duyệt: ${KIND_LABEL[row.kind]} ${this.span(row)}`, body: '', link: '/cham-cong' });
    });
  }

  @Get('me')
  async me(@Query('month') month: string | undefined, @Req() req: AuthedRequest) {
    const m = /^\d{4}-\d{2}$/.test(month ?? '') ? month! : vnDay(new Date()).slice(0, 7);
    const user = req.auth.sub;
    const days = daysOf(m);
    const from = new Date(days[0]!);
    const until = new Date(days.at(-1)!);
    const year = Number(m.slice(0, 4));
    const [punches, requests, holidays, leave, period, places, me] = await Promise.all([
      this.prisma.attendancePunch.findMany({ where: { userId: user, day: { gte: from, lte: until } }, orderBy: { at: 'asc' } }),
      this.catchUp(await this.prisma.attendanceRequest.findMany({ where: { userId: user, fromDay: { lte: until }, toDay: { gte: from } }, orderBy: { fromDay: 'desc' } })),
      this.holidays(from, until),
      leaveBalance(this.prisma, user, year),
      this.prisma.payPeriod.findUnique({ where: { month: m }, select: { status: true } }),
      this.prisma.attendancePlace.count({ where: { active: true } }),
      this.prisma.user.findUnique({ where: { id: user }, select: { fullName: true } }),
    ]);
    const approved = requests.filter((r) => r.status === 'APPROVED').map(toDayRequest);
    const today = vnDay(new Date());
    const totals = daysWorked(m, holidays, new Set(punches.map((p) => day(p.day)!)), approved, undefined, today < days.at(-1)! ? today : undefined);
    return {
      month: m, name: me?.fullName ?? '',
      closed: !!period && (CLOSED as readonly string[]).includes(period.status),
      places,
      today: punches.filter((p) => day(p.day) === today).map((p) => ({ id: p.id, kind: p.kind, at: p.at, offSite: p.offSite, place: p.place, distanceM: p.distanceM })),
      days: days.map((d) => {
        const own = punches.filter((p) => day(p.day) === d);
        return {
          day: d, weight: dayWeight(d, holidays), holiday: holidays.has(d), first: own[0]?.at ?? null, last: own.length > 1 ? own.at(-1)!.at : null, offSite: own.some((p) => p.offSite),
          requests: requests.filter((r) => r.status !== 'CANCELLED' && r.status !== 'REJECTED' && day(r.fromDay)! <= d && d <= day(r.toDay)!).map((r) => ({ kind: r.kind, status: r.status, half: r.half })),
        };
      }),
      totals,
      leave: { entitled: leave.entitled, carried: leave.carried, carryEnd: leave.carryEnd, used: leave.used, left: leave.left },
      remoteAllowed: !!leave.grade && REMOTE_GRADES.includes(leave.grade),
      requests: requests.map((r) => ({ id: r.id, kind: r.kind, label: KIND_LABEL[r.kind], fromDay: day(r.fromDay), toDay: day(r.toDay), half: r.half, hours: r.hours === null ? null : Number(r.hours), reason: r.reason, flag: r.flag, status: r.status, approvalId: r.requestId, createdAt: r.createdAt })),
    };
  }

  /** Never refused: a punch away from every place is kept and marked, for the head to look at (meeting 10/11). */
  @Post('punch')
  async punch(@Body(body(PunchDto)) dto: PunchDto, @Req() req: AuthedRequest) {
    const now = new Date();
    const places = await this.prisma.attendancePlace.findMany({ where: { active: true } });
    const here = dto.lat !== undefined && dto.lng !== undefined ? { lat: dto.lat, lng: dto.lng } : null;
    const nearest = here ? places.map((p) => ({ p, d: distanceM(here, p) })).sort((a, b) => a.d - b.d)[0] : undefined;
    const offSite = places.length > 0 && (!nearest || nearest.d > nearest.p.radiusM);
    const day = new Date(vnDay(now));
    // One in and one out a day, in that order; the lock stops a double tap from writing two.
    const row = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`punch:${req.auth.sub}`}))`;
      const done = await tx.attendancePunch.findMany({ where: { userId: req.auth.sub, day }, select: { kind: true, at: true } });
      const hm = (d: Date) => d.toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' });
      const same = done.find((p) => p.kind === dto.kind);
      if (same) throw new ConflictException(`Hôm nay bạn đã chấm ${dto.kind === 'IN' ? 'vào' : 'ra'} lúc ${hm(same.at)}.`);
      if (dto.kind === 'OUT' && !done.length) throw new ConflictException('Hôm nay bạn chưa chấm vào.');
      return tx.attendancePunch.create({
        data: {
          userId: req.auth.sub, at: now, day, kind: dto.kind, lat: dto.lat ?? null, lng: dto.lng ?? null, accuracyM: dto.accuracyM ?? null,
          place: nearest && !offSite ? nearest.p.name : null, distanceM: nearest?.d ?? null, offSite, note: here ? '' : 'Không lấy được vị trí',
        },
      });
    });
    return { id: row.id, at: row.at, offSite, place: row.place, distanceM: row.distanceM };
  }

  @Post('requests')
  async request(@Body(body(RequestDto)) dto: RequestDto, @Req() req: AuthedRequest) {
    if (dto.toDay < dto.fromDay) throw new BadRequestException('Ngày kết thúc trước ngày bắt đầu.');
    if ((dto.kind === 'OVERTIME' || dto.kind === 'CORRECTION' || dto.kind === 'REMOTE' || dto.half) && dto.toDay !== dto.fromDay) throw new BadRequestException('Đơn này chỉ cho một ngày.');
    const today = vnDay(new Date());
    if (dto.kind === 'REMOTE') await this.checkRemote(req.auth.sub, dto.fromDay, today);
    for (const month of new Set([dto.fromDay.slice(0, 7), dto.toDay.slice(0, 7)])) {
      const period = await this.prisma.payPeriod.findUnique({ where: { month }, select: { status: true } });
      if (period && (CLOSED as readonly string[]).includes(period.status)) throw new ConflictException(`Tháng ${month.slice(5)}/${month.slice(0, 4)} đã chốt công.`);
    }
    const seats = await this.auth.positionsOf(req.auth.sub);
    const flag = noticeFlag(dto.kind, dto.fromDay, dto.toDay, today, await this.holidays(new Date(today), new Date(dto.toDay > today ? dto.toDay : today)));
    const row = await this.prisma.attendanceRequest.create({
      data: { userId: req.auth.sub, kind: dto.kind, fromDay: new Date(dto.fromDay), toDay: new Date(dto.toDay), half: dto.half ?? null, hours: dto.kind === 'OVERTIME' ? dto.hours! : null, reason: dto.reason, flag },
    });
    const head = seats.length ? (await this.prisma.position.findUnique({ where: { code: seats[0]! }, select: { reportsTo: true } }))?.reportsTo : null;
    if (!head) {
      // The top of the Khối answers to no one inside it: the request stands as filed.
      await this.prisma.attendanceRequest.update({ where: { id: row.id }, data: { status: 'APPROVED', decidedAt: new Date() } });
      return { id: row.id, status: 'APPROVED' };
    }
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: req.auth.sub }, select: { fullName: true } });
    try {
      const approval = await this.approvals.submit({
        ruleCode: ATTENDANCE_RULE, docRef: `CC-${row.id.slice(0, 8)}`, title: `${KIND_LABEL[dto.kind]} ${this.span(row)} · ${user.fullName}${flag ? ` · ${flag}` : ''}`, amount: 0,
        link: '/cham-cong', createdById: req.auth.sub, preparerPosition: seats[0], payload: { requestId: row.id },
      });
      await this.prisma.attendanceRequest.update({ where: { id: row.id }, data: { requestId: approval.id } });
    } catch (e) {
      await this.prisma.attendanceRequest.delete({ where: { id: row.id } });
      throw e;
    }
    return { id: row.id, status: 'PENDING' };
  }

  /** «Đơn từ» of the Khối's HCNS app (CC03–CC10): every request filed in a month, for HR and payroll. */
  @Get('requests')
  async requests(@Query('month') month: string | undefined, @Req() req: AuthedRequest) {
    if (!can(req.auth, 'ops.payroll', 'ops.payroll.view', 'ops.staff', 'ops.staff.view')) throw new ForbiddenException('Bạn không xem được đơn từ của nhân sự.');
    const m = /^\d{4}-\d{2}$/.test(month ?? '') ? month! : vnDay(new Date()).slice(0, 7);
    const first = new Date(`${m}-01`), last = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0));
    const rows = await this.catchUp(await this.prisma.attendanceRequest.findMany({ where: { fromDay: { lte: last }, toDay: { gte: first } }, orderBy: [{ fromDay: 'desc' }, { createdAt: 'desc' }] }));
    const users = await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.userId))] } }, select: { id: true, fullName: true, employeeCode: true } });
    const who = new Map(users.map((u) => [u.id, u]));
    // «Người đang xử lý»: the seat of the step waiting, with whoever holds it today.
    const pending = await this.prisma.approvalRequest.findMany({ where: { id: { in: rows.filter((r) => r.status === 'PENDING' && r.requestId).map((r) => r.requestId!) } }, select: { id: true, currentStep: true, steps: { select: { order: true, positionCode: true } } } });
    const seatOf = new Map(pending.map((a) => [a.id, a.steps.find((x) => x.order === a.currentStep)?.positionCode ?? null]));
    const now = new Date();
    const seats = await this.prisma.position.findMany({ where: { code: { in: [...seatOf.values()].filter((x): x is string => !!x) } }, select: { code: true, title: true, holders: { where: { startsOn: { lte: now }, OR: [{ endsOn: null }, { endsOn: { gte: now } }] }, select: { user: { select: { fullName: true } } } } } });
    const handler = new Map(seats.map((p) => [p.code, `${p.holders.map((h) => h.user.fullName).join(', ') || 'Chưa có người giữ'} (${p.title})`]));
    return {
      month: m,
      rows: rows.map((r) => ({
        id: r.id, code: `CC-${r.id.slice(0, 8)}`, userId: r.userId, name: who.get(r.userId)?.fullName ?? '', employeeCode: who.get(r.userId)?.employeeCode ?? '',
        kind: r.kind, fromDay: day(r.fromDay), toDay: day(r.toDay), half: r.half, hours: r.hours === null ? null : Number(r.hours),
        reason: r.reason, flag: r.flag, status: r.status, requestId: r.requestId, createdAt: r.createdAt,
        handler: r.status === 'PENDING' && r.requestId ? handler.get(seatOf.get(r.requestId) ?? '') ?? '' : '',
      })),
    };
  }

  /** The person takes a request back: a pending one leaves the approvals box; an approved one is undone while the month is open. */
  @Post('requests/:id/cancel')
  @HttpCode(200)
  async cancel(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const [row] = await this.catchUp([await this.prisma.attendanceRequest.findUnique({ where: { id } })].filter((x): x is AttendanceRequest => !!x));
    if (!row || row.userId !== req.auth.sub) throw new NotFoundException('Không tìm thấy đơn.');
    if (row.status !== 'PENDING' && row.status !== 'APPROVED') throw new ConflictException('Đơn đã kết thúc.');
    for (const month of new Set([day(row.fromDay)!.slice(0, 7), day(row.toDay)!.slice(0, 7)])) {
      const period = await this.prisma.payPeriod.findUnique({ where: { month }, select: { status: true } });
      if (period && (CLOSED as readonly string[]).includes(period.status)) throw new ConflictException('Tháng đã chốt công, không rút được.');
    }
    if (row.status === 'PENDING' && row.requestId) await this.approvals.cancel(row.requestId, req.auth.sub);
    await this.prisma.attendanceRequest.update({ where: { id }, data: { status: 'CANCELLED', decidedAt: new Date() } });
    return { ok: true };
  }

  @Get('places')
  async places(@Req() req: AuthedRequest) {
    return { canEdit: can(req.auth, 'ops.payroll'), places: await this.prisma.attendancePlace.findMany({ orderBy: { name: 'asc' } }) };
  }

  @Post('places')
  @Need('ops.payroll')
  addPlace(@Body(body(PlaceDto)) dto: PlaceDto) {
    return this.prisma.attendancePlace.create({ data: dto });
  }

  @Patch('places/:id')
  @Need('ops.payroll')
  async editPlace(@Param('id', ParseUUIDPipe) id: string, @Body(body(PlaceDto)) dto: PlaceDto) {
    if (!(await this.prisma.attendancePlace.findUnique({ where: { id } }))) throw new NotFoundException('Không tìm thấy địa điểm.');
    await this.prisma.attendancePlace.update({ where: { id }, data: dto });
    return { ok: true };
  }

  private span(r: Pick<AttendanceRequest, 'fromDay' | 'toDay' | 'half' | 'hours' | 'kind'>) {
    const vn = (d: Date) => day(d)!.split('-').reverse().join('/');
    const days = r.fromDay.getTime() === r.toDay.getTime() ? vn(r.fromDay) : `${vn(r.fromDay)}–${vn(r.toDay)}`;
    return `${days}${r.half ? (r.half === 'AM' ? ' (sáng)' : ' (chiều)') : ''}${r.kind === 'OVERTIME' ? ` (${Number(r.hours)} giờ)` : ''}`;
  }

  /** NQ-01 Điều 3: grades N3–N5, registered before the day, one day in a Monday-to-Sunday week. */
  private async checkRemote(userId: string, on: string, today: string) {
    const profile = await this.prisma.payProfile.findUnique({ where: { userId }, select: { grade: true } });
    if (!profile || !REMOTE_GRADES.includes(profile.grade)) throw new ConflictException('Làm việc từ xa áp dụng cho ngạch N3–N5.');
    if (on <= today) throw new ConflictException('Làm việc từ xa phải đăng ký trước ngày làm.');
    const d = new Date(`${on}T00:00:00Z`);
    const monday = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86_400_000);
    const sunday = new Date(monday.getTime() + 6 * 86_400_000);
    const taken = await this.prisma.attendanceRequest.findFirst({ where: { userId, kind: 'REMOTE', status: { in: ['PENDING', 'APPROVED'] }, fromDay: { gte: monday, lte: sunday } } });
    if (taken) throw new ConflictException(`Tuần này bạn đã đăng ký làm từ xa ngày ${day(taken.fromDay)!.split('-').reverse().join('/')}.`);
  }

  async holidays(from: Date, until: Date) {
    return new Set((await this.prisma.holiday.findMany({ where: { day: { gte: from, lte: until } }, select: { day: true } })).map((h) => day(h.day)!));
  }

  /** A rejection or a withdrawal on the approvals screen reaches the request when it is next read. */
  private async catchUp(rows: AttendanceRequest[]) {
    const moved = await lapsed(this.prisma, rows.filter((r) => r.status === 'PENDING').map((r) => r.requestId));
    for (const r of rows) {
      const to = r.requestId ? moved.get(r.requestId) : undefined;
      if (!to) continue;
      r.status = to === 'REJECTED' ? 'REJECTED' : 'CANCELLED';
      await this.prisma.attendanceRequest.update({ where: { id: r.id }, data: { status: r.status, decidedAt: new Date() } });
    }
    return rows;
  }
}
