import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseIntPipe, ParseUUIDPipe, Post, Put, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { AuthService } from '../auth/auth.service';
import type { CompetencyRound, IdpMethod } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { competencyScore, verdictOf, type Group } from './competency';

const RUN = 'ops.competency' as const;
export const COMPETENCY_RULE = 'COMPETENCY';
/** Phụ lục A §7.3: a goal runs 3–12 months; six is the default the head can move. */
export const IDP_MONTHS = 6;
const METHODS: IdpMethod[] = ['ON_JOB', 'COACHING', 'COURSE'];
const date = () => IsDateString({ strict: true });

class LevelRow {
  @IsUUID() competencyId!: string;
  @IsOptional() @IsInt() @Min(0) @Max(5) level?: number | null;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) evidence?: string;
}
class LevelsDto {
  @IsArray() @ArrayMaxSize(40) @ValidateNested({ each: true }) @Type(() => LevelRow) rows!: LevelRow[];
  @IsOptional() @IsBoolean() submit?: boolean;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}
class JdDto {
  @Transform(lines) @IsString() @Length(0, 2000) purpose!: string;
  @Transform(lines) @IsString() @Length(0, 5000) duties!: string;
  @Transform(lines) @IsString() @Length(0, 2000) kpis!: string;
  @Transform(lines) @IsString() @Length(0, 2000) requirements!: string;
  @Transform(lines) @IsString() @Length(0, 2000) aiTools!: string;
}
class SpecialistDto {
  @Transform(trim) @IsString() @Length(2, 300) name!: string;
  @IsInt() @Min(1) @Max(5) level!: number;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) evidence?: string;
}
class RoundDto {
  @IsInt() @Min(2026) @Max(2100) year!: number;
  @date() selfDue!: string;
  @date() managerDue!: string;
}
class IdpDto {
  @Transform(trim) @IsString() @Length(2, 300) title!: string;
  @IsOptional() @IsUUID() competencyId?: string | null;
  @IsIn(METHODS) method!: IdpMethod;
  @date() dueOn!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) evidence?: string;
  @IsOptional() @date() doneOn?: string | null;
}

const GROUP_LABEL: Record<Group, string> = { CORE: 'Năng lực cốt lõi', LEAD: 'Năng lực lãnh đạo', PRO: 'Năng lực chuyên môn' };

/**
 * Phụ lục A: the competency framework of the 18 seats with their job descriptions, the yearly review
 * (self, head, calibration, BOD-01 approval) and the development goals that come out of it.
 */
