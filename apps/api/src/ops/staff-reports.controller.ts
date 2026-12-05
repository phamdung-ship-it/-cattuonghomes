import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsIn, IsString, IsUUID, Length } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import type { PrismaClient, StaffReport, StaffReportKind, SuccessionReadiness } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { daysBetween } from '../schedule/plan';
import { verdictOf } from './competency';
import { KEY_LEVELS, lastStaffPeriod, READINESS_LABEL, staffDue, staffFigures, staffRange } from './staff-reports';

const KINDS: StaffReportKind[] = ['MONTH', 'QUARTER', 'YEAR'];
const READINESS: SuccessionReadiness[] = ['NOW', 'ONE_YEAR', 'TWO_YEARS'];
/** Phụ lục F: ADM-01 makes BC-M-04, BC-Q-05 and BC-Y-03 for BOD-01. */
export const STAFF_REPORT_APPROVER = 'HOME-ADM-01';
const VIEW = ['ops.staff', 'ops.bsc', 'ops.payroll.view'] as const;
/** A report still not sent this many days past its due day goes up to BOD-01. */
const ESCALATE_DAYS = 3;

class CreateDto {
  @IsIn(KINDS) kind!: StaffReportKind;
  @IsString() @Length(4, 7) period!: string;
}
class NoteDto {
  @Transform(lines) @IsString() @Length(0, 5000) note!: string;
}
class CandidateDto {
  @IsString() @Length(2, 40) positionCode!: string;
  @IsUUID() userId!: string;
  @IsIn(READINESS) readiness!: SuccessionReadiness;
  @Transform(lines) @IsString() @Length(0, 1000) note!: string;
}

const label = (kind: StaffReportKind, period: string) =>
  kind === 'MONTH' ? `tháng ${period.slice(5)}/${period.slice(0, 4)}` : kind === 'QUARTER' ? `quý ${period.slice(6)} năm tài chính ${period.slice(0, 4)}` : `năng lực và kế nhiệm năm ${period}`;

/** BC-M-04, BC-Q-05, BC-Y-03: drafted from the staff books, ADM-01 adds the comment and sends it to BOD-01. */
@Controller('ops/staff-reports')
export class StaffReportsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  @Get()
  @Need(...VIEW, 'ops.staff.view', 'ops.bsc.view')
  async list(@Query('kind') k: string | undefined, @Req() req: AuthedRequest) {
    const kind: StaffReportKind = KINDS.includes(k as StaffReportKind) ? (k as StaffReportKind) : 'MONTH';
    const today = vnDay(new Date());
    const rows = await this.prisma.staffReport.findMany({ where: { kind }, orderBy: { period: 'desc' }, take: 36 });
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.approvedById).filter((x): x is string => !!x) } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    const last = lastStaffPeriod(kind, today);
    return {
      kind, last, lastMissing: !rows.some((r) => r.period === last), canApprove: this.approver(req), canEdit: can(req.auth, 'ops.staff'),
      rows: rows.map((r) => ({ id: r.id, period: r.period, dueOn: staffDue(kind, r.period), late: !r.approvedAt && today > staffDue(kind, r.period), approvedAt: r.approvedAt, approvedBy: r.approvedById ? people.get(r.approvedById) ?? '' : null })),
    };
  }

  @Get(':id')
  @Need(...VIEW, 'ops.staff.view', 'ops.bsc.view')
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const r = await this.find(id);
    const by = r.approvedById ? (await this.prisma.user.findUnique({ where: { id: r.approvedById }, select: { fullName: true } }))?.fullName ?? '' : null;
    // The period before, for the «Thay đổi» column: its stored report when there is one, else counted from the books.
    const prevPeriod = lastStaffPeriod(r.kind, staffRange(r.kind, r.period)[0]);
    const prior = await this.prisma.staffReport.findUnique({ where: { kind_period: { kind: r.kind, period: prevPeriod } }, select: { figures: true } });
    const before = prior?.figures ?? (await staffFigures(this.prisma, r.kind, prevPeriod));
    return { ...r, dueOn: staffDue(r.kind, r.period), approvedBy: by, canApprove: this.approver(req), canEdit: can(req.auth, 'ops.staff'), prevPeriod, before };
  }

  @Post()
  @Need('ops.staff')
  async create(@Body(body(CreateDto)) dto: CreateDto) {
    const [from, to] = staffRange(dto.kind, dto.period);
    const today = vnDay(new Date());
    // The year's report is written during the review round in February–March, before its fiscal year ends.
    if (dto.kind === 'YEAR' ? today < `${dto.period}-02-01` : to >= today) throw new ConflictException('Kỳ chưa kết thúc.');
    if (from > today) throw new BadRequestException('Kỳ chưa bắt đầu.');
    return draftStaffReport(this.prisma, dto.kind, dto.period);
  }

  @Post(':id/refresh')
  @Need('ops.staff')
  async refresh(@Param('id', ParseUUIDPipe) id: string) {
    const r = await this.open(id);
    return this.prisma.staffReport.update({ where: { id }, data: { figures: await staffFigures(this.prisma, r.kind, r.period) } });
  }

  @Patch(':id')
  @Need('ops.staff')
  async note(@Param('id', ParseUUIDPipe) id: string, @Body(body(NoteDto)) dto: NoteDto) {
    await this.open(id);
    return this.prisma.staffReport.update({ where: { id }, data: { note: dto.note } });
  }

  /** Figures taken again when sent, so BOD-01 reads the books of that day and they stay as sent. */
  @Post(':id/approve')
  @Need('ops.staff')
  async approve(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    if (!this.approver(req)) throw new ForbiddenException('Trưởng phòng Hành chính – Tổng hợp duyệt và gửi báo cáo.');
    const r = await this.open(id);
    const saved = await this.prisma.staffReport.update({ where: { id }, data: { figures: await staffFigures(this.prisma, r.kind, r.period), approvedAt: new Date(), approvedById: req.auth.sub } });
    await this.notifications.notify(await this.notifications.holdersOf('HOME-BOD-01'), { title: `Báo cáo nhân sự ${label(r.kind, r.period)}`, body: 'Trưởng phòng Hành chính – Tổng hợp đã gửi', link: `/bao-cao-nhan-su?id=${id}` });
    return saved;
  }

  @Post(':id/reopen')
  @Need('ops.staff')
  async reopen(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    if (!this.approver(req)) throw new ForbiddenException('Chỉ Trưởng phòng Hành chính – Tổng hợp mở lại báo cáo đã gửi.');
    const r = await this.find(id);
    if (!r.approvedAt) throw new ConflictException('Báo cáo chưa gửi.');
    return this.prisma.staffReport.update({ where: { id }, data: { approvedAt: null, approvedById: null } });
  }

  private approver(req: AuthedRequest) {
    return !!req.auth.admin || (req.auth.positions ?? []).includes(STAFF_REPORT_APPROVER);
  }

  private async open(id: string): Promise<StaffReport> {
    const r = await this.find(id);
    if (r.approvedAt) throw new ConflictException('Báo cáo đã gửi; mở lại trước khi sửa.');
    return r;
  }

  private async find(id: string) {
    const r = await this.prisma.staffReport.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Không tìm thấy báo cáo.');
    return r;
  }
}

