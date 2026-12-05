import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { vnDay } from '../positions/positions';
import { can } from '@home/auth';
import { body, trim, lines } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsNumberString, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import type { KpiCycle, KpiDirection, KpiGrade, KpiLevel, Perspective } from '../generated/prisma/client';
import { DocumentReader } from '../intake/reader';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { KpiService, UNRATED } from './kpi.service';
import { announceOpen } from './kpi-work';
import { METRICS, isMetric } from './metrics';
import { GRADES, excellentCap, gradeOf, p3RateOf, scoreOf } from './scoring';

const RULE = 'KPI_RATING';
const COMPLAINT_DAYS = 5;
const LEVELS: KpiLevel[] = ['BLOCK', 'DEPARTMENT', 'POSITION'];
const PERSPECTIVES: Perspective[] = ['FINANCE', 'CUSTOMER', 'PROCESS', 'LEARNING'];
const DIRECTIONS: KpiDirection[] = ['UP', 'DOWN'];
const GRADE_LABEL: Record<KpiGrade, string> = { EXCELLENT: 'Xuất sắc', GOOD: 'Đạt tốt', MEETS: 'Đạt', IMPROVE: 'Cần cải thiện', FAIL: 'Không đạt' };

class KpiFields {
  @IsOptional() @IsIn(PERSPECTIVES) perspective?: Perspective;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 300) name?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 30) unit?: string;
  @IsOptional() @IsIn(DIRECTIONS) direction?: KpiDirection;
  @IsOptional() @IsNumberString() target?: string;
  @IsOptional() @IsNumberString() weight?: string;
  @IsOptional() @IsString() metric?: string | null;
  @IsOptional() @IsBoolean() qualitative?: boolean;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
}

class CreateKpi extends KpiFields {
  @IsInt() @Min(2020) @Max(2100) year!: number;
  @IsIn(LEVELS) level!: KpiLevel;
  @IsOptional() @IsString() departmentCode?: string;
  @IsOptional() @IsString() positionCode?: string;
  @IsIn(PERSPECTIVES) declare perspective: Perspective;
  @Transform(trim) @IsString() @Length(1, 300) declare name: string;
  @IsNumberString() declare target: string;
  @IsNumberString() declare weight: string;
}

class CopyYear {
  @IsInt() @Min(2020) @Max(2100) from!: number;
  @IsInt() @Min(2020) @Max(2100) to!: number;
}

class CreateCycle {
  @IsInt() @Min(2020) @Max(2100) year!: number;
  @IsInt() @Min(1) @Max(4) quarter!: number;
}

class Reading {
  @IsOptional() @IsNumberString() actual?: string | null;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) evidence?: string;
}

class Grade {
  @IsIn(GRADES) grade!: KpiGrade;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
}

class Summary {
  @Transform(lines) @IsString() @Length(0, 5000) causes!: string;
  @Transform(lines) @IsString() @Length(0, 5000) lessons!: string;
}

class Complaint {
  @Transform(lines) @IsString() @Length(1, 2000) text!: string;
}

class Answer {
  @Transform(lines) @IsString() @Length(1, 2000) answer!: string;
  @IsOptional() @IsIn(GRADES) grade?: KpiGrade;
}

/** Fiscal quarters: the year runs from 1 April (Quy chế tài chính Điều 7), so Q4 ends on 31 March of the next year. */
const quarterRange = (year: number, q: number) => ({
  startsOn: new Date(Date.UTC(year, 3 * q, 1)),
  endsOn: new Date(Date.UTC(year, 3 * q + 3, 0)),
});

/**
 * OP-03 / QT-NS-03: KPI sets per year and the quarter that turns their readings into grades.
 * Everyone signed in reads the sets and the published grades (Phụ lục B: «công bố xếp loại minh
 * bạch»); the P3 rate is shown only to the person and to those who run the evaluation.
 */