@Controller('competency')
@UseGuards(AccessTokenGuard)
export class CompetencyController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {
    approvals.onApproved(COMPETENCY_RULE, async (r) => this.publish((r.payload as { year: number }).year));
  }

  /** Everyone may read the framework: it is what each seat is measured against. */
  @Get('framework')
  async framework(@Req() req: AuthedRequest) {
    const [positions, competencies, required] = await Promise.all([
      this.prisma.position.findMany({ where: { active: true }, orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }], select: { code: true, title: true, department: true, jd: true } }),
      this.prisma.competency.findMany({ orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] }),
      this.prisma.competencyRequirement.findMany(),
    ]);
    const shared = competencies.filter((c) => !c.positionCode);
    return {
      canEdit: can(req.auth, RUN),
      shared: shared.map((c) => ({ id: c.id, code: c.code, name: c.name, group: c.group, groupLabel: GROUP_LABEL[c.group], definition: c.definition, levels: c.levels })),
      positions: positions.map((p) => ({
        code: p.code, title: p.title, department: p.department, jd: p.jd,
        levels: Object.fromEntries(required.filter((r) => r.positionCode === p.code).map((r) => [r.competencyId, r.level])),
        specialist: competencies.filter((c) => c.positionCode === p.code).map((c) => ({ id: c.id, name: c.name, evidence: c.evidence, level: required.find((r) => r.positionCode === p.code && r.competencyId === c.id)?.level ?? 0 })),
      })),
    };
  }

  @Put('framework/:seat/levels')
  @Need(RUN)
  async setLevels(@Param('seat') seat: string, @Body(body(LevelsDto)) dto: LevelsDto) {
    await this.seat(seat);
    const shared = new Set((await this.prisma.competency.findMany({ where: { positionCode: null }, select: { id: true } })).map((c) => c.id));
    if (dto.rows.some((r) => !shared.has(r.competencyId) || r.level === undefined || r.level === null)) throw new BadRequestException('Chỉ đặt mức cho năng lực cốt lõi và lãnh đạo, từ 0 đến 5.');
    await this.prisma.$transaction(dto.rows.map((r) => this.prisma.competencyRequirement.upsert({
      where: { positionCode_competencyId: { positionCode: seat, competencyId: r.competencyId } }, create: { positionCode: seat, competencyId: r.competencyId, level: r.level! }, update: { level: r.level! },
    })));
    return { ok: true };
  }

  @Put('framework/:seat/jd')
  @Need(RUN)
  async setJd(@Param('seat') seat: string, @Body(body(JdDto)) dto: JdDto) {
    await this.seat(seat);
    await this.prisma.position.update({ where: { code: seat }, data: { jd: { ...dto } } });
    return { ok: true };
  }

  @Post('framework/:seat/specialist')
  @Need(RUN)
  async addSpecialist(@Param('seat') seat: string, @Body(body(SpecialistDto)) dto: SpecialistDto) {
    await this.seat(seat);
    const n = await this.prisma.competency.count({ where: { positionCode: seat } });
    const c = await this.prisma.competency.create({ data: { code: `${seat}.${Date.now().toString(36)}`, name: dto.name, group: 'PRO', positionCode: seat, evidence: dto.evidence ?? '', sortOrder: 100 + n } });
    await this.prisma.competencyRequirement.create({ data: { positionCode: seat, competencyId: c.id, level: dto.level } });
    return { id: c.id };
  }

  @Put('framework/specialist/:id')
  @Need(RUN)
  async editSpecialist(@Param('id', ParseUUIDPipe) id: string, @Body(body(SpecialistDto)) dto: SpecialistDto) {
    const c = await this.prisma.competency.findUnique({ where: { id } });
    if (!c?.positionCode) throw new NotFoundException('Không tìm thấy năng lực chuyên môn.');
    await this.prisma.$transaction([
      this.prisma.competency.update({ where: { id }, data: { name: dto.name, evidence: dto.evidence ?? '' } }),
      this.prisma.competencyRequirement.update({ where: { positionCode_competencyId: { positionCode: c.positionCode, competencyId: id } }, data: { level: dto.level } }),
    ]);
    return { ok: true };
  }

  /** A competency already scored in a review stays, so past reviews keep their lines; it is set to level 0 instead. */
  @Delete('framework/specialist/:id')
  @Need(RUN)
  async removeSpecialist(@Param('id', ParseUUIDPipe) id: string) {
    const c = await this.prisma.competency.findUnique({ where: { id } });
    if (!c?.positionCode) throw new NotFoundException('Không tìm thấy năng lực chuyên môn.');
    if (await this.prisma.competencyScore.count({ where: { competencyId: id } })) {
      await this.prisma.competencyRequirement.update({ where: { positionCode_competencyId: { positionCode: c.positionCode, competencyId: id } }, data: { level: 0 } });
    } else await this.prisma.competency.delete({ where: { id } });
    return { ok: true };
  }

  /** What the person sees: their own reviews, the ones waiting for them as head, and for HR every round. */
  @Get('reviews')
  async reviews(@Req() req: AuthedRequest) {
    const mine = await this.auth.positionsOf(req.auth.sub);
    const open = await this.prisma.competencyReview.findMany({ where: { OR: [{ userId: req.auth.sub }, { state: 'MANAGER' }] }, orderBy: { year: 'desc' } });
    const team = [];
    for (const r of open.filter((x) => x.state === 'MANAGER' && x.userId !== req.auth.sub)) if (await this.isManager(r.positionCode, mine, req)) team.push(r);
    const rounds = can(req.auth, RUN) ? await Promise.all((await this.prisma.competencyRound.findMany({ orderBy: { year: 'desc' } })).map((r) => this.catchUp(r))) : [];
    const names = await this.names([...open, ...team].map((r) => r.userId));
    const seats = await this.titles();
    const row = (r: (typeof open)[number]) => ({ id: r.id, year: r.year, name: names.get(r.userId) ?? '', seat: seats.get(r.positionCode) ?? r.positionCode, state: r.state, score: r.score === null ? null : Number(r.score) });
    return {
      canRun: can(req.auth, RUN),
      mine: open.filter((r) => r.userId === req.auth.sub).map(row),
      team: team.map(row),
      rounds: await Promise.all(rounds.map(async (r) => ({ year: r.year, state: r.state, selfDue: day(r.selfDue), managerDue: day(r.managerDue), counts: await this.counts(r.year) }))),
    };
  }

  /** Phụ lục A §7.2 step 1: everyone holding a seat gets a review against that seat's levels. */
  @Post('rounds')
  @Need(RUN)
  async open(@Body(body(RoundDto)) dto: RoundDto, @Req() req: AuthedRequest) {
    if (dto.managerDue < dto.selfDue) throw new BadRequestException('Hạn đánh giá của trưởng bộ phận phải sau hạn tự đánh giá.');
    if (await this.prisma.competencyRound.findUnique({ where: { year: dto.year } })) throw new ConflictException(`Đã mở đợt đánh giá năm ${dto.year}.`);
    const today = new Date(vnDay(new Date()));
    const holders = await this.prisma.positionHolder.findMany({
      where: { startsOn: { lte: today }, OR: [{ endsOn: null }, { endsOn: { gte: today } }], user: { status: 'ACTIVE' } },
      orderBy: [{ position: { sortOrder: 'asc' } }, { startsOn: 'asc' }], select: { userId: true, positionCode: true },
    });
    // Someone holding two seats is reviewed once, against the first (main) one.
    const seatOf = new Map<string, string>();
    for (const h of holders) if (!seatOf.has(h.userId)) seatOf.set(h.userId, h.positionCode);
    const required = await this.prisma.competencyRequirement.findMany({ where: { level: { gt: 0 } } });
    await this.prisma.$transaction(async (tx) => {
      await tx.competencyRound.create({ data: { year: dto.year, selfDue: new Date(dto.selfDue), managerDue: new Date(dto.managerDue), openedById: req.auth.sub } });
      for (const [userId, positionCode] of seatOf) {
        await tx.competencyReview.create({ data: { year: dto.year, userId, positionCode, scores: { create: required.filter((r) => r.positionCode === positionCode).map((r) => ({ competencyId: r.competencyId, required: r.level })) } } });
      }
    });
    await this.notifications.notify([...seatOf.keys()], { title: `Tự đánh giá năng lực năm ${dto.year}`, body: `Hạn ${day(new Date(dto.selfDue))!.split('-').reverse().join('/')}`, link: '/danh-gia-nang-luc' });
    return { ok: true, reviews: seatOf.size };
  }

  @Get('rounds/:year')
  @Need(RUN, 'ops.competency.view')
  async round(@Param('year', ParseIntPipe) year: number, @Req() req: AuthedRequest) {
    const round = await this.catchUp(await this.roundOf(year));
    const reviews = await this.prisma.competencyReview.findMany({ where: { year }, include: { scores: true } });
    const names = await this.names(reviews.map((r) => r.userId));
    const seats = await this.titles();
    return {
      year, state: round.state, selfDue: day(round.selfDue), managerDue: day(round.managerDue), requestId: round.requestId, canEdit: can(req.auth, RUN),
      rows: reviews.map((r) => {
        const score = r.score === null ? null : Number(r.score);
        return {
          id: r.id, userId: r.userId, name: names.get(r.userId) ?? '', seat: seats.get(r.positionCode) ?? r.positionCode, state: r.state, score, verdict: verdictOf(score),
          gaps: r.scores.filter((s) => s.required > 0 && (s.final ?? s.manager) !== null && (s.final ?? s.manager)! < s.required).length,
        };
      }).sort((a, b) => a.name.localeCompare(b.name, 'vi')),
    };
  }

  /** Step 3: calibrated, the round goes to BOD-01; the levels are final once approved. */
  @Post('rounds/:year/submit')
  @HttpCode(200)
  @Need(RUN)
  async submit(@Param('year', ParseIntPipe) year: number, @Req() req: AuthedRequest) {
    const round = await this.catchUp(await this.roundOf(year));
    if (round.state !== 'OPEN') throw new ConflictException('Đợt đánh giá đã trình duyệt.');
    const waiting = await this.prisma.competencyReview.count({ where: { year, state: { not: 'DONE' } } });
    if (waiting) throw new ConflictException(`Còn ${waiting} phiếu chưa có đánh giá của trưởng bộ phận.`);
    const seats = await this.auth.positionsOf(req.auth.sub);
    const total = await this.prisma.competencyReview.count({ where: { year } });
    const approval = await this.approvals.submit({
      ruleCode: COMPETENCY_RULE, docRef: `NANGLUC-${year}`, title: `Kết quả đánh giá năng lực năm ${year} · ${total} người`, amount: 0,
      link: `/danh-gia-nang-luc/dot/${year}`, createdById: req.auth.sub, preparerPosition: seats[0], payload: { year },
    });
    await this.prisma.competencyRound.update({ where: { year }, data: { state: 'PENDING', requestId: approval.id } });
    return { ok: true };
  }

  @Get('reviews/:id')
  async review(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const r = await this.reviewOf(id);
    const role = await this.role(r, req);
    if (!role.self && !role.manager && !role.hr) throw new ForbiddenException('Bạn không xem được phiếu này.');
    const round = await this.roundOf(r.year);
    const competencies = new Map((await this.prisma.competency.findMany({ where: { id: { in: r.scores.map((s) => s.competencyId) } } })).map((c) => [c.id, c]));
    const names = await this.names([r.userId, r.managerId]);
    const score = r.score === null ? null : Number(r.score);
    // The person sees the head's levels once the head is done, as the 1–1 talk of step 4 needs them.
    const showManager = !role.self || role.manager || role.hr || r.state === 'DONE';
    return {
      id: r.id, year: r.year, name: names.get(r.userId) ?? '', seat: (await this.titles()).get(r.positionCode) ?? r.positionCode, state: r.state, roundState: round.state,
      selfDue: day(round.selfDue), managerDue: day(round.managerDue), managerName: r.managerId ? names.get(r.managerId) ?? '' : '', managerNote: showManager ? r.managerNote : '',
      score, verdict: verdictOf(score),
      can: { self: role.self && r.state === 'SELF', manager: role.manager && r.state === 'MANAGER', calibrate: role.hr && r.state === 'DONE' && round.state === 'OPEN', reopen: role.hr && r.state !== 'SELF' && round.state === 'OPEN' },
      rows: r.scores.map((s) => {
        const c = competencies.get(s.competencyId)!;
        return {
          competencyId: s.competencyId, code: c.positionCode ? '' : c.code, name: c.name, group: c.group, groupLabel: GROUP_LABEL[c.group], definition: c.definition || c.evidence, levels: c.levels,
          required: s.required, self: s.self, evidence: s.evidence, manager: showManager ? s.manager : null, final: showManager ? s.final : null,
        };
      }).sort((a, b) => Object.keys(GROUP_LABEL).indexOf(a.group) - Object.keys(GROUP_LABEL).indexOf(b.group)),
    };
  }

  /** Step 1: the person's own levels with evidence; sending passes the review to the head. */
  @Put('reviews/:id/self')
  async self(@Param('id', ParseUUIDPipe) id: string, @Body(body(LevelsDto)) dto: LevelsDto, @Req() req: AuthedRequest) {
    const r = await this.reviewOf(id);
    if (r.userId !== req.auth.sub) throw new ForbiddenException('Chỉ người được đánh giá tự đánh giá.');
    if (r.state !== 'SELF') throw new ConflictException('Phiếu đã gửi trưởng bộ phận.');
    await this.write(r, dto, (row) => ({ self: row.level ?? null, evidence: row.evidence ?? '' }));
    if (dto.submit) {
      if (r.scores.some((s) => (dto.rows.find((x) => x.competencyId === s.competencyId)?.level ?? s.self) === null)) throw new BadRequestException('Chấm đủ mọi năng lực trước khi gửi.');
      await this.prisma.competencyReview.update({ where: { id }, data: { state: 'MANAGER', selfAt: new Date() } });
      const head = (await this.prisma.position.findUnique({ where: { code: r.positionCode }, select: { reportsTo: true } }))?.reportsTo;
      const heads = head ? await this.notifications.holdersOf(head) : [];
      const to = heads.length ? heads : (await this.prisma.user.findMany({ where: { status: 'ACTIVE', holdings: { some: { endsOn: null, position: { permissions: { has: RUN } } } } }, select: { id: true } })).map((u) => u.id);
      await this.notifications.notify(to, { title: `Đánh giá năng lực: ${(await this.names([r.userId])).get(r.userId)} đã tự đánh giá`, body: '', link: `/danh-gia-nang-luc/${id}` });
    }
    return { ok: true };
  }

  /** Step 2: the head's levels, read against the year's KPIs; sending closes the review for calibration. */
  @Put('reviews/:id/manager')
  async manager(@Param('id', ParseUUIDPipe) id: string, @Body(body(LevelsDto)) dto: LevelsDto, @Req() req: AuthedRequest) {
    const r = await this.reviewOf(id);
    if (!(await this.role(r, req)).manager) throw new ForbiddenException('Chỉ trưởng bộ phận của người này đánh giá.');
    if (r.state !== 'MANAGER') throw new ConflictException(r.state === 'SELF' ? 'Người này chưa tự đánh giá xong.' : 'Phiếu đã đánh giá xong.');
    await this.write(r, dto, (row) => ({ manager: row.level ?? null }));
    if (dto.note !== undefined) await this.prisma.competencyReview.update({ where: { id }, data: { managerNote: dto.note } });
    if (dto.submit) {
      const fresh = await this.reviewOf(id);
      if (fresh.scores.some((s) => s.manager === null)) throw new BadRequestException('Chấm đủ mọi năng lực trước khi gửi.');
      await this.prisma.$transaction([
        ...fresh.scores.map((s) => this.prisma.competencyScore.update({ where: { reviewId_competencyId: { reviewId: id, competencyId: s.competencyId } }, data: { final: s.manager } })),
        this.prisma.competencyReview.update({ where: { id }, data: { state: 'DONE', managerId: req.auth.sub, managerAt: new Date() } }),
      ]);
      await this.rescore(id);
    }
    return { ok: true };
  }

  /** Step 3: calibration across departments moves the final level; the score follows. */
  @Put('reviews/:id/calibrate')
  @Need(RUN)
  async calibrate(@Param('id', ParseUUIDPipe) id: string, @Body(body(LevelsDto)) dto: LevelsDto) {
    const r = await this.reviewOf(id);
    if (r.state !== 'DONE' || (await this.roundOf(r.year)).state !== 'OPEN') throw new ConflictException('Chỉ hiệu chuẩn phiếu đã đánh giá xong, khi đợt chưa trình duyệt.');
    await this.write(r, dto, (row) => ({ final: row.level ?? null }));
    await this.rescore(id);
    return { ok: true };
  }

  /** Sends a review back a step: to the head from calibration, or to the person from the head. */
  @Post('reviews/:id/reopen')
  @HttpCode(200)
  @Need(RUN)
  async reopen(@Param('id', ParseUUIDPipe) id: string) {
    const r = await this.reviewOf(id);
    if ((await this.roundOf(r.year)).state !== 'OPEN') throw new ConflictException('Đợt đã trình duyệt.');
    await this.prisma.competencyReview.update({ where: { id }, data: r.state === 'DONE' ? { state: 'MANAGER', score: null } : { state: 'SELF' } });
    return { ok: true };
  }

  /** The person's goals; the head and HR add or move them, the person records the proof. */
  @Get('idp/:user')
  async idp(@Param('user') user: string, @Req() req: AuthedRequest) {
    const id = user === 'me' ? req.auth.sub : user;
    if (id !== req.auth.sub && !can(req.auth, RUN, 'ops.competency.view', 'ops.staff', 'ops.staff.view')) throw new ForbiddenException('Bạn chỉ xem được kế hoạch của mình.');
    const goals = await this.prisma.idpGoal.findMany({ where: { userId: id }, orderBy: [{ doneOn: { sort: 'desc', nulls: 'first' } }, { dueOn: 'asc' }] });
    const today = vnDay(new Date());
    return {
      canEdit: can(req.auth, RUN),
      goals: goals.map((g) => ({ id: g.id, year: g.year, competencyId: g.competencyId, title: g.title, method: g.method, dueOn: day(g.dueOn), evidence: g.evidence, doneOn: day(g.doneOn), late: !g.doneOn && day(g.dueOn)! < today })),
    };
  }

  @Post('idp/:user')
  @Need(RUN)
  async addGoal(@Param('user', ParseUUIDPipe) user: string, @Body(body(IdpDto)) dto: IdpDto) {
    return this.prisma.idpGoal.create({ data: { userId: user, ...this.goal(dto) } });
  }

  /** The person may only record proof and the date done on their own goal. */
  @Put('idp/goal/:id')
  async editGoal(@Param('id', ParseUUIDPipe) id: string, @Body(body(IdpDto)) dto: IdpDto, @Req() req: AuthedRequest) {
    const g = await this.prisma.idpGoal.findUnique({ where: { id } });
    if (!g) throw new NotFoundException('Không tìm thấy mục tiêu.');
    if (can(req.auth, RUN)) await this.prisma.idpGoal.update({ where: { id }, data: this.goal(dto) });
    else if (g.userId === req.auth.sub) await this.prisma.idpGoal.update({ where: { id }, data: { evidence: dto.evidence ?? '', doneOn: dto.doneOn ? new Date(dto.doneOn) : null } });
    else throw new ForbiddenException('Bạn không sửa được mục tiêu này.');
    return { ok: true };
  }

  @Delete('idp/goal/:id')
  @Need(RUN)
  async removeGoal(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.idpGoal.delete({ where: { id } }).catch(() => { throw new NotFoundException('Không tìm thấy mục tiêu.'); });
    return { ok: true };
  }

  /** Approved: the round is final, every gap of a level or more becomes a goal, and each person hears of it (step 4). */
  async publish(year: number) {
    const reviews = await this.prisma.competencyReview.findMany({ where: { year }, include: { scores: true } });
    const names = new Map((await this.prisma.competency.findMany({ select: { id: true, name: true } })).map((c) => [c.id, c.name]));
    const due = new Date(addDays(vnDay(new Date()), IDP_MONTHS * 30));
    await this.prisma.$transaction([
      this.prisma.competencyRound.update({ where: { year }, data: { state: 'APPROVED' } }),
      this.prisma.idpGoal.createMany({
        data: reviews.flatMap((r) => r.scores.filter((s) => s.required > 0 && s.final !== null && s.final < s.required).map((s) => ({
          userId: r.userId, year, competencyId: s.competencyId, title: `${names.get(s.competencyId)}: từ mức ${s.final} lên mức ${s.required}`, method: 'ON_JOB' as const, dueOn: due,
        }))),
      }),
    ]);
    await this.notifications.notify(reviews.map((r) => r.userId), { title: `Kết quả đánh giá năng lực năm ${year}`, body: 'Trao đổi 1–1 với trưởng bộ phận và lập kế hoạch phát triển', link: '/danh-gia-nang-luc' });
  }

  private async write(r: { id: string; scores: { competencyId: string }[] }, dto: LevelsDto, data: (row: LevelRow) => object) {
    const ids = new Set(r.scores.map((s) => s.competencyId));
    if (dto.rows.some((x) => !ids.has(x.competencyId))) throw new BadRequestException('Có năng lực không thuộc phiếu này.');
    if (dto.rows.some((x) => x.level === 0)) throw new BadRequestException('Mức chấm từ 1 đến 5.');
    await this.prisma.$transaction(dto.rows.map((x) => this.prisma.competencyScore.update({ where: { reviewId_competencyId: { reviewId: r.id, competencyId: x.competencyId } }, data: data(x) })));
  }

  private async rescore(id: string) {
    const r = await this.reviewOf(id);
    const groups = new Map((await this.prisma.competency.findMany({ where: { id: { in: r.scores.map((s) => s.competencyId) } }, select: { id: true, group: true } })).map((c) => [c.id, c.group]));
    const score = competencyScore(r.scores.map((s) => ({ group: groups.get(s.competencyId)!, required: s.required, level: s.final })));
    await this.prisma.competencyReview.update({ where: { id }, data: { score } });
  }

  private async role(r: { userId: string; positionCode: string }, req: AuthedRequest) {
    const mine = await this.auth.positionsOf(req.auth.sub);
    return { self: r.userId === req.auth.sub, manager: r.userId !== req.auth.sub && (await this.isManager(r.positionCode, mine, req)), hr: can(req.auth, RUN) };
  }

  /** The holder of the seat it reports to; with no head in place (or none above, as for BOD-01) HR stands in. */
  private async isManager(positionCode: string, mine: string[], req: AuthedRequest) {
    const head = (await this.prisma.position.findUnique({ where: { code: positionCode }, select: { reportsTo: true } }))?.reportsTo;
    if (head && (await this.notifications.holdersOf(head)).length) return mine.includes(head);
    return can(req.auth, RUN);
  }

  private async counts(year: number) {
    const rows = await this.prisma.competencyReview.groupBy({ by: ['state'], where: { year }, _count: true });
    const n = (s: string) => rows.find((r) => r.state === s)?._count ?? 0;
    return { total: n('SELF') + n('MANAGER') + n('DONE'), self: n('SELF'), manager: n('MANAGER'), done: n('DONE') };
  }

  private async catchUp(r: CompetencyRound) {
    if (r.state !== 'PENDING') return r;
    if (!r.requestId || !(await lapsed(this.prisma, [r.requestId])).get(r.requestId)) return r;
    return this.prisma.competencyRound.update({ where: { year: r.year }, data: { state: 'OPEN', requestId: null } });
  }

  private goal(dto: IdpDto) {
    return { title: dto.title, competencyId: dto.competencyId ?? null, method: dto.method, dueOn: new Date(dto.dueOn), evidence: dto.evidence ?? '', doneOn: dto.doneOn ? new Date(dto.doneOn) : null };
  }

  private async roundOf(year: number) {
    const r = await this.prisma.competencyRound.findUnique({ where: { year } });
    if (!r) throw new NotFoundException(`Chưa mở đợt đánh giá năm ${year}.`);
    return r;
  }

  private async reviewOf(id: string) {
    const r = await this.prisma.competencyReview.findUnique({ where: { id }, include: { scores: true } });
    if (!r) throw new NotFoundException('Không tìm thấy phiếu đánh giá.');
    return r;
  }

  private async seat(code: string) {
    if (!(await this.prisma.position.findUnique({ where: { code }, select: { code: true } }))) throw new NotFoundException('Không tìm thấy vị trí.');
  }

  private async names(ids: (string | null)[]) {
    return new Map((await this.prisma.user.findMany({ where: { id: { in: ids.filter((x): x is string => !!x) } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
  }

  private async titles() {
    return new Map((await this.prisma.position.findMany({ select: { code: true, title: true } })).map((p) => [p.code, p.title]));
  }
}