/** QT-NS-03 step 5 and QT-NS-05 step 5: candidates for the key seats, kept by ADM-01, read by BOD-01. */
@Controller('ops/succession')
export class SuccessionController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @Need('ops.rating', 'ops.bsc', 'ops.bsc.view')
  async list(@Req() req: AuthedRequest) {
    const [seats, rows, holders, reviews, goals] = await Promise.all([
      this.prisma.position.findMany({ where: { active: true, unit: { inBlock: true }, level: { in: KEY_LEVELS } }, orderBy: { sortOrder: 'asc' }, select: { code: true, title: true } }),
      this.prisma.successionCandidate.findMany({ orderBy: [{ readiness: 'asc' }, { createdAt: 'asc' }] }),
      this.prisma.positionHolder.findMany({ where: { projectCode: null, endsOn: null }, select: { positionCode: true, userId: true, position: { select: { title: true } } } }),
      this.prisma.competencyReview.findMany({ where: { score: { not: null } }, orderBy: { year: 'desc' }, select: { userId: true, year: true, score: true } }),
      this.prisma.idpGoal.findMany({ select: { userId: true, doneOn: true } }),
    ]);
    const users = await this.prisma.user.findMany({ where: { id: { in: [...new Set([...rows.map((r) => r.userId), ...holders.map((h) => h.userId)])] } }, select: { id: true, fullName: true } });
    const name = new Map(users.map((u) => [u.id, u.fullName]));
    const latest = new Map<string, { year: number; score: number }>();
    for (const r of reviews) if (!latest.has(r.userId)) latest.set(r.userId, { year: r.year, score: Number(r.score) });
    const seatOf = new Map(holders.map((h) => [h.userId, h.position.title]));
    return {
      canEdit: can(req.auth, 'ops.rating'),
      readiness: READINESS.map((v) => ({ value: v, label: READINESS_LABEL[v] })),
      people: (await this.prisma.user.findMany({ where: { status: 'ACTIVE', holdings: { some: { endsOn: null, projectCode: null } } }, orderBy: { fullName: 'asc' }, select: { id: true, fullName: true } })).map((u) => ({ value: u.id, label: `${u.fullName} · ${seatOf.get(u.id) ?? ''}` })),
      seats: seats.map((s) => {
        const mine = rows.filter((r) => r.positionCode === s.code);
        return {
          code: s.code, title: s.title, holder: holders.filter((h) => h.positionCode === s.code).map((h) => name.get(h.userId) ?? '').join(', '),
          candidates: mine.map((r) => {
            const c = latest.get(r.userId);
            const own = goals.filter((g) => g.userId === r.userId);
            return {
              id: r.id, userId: r.userId, name: name.get(r.userId) ?? '', seat: seatOf.get(r.userId) ?? '', readiness: r.readiness, readinessLabel: READINESS_LABEL[r.readiness], note: r.note,
              score: c?.score ?? null, scoreYear: c?.year ?? null, verdict: verdictOf(c?.score ?? null)?.label ?? null, idp: own.length ? `${own.filter((g) => g.doneOn).length}/${own.length}` : null,
              gone: !seatOf.has(r.userId),
            };
          }),
        };
      }),
    };
  }

  @Put()
  @Need('ops.rating')
  async save(@Body(body(CandidateDto)) dto: CandidateDto, @Req() req: AuthedRequest) {
    const seat = await this.prisma.position.findUnique({ where: { code: dto.positionCode }, select: { level: true } });
    if (!seat || !KEY_LEVELS.includes(seat.level)) throw new BadRequestException('Chỉ lập kế nhiệm cho Giám đốc Khối và trưởng bộ phận.');
    if (await this.prisma.positionHolder.findFirst({ where: { positionCode: dto.positionCode, userId: dto.userId, endsOn: null } })) throw new ConflictException('Người này đang giữ chính vị trí đó.');
    const data = { readiness: dto.readiness, note: dto.note };
    return this.prisma.successionCandidate.upsert({ where: { positionCode_userId: { positionCode: dto.positionCode, userId: dto.userId } }, create: { ...dto, createdById: req.auth.sub }, update: data });
  }

  @Delete(':id')
  @Need('ops.rating')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.successionCandidate.deleteMany({ where: { id } });
    return { ok: true };
  }
}