@Controller('ops')
export class KpiController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(KpiService) private readonly kpis: KpiService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(DocumentReader) private readonly reader: DocumentReader,
  ) {
    approvals.onApproved(RULE, (r) => this.publish((r.payload as { cycle: string }).cycle));
  }

  @Get('kpis')
  @UseGuards(AccessTokenGuard)
  async list(@Query('year') year?: string) {
    const years = (await this.prisma.kpi.groupBy({ by: ['year'], orderBy: { year: 'asc' } })).map((r) => r.year);
    const now = Number(vnDay(new Date()).slice(0, 4));
    // The running year first; a next year's set already drafted does not hide it.
    const y = Number(year) || (years.includes(now) ? now : years.at(-1)) || now;
    const [kpis, seats, departments] = await Promise.all([
      this.prisma.kpi.findMany({ where: { year: y }, orderBy: [{ level: 'asc' }, { departmentCode: 'asc' }, { positionCode: 'asc' }, { sortOrder: 'asc' }] }),
      this.kpis.seats(),
      this.prisma.department.findMany({ where: { active: true }, orderBy: { sortOrder: 'asc' }, select: { code: true, name: true } }),
    ]);
    const metrics = Object.fromEntries(Object.entries(METRICS).map(([k, m]) => [k, { label: m.label, unit: m.unit, direction: m.direction }]));
    return { year: y, years, kpis, seats, departments, metrics };
  }

  @Post('kpis')
  @Need('ops.bsc')
  async create(@Body(body(CreateKpi)) dto: CreateKpi) {
    const data = await this.clean(dto);
    if (dto.level === 'POSITION') {
      const seat = await this.prisma.position.findUnique({ where: { code: dto.positionCode ?? '' } });
      if (!seat) throw new BadRequestException('Chọn vị trí của KPI.');
      data.departmentCode = seat.department;
    } else if (dto.level === 'DEPARTMENT') {
      if (!(await this.prisma.department.findUnique({ where: { code: dto.departmentCode ?? '' } }))) throw new BadRequestException('Chọn phòng của KPI.');
      data.positionCode = null;
    } else {
      data.departmentCode = null;
      data.positionCode = null;
    }
    const last = await this.prisma.kpi.aggregate({ where: { year: dto.year, level: dto.level, departmentCode: data.departmentCode ?? null, positionCode: data.positionCode ?? null }, _max: { sortOrder: true } });
    return this.prisma.kpi.create({ data: { ...data, year: dto.year, level: dto.level, perspective: dto.perspective, name: dto.name, target: dto.target, weight: dto.weight, sortOrder: (last._max.sortOrder ?? 0) + 1 } });
  }

  @Patch('kpis/:id')
  @Need('ops.bsc')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(KpiFields)) dto: KpiFields) {
    if (!(await this.prisma.kpi.findUnique({ where: { id } }))) throw new NotFoundException('Không tìm thấy KPI.');
    return this.prisma.kpi.update({ where: { id }, data: await this.clean(dto) });
  }

  @Delete('kpis/:id')
  @Need('ops.bsc')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    if (await this.prisma.kpiReading.count({ where: { kpiId: id, OR: [{ actual: { not: null } }, { evidence: { not: '' } }] } })) {
      throw new ConflictException('KPI này đã có số liệu trong một quý nên không xoá được. Đặt trọng số 0 nếu không dùng nữa.');
    }
    await this.prisma.kpi.deleteMany({ where: { id } });
    return { ok: true };
  }

  /** The next year starts from this year's set (QC-06 Điều 2: the set is reviewed, not rebuilt, each December). */
  @Post('kpis/copy')
  @Need('ops.bsc')
  async copy(@Body(body(CopyYear)) dto: CopyYear) {
    if (await this.prisma.kpi.count({ where: { year: dto.to } })) throw new ConflictException(`Năm ${dto.to} đã có bộ KPI.`);
    const rows = await this.prisma.kpi.findMany({ where: { year: dto.from } });
    if (!rows.length) throw new BadRequestException(`Năm ${dto.from} chưa có KPI để sao chép.`);
    await this.prisma.kpi.createMany({ data: rows.map(({ id: _id, createdAt: _c, updatedAt: _u, ...k }) => ({ ...k, year: dto.to })) });
    return { copied: rows.length };
  }

  @Get('cycles')
  @UseGuards(AccessTokenGuard)
  cycles() {
    return this.prisma.kpiCycle.findMany({ orderBy: [{ year: 'desc' }, { quarter: 'desc' }] });
  }

  @Post('cycles')
  @Need('ops.bsc')
  async open(@Body(body(CreateCycle)) dto: CreateCycle) {
    const code = `${dto.year}-Q${dto.quarter}`;
    if (await this.prisma.kpiCycle.findUnique({ where: { code } })) throw new ConflictException(`Quý ${dto.quarter}/${dto.year} đã mở.`);
    // L17: a Khối may run on year objectives alone, with no KPI set.
    const [kpis, objectives] = await Promise.all([this.prisma.kpi.count({ where: { year: dto.year } }), this.prisma.objective.count({ where: { year: dto.year } })]);
    if (!kpis && !objectives) throw new BadRequestException(`Năm ${dto.year} chưa có mục tiêu năm hay bộ KPI. Lập mục tiêu năm theo 4 mặt trận BSC trước.`);
    const cycle = await this.prisma.kpiCycle.create({ data: { code, year: dto.year, quarter: dto.quarter, ...quarterRange(dto.year, dto.quarter) } });
    await this.kpis.refresh(cycle);
    await announceOpen(this.prisma, this.notifications, code);
    return cycle;
  }

  @Get('cycles/:code')
  @UseGuards(AccessTokenGuard)
  async detail(@Param('code') code: string, @Req() req: AuthedRequest) {
    const cycle = await this.reopenIfRejected(await this.cycle(code));
    await this.kpis.ensureReadings(cycle);
    const [kpis, readings, seats, ratings, holders, objectives] = await Promise.all([
      this.prisma.kpi.findMany({ where: { year: cycle.year }, orderBy: [{ level: 'asc' }, { sortOrder: 'asc' }] }),
      this.prisma.kpiReading.findMany({ where: { cycleCode: code } }),
      this.kpis.seats(),
      this.prisma.kpiRating.findMany({ where: { cycleCode: code } }),
      this.kpis.holders(),
      this.prisma.objective.findMany({ where: { year: cycle.year }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] }),
    ]);
    const request = cycle.requestId ? await this.prisma.approvalRequest.findUnique({ where: { id: cycle.requestId }, select: { status: true, steps: { where: { status: 'REJECTED' }, select: { note: true } } } }) : null;
    const runs = can(req.auth, 'ops.bsc', 'ops.rating');
    const files = await this.prisma.storedFile.findMany({ where: { ownerType: 'kpi-reading', ownerId: { in: readings.map((r) => r.id) }, deletedAt: null }, select: { id: true, ownerId: true, name: true, mime: true } });
    const scores = this.kpis.scores(kpis, readings, seats);
    // Up to five earlier quarters, scored the same way, so the screen can show the direction of each score.
    const earlier = (await this.prisma.kpiCycle.findMany({ where: { OR: [{ year: { lt: cycle.year } }, { year: cycle.year, quarter: { lt: cycle.quarter } }] }, orderBy: [{ year: 'desc' }, { quarter: 'desc' }], take: 5 })).reverse();
    const [pastKpis, pastReadings] = earlier.length
      ? await Promise.all([this.prisma.kpi.findMany({ where: { year: { in: [...new Set(earlier.map((c) => c.year))] } } }), this.prisma.kpiReading.findMany({ where: { cycleCode: { in: earlier.map((c) => c.code) } } })])
      : [[], []];
    const history = [
      ...earlier.map((c) => ({ c, s: this.kpis.scores(pastKpis.filter((k) => k.year === c.year), pastReadings.filter((r) => r.cycleCode === c.code), seats) })),
      { c: cycle, s: scores },
    ].map(({ c, s }) => ({ code: c.code, year: c.year, quarter: c.quarter, block: s.block, departments: s.departments }));
    return {
      cycle,
      rejectedNote: request?.status === 'REJECTED' ? request.steps[0]?.note ?? null : null,
      kpis, objectives,
      readings: readings.map((r) => ({ ...r, files: files.filter((f) => f.ownerId === r.id) })),
      seats: seats.map((s) => ({ ...s, holder: holders.get(s.code) ?? null, rated: !UNRATED.has(s.code) })),
      scores, history,
      ratings: ratings.map((r) => (runs || r.userId === req.auth.sub ? r : { ...r, p3Rate: null })),
      excellentCap: excellentCap(seats.filter((s) => !UNRATED.has(s.code)).length),
      mySeats: req.auth.positions,
      aiReady: this.reader.configured(),
    };
  }

  @Post('cycles/:code/refresh')
  @Need('ops.bsc')
  async refresh(@Param('code') code: string) {
    const cycle = await this.cycle(code);
    if (cycle.status !== 'OPEN' && cycle.status !== 'SCORING') throw new ConflictException('Quý đã sang hiệu chuẩn, số liệu đã chốt.');
    return { refreshed: await this.kpis.refresh(cycle) };
  }

  /** QT-NS-03 step 1: the system freezes the figures; superiors then score qualitative KPIs and propose grades. */
  @Post('cycles/:code/close')
  @Need('ops.bsc')
  async close(@Param('code') code: string) {
    const cycle = await this.cycle(code);
    if (cycle.status !== 'OPEN') throw new ConflictException('Quý này đã chốt.');
    await this.kpis.refresh(cycle);
    const [seats, holders, kpis, readings] = await Promise.all([this.kpis.seats(), this.kpis.holders(), this.prisma.kpi.findMany({ where: { year: cycle.year } }), this.prisma.kpiReading.findMany({ where: { cycleCode: code } })]);
    const scores = new Map(this.kpis.scores(kpis, readings, seats).seats.map((s) => [s.code, s.score]));
    const rated = seats.filter((s) => !UNRATED.has(s.code));
    await this.prisma.$transaction([
      this.prisma.kpiRating.createMany({ data: rated.map((s) => ({ cycleCode: code, positionCode: s.code, userId: holders.get(s.code)?.id ?? null, score: scores.get(s.code) ?? null })), skipDuplicates: true }),
      this.prisma.kpiCycle.update({ where: { code }, data: { status: 'SCORING' } }),
    ]);
    const superiors = [...new Set(rated.map((s) => s.reportsTo).filter((c): c is string => !!c))];
    const users = [...new Set(superiors.map((c) => holders.get(c)?.id).filter((u): u is string => !!u))];
    await this.notifications.notify(users, { title: `KPI quý ${cycle.quarter}/${cycle.year} đã chốt số`, body: 'Chấm các KPI định tính và đề xuất xếp loại cho người trong phòng.', link: `/danh-gia-quy?cycle=${code}` });
    return { ok: true };
  }

  /** A reading typed by a person: the seat for its own figures, the superior for qualitative ones (QC-06 Điều 3). */
  @Put('cycles/:code/readings/:kpiId')
  @UseGuards(AccessTokenGuard)
  async read(@Param('code') code: string, @Param('kpiId', ParseUUIDPipe) kpiId: string, @Body(body(Reading)) dto: Reading, @Req() req: AuthedRequest) {
    const cycle = await this.cycle(code);
    if (cycle.status !== 'OPEN' && cycle.status !== 'SCORING') throw new ConflictException('Quý đã sang hiệu chuẩn, không sửa số được nữa.');
    const kpi = await this.prisma.kpi.findUnique({ where: { id: kpiId } });
    if (!kpi || kpi.year !== cycle.year) throw new NotFoundException('Không tìm thấy KPI của quý này.');
    if (isMetric(kpi.metric)) throw new ConflictException('Số của KPI này máy tự lấy từ hệ thống, không nhập tay.');
    await this.mayRead(kpi, req);
    const actual = dto.actual === undefined || dto.actual === null || dto.actual === '' ? null : Number(dto.actual);
    const score = scoreOf(kpi.direction, Number(kpi.target), actual);
    const data = { actual, score, evidence: dto.evidence ?? '', auto: false, scoredById: req.auth.sub, scoredAt: new Date() };
    const reading = await this.prisma.kpiReading.upsert({ where: { kpiId_cycleCode: { kpiId, cycleCode: code } }, create: { kpiId, cycleCode: code, ...data }, update: data });
    if (cycle.status === 'SCORING') await this.rescore(cycle);
    return reading;
  }

  @Post('cycles/:code/ratings/:seat/propose')
  @UseGuards(AccessTokenGuard)
  async propose(@Param('code') code: string, @Param('seat') seat: string, @Body(body(Grade)) dto: Grade, @Req() req: AuthedRequest) {
    const cycle = await this.cycle(code);
    if (cycle.status !== 'SCORING') throw new ConflictException(cycle.status === 'OPEN' ? 'Chốt quý trước rồi mới đề xuất xếp loại.' : 'Quý đã sang hiệu chuẩn, không đề xuất được nữa.');
    const rating = await this.rating(code, seat);
    const position = await this.prisma.position.findUniqueOrThrow({ where: { code: seat } });
    if (!position.reportsTo || !req.auth.positions.includes(position.reportsTo)) throw new ForbiddenException('Chỉ cấp trên trực tiếp của vị trí này đề xuất xếp loại.');
    if (rating.userId === req.auth.sub) throw new ForbiddenException('Không tự đề xuất xếp loại cho mình.');
    const saved = await this.prisma.kpiRating.update({ where: { id: rating.id }, data: { proposed: dto.grade, proposalNote: dto.note ?? '', proposedById: req.auth.sub } });
    // The last proposal hands the quarter to Hành chính, who would otherwise check the page for it.
    if (!rating.proposed && !(await this.prisma.kpiRating.count({ where: { cycleCode: code, proposed: null, positionCode: { notIn: [...UNRATED] } } }))) {
      await this.notifications.notify(await this.notifications.holdersWith('ops.rating'), { title: `Đã đủ đề xuất xếp loại KPI quý ${cycle.quarter}/${cycle.year}`, body: 'Hiệu chuẩn rồi trình Giám đốc Khối duyệt.', link: `/danh-gia-quy?cycle=${code}` });
    }
    return saved;
  }

  /** QT-NS-03 step 3: ADM-01 evens grades out across departments before they go to the Giám đốc Khối. */
  @Post('cycles/:code/ratings/:seat/calibrate')
  @Need('ops.rating')
  async calibrate(@Param('code') code: string, @Param('seat') seat: string, @Body(body(Grade)) dto: Grade) {
    const cycle = await this.reopenIfRejected(await this.cycle(code));
    if (cycle.status !== 'SCORING' && cycle.status !== 'CALIBRATING') throw new ConflictException('Quý này không ở bước hiệu chuẩn.');
    const rating = await this.rating(code, seat);
    if (!rating.proposed) throw new ConflictException('Cấp trên chưa đề xuất xếp loại cho vị trí này.');
    await this.prisma.kpiCycle.update({ where: { code }, data: { status: 'CALIBRATING' } });
    return this.prisma.kpiRating.update({ where: { id: rating.id }, data: { calibrated: dto.grade } });
  }

  @Post('cycles/:code/submit')
  @Need('ops.rating')
  async submit(@Param('code') code: string, @Req() req: AuthedRequest) {
    const cycle = await this.reopenIfRejected(await this.cycle(code));
    if (cycle.status !== 'SCORING' && cycle.status !== 'CALIBRATING') throw new ConflictException('Quý này không ở bước hiệu chuẩn.');
    const ratings = await this.prisma.kpiRating.findMany({ where: { cycleCode: code } });
    const missing = ratings.filter((r) => !r.proposed && !r.calibrated).map((r) => r.positionCode.replace('HOME-', ''));
    if (missing.length) throw new BadRequestException(`Còn ${missing.length} vị trí chưa có đề xuất xếp loại: ${missing.join(', ')}.`);
    const top = ratings.filter((r) => (r.calibrated ?? r.proposed) === 'EXCELLENT').length;
    const cap = excellentCap(ratings.length);
    if (top > cap) throw new BadRequestException(`Xuất sắc tối đa 20 % (${cap}/${ratings.length} vị trí); đang có ${top}. Hiệu chuẩn lại trước khi trình.`);
    const request = await this.approvals.submit({
      ruleCode: RULE, docRef: code, title: `Xếp loại KPI quý ${cycle.quarter}/${cycle.year} (${ratings.length} vị trí)`, link: `/danh-gia-quy?cycle=${code}`, amount: 0, createdById: req.auth.sub, payload: { cycle: code },
    });
    await this.prisma.kpiCycle.update({ where: { code }, data: { status: 'SUBMITTED', requestId: request.id } });
    return { ok: true };
  }

  /** BC-Q-01 parts 2 and 4, kept on the quarter and shown on /bsc. */
  @Put('cycles/:code/summary')
  @Need('ops.rating')
  async saveSummary(@Param('code') code: string, @Body(body(Summary)) dto: Summary) {
    await this.cycle(code);
    return this.prisma.kpiCycle.update({ where: { code }, data: { causes: dto.causes, lessons: dto.lessons } });
  }

  /** AI-06: a draft of parts 2 and 4 from the quarter's readings and notes; ADM-01 edits it before saving. */
  @Post('cycles/:code/summary/ai')
  @HttpCode(200)
  @Need('ops.rating')
  async draftSummary(@Param('code') code: string) {
    if (!this.reader.configured()) throw new ConflictException('Chưa cấu hình dịch vụ AI tóm tắt.');
    const cycle = await this.cycle(code);
    const [kpis, readings, seats, ratings, departments] = await Promise.all([
      this.prisma.kpi.findMany({ where: { year: cycle.year, level: { in: ['BLOCK', 'DEPARTMENT'] } } }),
      this.prisma.kpiReading.findMany({ where: { cycleCode: code } }),
      this.kpis.seats(),
      this.prisma.kpiRating.findMany({ where: { cycleCode: code } }),
      this.prisma.department.findMany({ select: { code: true, name: true } }),
    ]);
    const dept = new Map(departments.map((d) => [d.code, d.name]));
    const byKpi = new Map(readings.map((r) => [r.kpiId, r]));
    const rows = kpis.map((k) => ({ k, r: byKpi.get(k.id) })).sort((a, b) => Number(a.r?.score ?? 999) - Number(b.r?.score ?? 999));
    const scores = this.kpis.scores(await this.prisma.kpi.findMany({ where: { year: cycle.year } }), readings, seats);
    const grades = ratings.map((r) => r.calibrated ?? r.proposed ?? gradeOf(r.score === null ? null : Number(r.score))).filter((g): g is KpiGrade => !!g);
    const facts = [
      `Quý ${cycle.quarter} năm tài chính ${cycle.year}. Điểm BSC Khối: ${scores.block ?? 'chưa có'}.`,
      `Điểm phòng: ${Object.entries(scores.departments).filter(([, v]) => v !== null).map(([d, v]) => `${dept.get(d) ?? d} ${v}`).join('; ') || 'chưa có'}.`,
      'Chỉ tiêu (cấp | phòng | tên | chỉ tiêu | thực tế | điểm % | minh chứng, ghi chú), điểm thấp trước:',
      ...rows.map(({ k, r }) => `${k.level === 'BLOCK' ? 'Khối' : 'Phòng'} | ${k.departmentCode ? dept.get(k.departmentCode) ?? k.departmentCode : ''} | ${k.name} | ${k.direction === 'DOWN' ? '≤' : '≥'} ${k.target} ${k.unit} | ${r?.actual ?? 'chưa có'} | ${r?.score ?? '—'} | ${r?.evidence || k.note || ''}`),
      `Xếp loại: ${GRADES.map((g) => `${GRADE_LABEL[g]} ${grades.filter((x) => x === g).length}`).join(', ')}.`,
      ...ratings.filter((r) => r.proposalNote).map((r) => `Nhận xét ${r.positionCode.replace('HOME-', '')}: ${r.proposalNote}`),
    ].join('\n');
    const a = await this.reader.brief({
      job: 'Draft two parts of the quarterly BSC/KPI report (BC-Q-01) for HOME-ADM-01 to edit.',
      facts,
      sections: [
        { key: 'causes', ask: 'part 2: the causes of the biggest variances against target, worst first, each naming the KPI, target and actual; take causes from the evidence notes, and say «chưa rõ nguyên nhân» when no note explains it.' },
        { key: 'lessons', ask: 'part 4: lessons from the quarter and proposed adjustments to next quarter\'s targets or actions, each tied to a KPI above.' },
      ],
    });
    return { causes: a.causes ?? '', lessons: a.lessons ?? '' };
  }

  @Post('cycles/:code/ratings/:seat/complain')
  @UseGuards(AccessTokenGuard)
  async complain(@Param('code') code: string, @Param('seat') seat: string, @Body(body(Complaint)) dto: Complaint, @Req() req: AuthedRequest) {
    const cycle = await this.cycle(code);
    const rating = await this.rating(code, seat);
    if (cycle.status !== 'PUBLISHED' || rating.userId !== req.auth.sub) throw new ForbiddenException('Chỉ người được xếp loại khiếu nại sau khi kết quả công bố.');
    if (rating.complaint) throw new ConflictException('Bạn đã gửi khiếu nại cho quý này.');
    if (Date.now() - cycle.publishedAt!.getTime() > COMPLAINT_DAYS * 86_400_000) throw new ConflictException(`Đã quá ${COMPLAINT_DAYS} ngày kể từ khi công bố.`);
    const saved = await this.prisma.kpiRating.update({ where: { id: rating.id }, data: { complaint: dto.text, complainedAt: new Date() } });
    await this.notifications.notify(await this.notifications.holdersOf('HOME-BOD-01'), { title: `Khiếu nại xếp loại KPI quý ${cycle.quarter}/${cycle.year}`, body: `${seat.replace('HOME-', '')}: ${dto.text.slice(0, 120)}`, link: `/danh-gia-quy?cycle=${code}` });
    return saved;
  }

  /** QC-06 Điều 4: the Giám đốc Khối answers within 10 days and may change the grade. */
  @Post('cycles/:code/ratings/:seat/answer')
  @UseGuards(AccessTokenGuard)
  async answer(@Param('code') code: string, @Param('seat') seat: string, @Body(body(Answer)) dto: Answer, @Req() req: AuthedRequest) {
    if (!req.auth.positions.includes('HOME-BOD-01')) throw new ForbiddenException('Giám đốc Khối trả lời khiếu nại.');
    const rating = await this.rating(code, seat);
    if (!rating.complaint || rating.answer) throw new ConflictException('Không có khiếu nại đang chờ trả lời.');
    const final = dto.grade ?? rating.final!;
    const saved = await this.prisma.kpiRating.update({ where: { id: rating.id }, data: { answer: dto.answer, answeredAt: new Date(), final, p3Rate: p3RateOf(final, rating.score === null ? null : Number(rating.score)) } });
    if (rating.userId) await this.notifications.notify([rating.userId], { title: 'Đã trả lời khiếu nại xếp loại KPI', body: `${GRADE_LABEL[final]}. ${dto.answer.slice(0, 120)}`, link: `/kpi-cua-toi?cycle=${code}` });
    return saved;
  }

  private async publish(code: string) {
    const cycle = await this.cycle(code);
    if (cycle.status !== 'SUBMITTED') throw new ConflictException('Quý này không còn ở bước chờ duyệt xếp loại.');
    const ratings = await this.prisma.kpiRating.findMany({ where: { cycleCode: code } });
    await this.prisma.$transaction([
      ...ratings.map((r) => {
        const final = (r.calibrated ?? r.proposed)!;
        return this.prisma.kpiRating.update({ where: { id: r.id }, data: { final, p3Rate: p3RateOf(final, r.score === null ? null : Number(r.score)) } });
      }),
      this.prisma.kpiCycle.update({ where: { code }, data: { status: 'PUBLISHED', publishedAt: new Date() } }),
    ]);
    for (const r of ratings) {
      if (r.userId) await this.notifications.notify([r.userId], { title: `Kết quả KPI quý ${cycle.quarter}/${cycle.year}: ${GRADE_LABEL[(r.calibrated ?? r.proposed)!]}`, body: `Có thắc mắc thì khiếu nại trong ${COMPLAINT_DAYS} ngày.`, link: `/kpi-cua-toi?cycle=${code}` });
    }
  }

  /** The seat scores follow every hand reading until calibration starts. */
  private async rescore(cycle: KpiCycle) {
    const [seats, kpis, readings] = await Promise.all([this.kpis.seats(), this.prisma.kpi.findMany({ where: { year: cycle.year } }), this.prisma.kpiReading.findMany({ where: { cycleCode: cycle.code } })]);
    for (const s of this.kpis.scores(kpis, readings, seats).seats) {
      await this.prisma.kpiRating.updateMany({ where: { cycleCode: cycle.code, positionCode: s.code }, data: { score: s.score } });
    }
  }

  private async mayRead(kpi: { level: KpiLevel; departmentCode: string | null; positionCode: string | null; qualitative: boolean }, req: AuthedRequest) {
    if (can(req.auth, 'ops.bsc', 'ops.bsc.view')) return;
    const mine = req.auth.positions;
    if (kpi.level === 'DEPARTMENT') {
      const head = await this.prisma.position.findFirst({ where: { department: kpi.departmentCode ?? '', level: 'L2', active: true } });
      if (head && mine.includes(head.code)) return;
      throw new ForbiddenException('Trưởng phòng nhập số KPI của phòng.');
    }
    if (kpi.level === 'POSITION' && kpi.positionCode) {
      const seat = await this.prisma.position.findUnique({ where: { code: kpi.positionCode } });
      if (seat?.reportsTo && mine.includes(seat.reportsTo)) return;
      if (!kpi.qualitative && mine.includes(kpi.positionCode)) return;
      throw new ForbiddenException(kpi.qualitative ? 'KPI định tính do cấp trên trực tiếp chấm.' : 'Chỉ người giữ vị trí hoặc cấp trên nhập số KPI này.');
    }
    throw new ForbiddenException('Số BSC Khối do Hành chính – Tổng hợp nhập.');
  }

  /** A rejected submission comes back for calibration; the engine only calls back on approval. */
  private async reopenIfRejected(cycle: KpiCycle): Promise<KpiCycle> {
    if (cycle.status !== 'SUBMITTED' || !cycle.requestId) return cycle;
    const request = await this.prisma.approvalRequest.findUnique({ where: { id: cycle.requestId }, select: { status: true } });
    return request?.status === 'REJECTED' ? this.prisma.kpiCycle.update({ where: { code: cycle.code }, data: { status: 'CALIBRATING' } }) : cycle;
  }

  private async cycle(code: string) {
    const c = await this.prisma.kpiCycle.findUnique({ where: { code } });
    if (!c) throw new NotFoundException('Không tìm thấy quý đánh giá.');
    return c;
  }

  private async rating(code: string, seat: string) {
    const r = await this.prisma.kpiRating.findUnique({ where: { cycleCode_positionCode: { cycleCode: code, positionCode: seat } } });
    if (!r) throw new NotFoundException('Vị trí này không có xếp loại trong quý.');
    return r;
  }

  private async clean(dto: KpiFields): Promise<Record<string, unknown> & { departmentCode?: string | null; positionCode?: string | null }> {
    const { metric, ...rest } = dto;
    const out: Record<string, unknown> = { ...rest };
    if (metric !== undefined) {
      if (metric && !isMetric(metric)) throw new BadRequestException('Nguồn số liệu không có trong danh sách.');
      out.metric = metric || null;
      if (metric) {
        out.qualitative = false;
        out.unit = METRICS[metric]!.unit;
      }
    }
    return out;
  }
}