/** The draft of a period, made once; the cron makes it on the 1st (on 1 March for the year's) so ADM-01 starts from figures. */
export async function draftStaffReport(prisma: PrismaClient, kind: StaffReportKind, period: string) {
  const cur = await prisma.staffReport.findUnique({ where: { kind_period: { kind, period } } });
  if (cur) return cur;
  const figures = await staffFigures(prisma, kind, period);
  return prisma.staffReport.upsert({ where: { kind_period: { kind, period } }, create: { kind, period, figures }, update: {} });
}

/** Drafts last period's reports when it ends, reminds ADM-01 from the due day, BOD-01 three days after; each bell once. */
export async function staffReportReminders(db: PrismaClient, notifications: NotificationsService, now: Date): Promise<number> {
  const today = vnDay(now);
  let sent = 0;
  const once = async (key: string, seats: string[], msg: { title: string; body?: string; link: string }) => {
    const people = [...new Set((await Promise.all(seats.map((s) => notifications.holdersOf(s, now)))).flat())];
    if (!people.length) return;
    if (!(await db.reminderLog.createMany({ data: [{ key }], skipDuplicates: true })).count) return;
    await notifications.notify(people, msg);
    sent++;
  };
  const plan: [StaffReportKind, boolean][] = [
    ['MONTH', true],
    ['QUARTER', ['01', '04', '07', '10'].includes(today.slice(5, 7))],
    ['YEAR', today.slice(5, 7) === '03'],
  ];
  for (const [kind, due] of plan) {
    if (!due) continue;
    const period = lastStaffPeriod(kind, today);
    const r = await draftStaffReport(db, kind, period);
    if (r.approvedAt) continue;
    const link = `/bao-cao-nhan-su?id=${r.id}`;
    const what = label(kind, period);
    const dueOn = staffDue(kind, period);
    await once(`staff-report-draft:${kind}:${period}`, ['HOME-ADM-01', 'HOME-ADM-03'], { title: `Đã lập nháp báo cáo nhân sự ${what}`, body: `Hạn gửi ${dueOn.split('-').reverse().join('/')}`, link });
    if (today >= dueOn) await once(`staff-report-due:${kind}:${period}`, ['HOME-ADM-01'], { title: `Đến hạn gửi báo cáo nhân sự ${what}`, link });
    if (daysBetween(dueOn, today) >= ESCALATE_DAYS) await once(`staff-report-late:${kind}:${period}`, ['HOME-BOD-01'], { title: `Báo cáo nhân sự ${what} quá hạn ${daysBetween(dueOn, today)} ngày`, link });
  }
  return sent;
}
