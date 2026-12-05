import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseIntPipe, ParseUUIDPipe, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { AuthService } from '../auth/auth.service';
import type { TrainingKind, TrainingPlan } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';

const HR = 'ops.staff' as const;
export const TRAINING_PLAN_RULE = 'TRAINING_PLAN';
/** QT-NS-04 step 4: the course is judged three months after it ends. */
export const EVALUATION_DAYS = 90;
/** Bộ chỉ số KPI L2.4: 40 hours of training per person a year. */
export const HOURS_TARGET = 40;
const KINDS: TrainingKind[] = ['INTERNAL', 'EXTERNAL', 'CERTIFICATE'];

class ItemDto {
  @Transform(trim) @IsString() @Length(2, 300) title!: string;
  @IsIn(KINDS) kind!: TrainingKind;
  @IsInt() @Min(1) @Max(4) quarter!: number;
  @IsArray() @ArrayMaxSize(100) @IsUUID('all', { each: true }) userIds!: string[];
  @IsOptional() @IsUUID() competencyId?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) provider?: string;
  @IsNumber() @Min(0) @Max(10_000) hours!: number;
  @IsInt() @Min(0) @Max(10_000_000_000) cost!: number;
}
class EvaluationDto {
  @Transform(lines) @IsString() @Length(5, 2000) evaluation!: string;
}

const quarterOf = (d: string) => Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1;

/** QT-NS-04: the year's plan and budget, the review three months after each course, and the quarterly report. */
@Controller('training')
@UseGuards(AccessTokenGuard)
export class TrainingController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {
    approvals.onApproved(TRAINING_PLAN_RULE, async (r) => {
      await this.prisma.trainingPlan.update({ where: { year: (r.payload as { year: number }).year }, data: { state: 'APPROVED' } });
    });
  }

  @Get('plans/:year')
  @Need(HR, 'ops.staff.view')
  async plan(@Param('year', ParseIntPipe) year: number) {
    const plan = await this.catchUp(await this.prisma.trainingPlan.upsert({ where: { year }, create: { year }, update: {} }));
    const [items, done, people, competencies] = await Promise.all([
      this.prisma.trainingPlanItem.findMany({ where: { year }, orderBy: [{ quarter: 'asc' }, { title: 'asc' }] }),
      this.prisma.training.groupBy({ by: ['planItemId'], where: { planItemId: { not: null } }, _count: true }),
      this.people(),
      this.prisma.competency.findMany({ select: { id: true, name: true } }),
    ]);
    const names = new Map(people.map((p) => [p.id, p.name]));
    const comp = new Map(competencies.map((c) => [c.id, c.name]));
    return {
      year, state: plan.state, requestId: plan.requestId,
      budget: items.reduce((s, i) => s + Number(i.cost), 0), hours: items.reduce((s, i) => s + Number(i.hours) * (i.userIds.length || people.length), 0),
      people: people.map((p) => ({ value: p.id, label: p.name })),
      items: items.map((i) => ({
        id: i.id, title: i.title, kind: i.kind, quarter: i.quarter, userIds: i.userIds, who: i.userIds.length ? i.userIds.map((u) => names.get(u) ?? '').join(', ') : 'Toàn Khối',
        competencyId: i.competencyId, competency: i.competencyId ? comp.get(i.competencyId) ?? '' : '', provider: i.provider, hours: Number(i.hours), cost: Number(i.cost),
        held: done.find((d) => d.planItemId === i.id)?._count ?? 0,
      })),
    };
  }

  @Post('plans/:year/items')
  @Need(HR)
  async addItem(@Param('year', ParseIntPipe) year: number, @Body(body(ItemDto)) dto: ItemDto) {
    await this.draft(year);
    return this.prisma.trainingPlanItem.create({ data: { year, ...this.item(dto) } });
  }

  @Put('items/:id')
  @Need(HR)
  async editItem(@Param('id', ParseUUIDPipe) id: string, @Body(body(ItemDto)) dto: ItemDto) {
    const i = await this.itemOf(id);
    await this.draft(i.year);
    await this.prisma.trainingPlanItem.update({ where: { id }, data: this.item(dto) });
    return { ok: true };
  }

  @Delete('items/:id')
  @Need(HR)
  async removeItem(@Param('id', ParseUUIDPipe) id: string) {
    const i = await this.itemOf(id);
    await this.draft(i.year);
    await this.prisma.trainingPlanItem.delete({ where: { id } });
    return { ok: true };
  }

  /** Step 1: lines from the open development goals meant for a course, and from required certificates lapsing in the year. */
  @Post('plans/:year/suggest')
  @HttpCode(200)
  @Need(HR)
  async suggest(@Param('year', ParseIntPipe) year: number) {
    await this.draft(year);
    const have = await this.prisma.trainingPlanItem.findMany({ where: { year }, select: { title: true, userIds: true } });
    const taken = new Set(have.flatMap((h) => h.userIds.map((u) => `${u}|${h.title}`)));
    const [goals, certs, comps] = await Promise.all([
      this.prisma.idpGoal.findMany({ where: { doneOn: null, method: 'COURSE' } }),
      this.prisma.certificate.findMany({ where: { required: true, expiresOn: { gte: new Date(`${year}-01-01`), lte: new Date(`${year}-12-31`) } } }),
      this.prisma.competency.findMany({ select: { id: true, name: true } }),
    ]);
    const name = new Map(comps.map((c) => [c.id, c.name]));
    const rows = [
      ...goals.map((g) => ({ title: g.competencyId ? `Khoá học: ${name.get(g.competencyId)}` : g.title, kind: 'EXTERNAL' as const, quarter: Math.min(4, Math.max(1, quarterOf(day(g.dueOn)!))), userIds: [g.userId], competencyId: g.competencyId })),
      ...certs.map((c) => ({ title: `Gia hạn ${c.name}`, kind: 'CERTIFICATE' as const, quarter: quarterOf(day(c.expiresOn)!), userIds: [c.userId], competencyId: null })),
    ].filter((r) => !taken.has(`${r.userIds[0]}|${r.title}`));
    if (rows.length) await this.prisma.trainingPlanItem.createMany({ data: rows.map((r) => ({ ...r, year })) });
    return { added: rows.length };
  }

  @Post('plans/:year/submit')
  @HttpCode(200)
  @Need(HR)
  async submit(@Param('year', ParseIntPipe) year: number, @Req() req: AuthedRequest) {
    await this.draft(year);
    const items = await this.prisma.trainingPlanItem.findMany({ where: { year } });
    if (!items.length) throw new BadRequestException('Kế hoạch chưa có khoá nào.');
    const seats = await this.auth.positionsOf(req.auth.sub);
    const approval = await this.approvals.submit({
      ruleCode: TRAINING_PLAN_RULE, docRef: `DAOTAO-${year}`, title: `Kế hoạch đào tạo năm ${year} · ${items.length} khoá`, amount: items.reduce((s, i) => s + Number(i.cost), 0),
      link: `/dao-tao?year=${year}`, createdById: req.auth.sub, preparerPosition: seats[0], payload: { year },
    });
    await this.prisma.trainingPlan.update({ where: { year }, data: { state: 'PENDING', requestId: approval.id } });
    return { ok: true };
  }

  /** Step 4: courses ended, not yet reviewed; HR sees all, a head the people of their seats. */
  @Get('evaluations')
  async evaluations(@Req() req: AuthedRequest) {
    const today = vnDay(new Date());
    const rows = await this.prisma.training.findMany({ where: { evaluatedOn: null, toDay: { lte: new Date(today) } }, orderBy: { toDay: 'asc' } });
    const mine = await this.auth.positionsOf(req.auth.sub);
    const heads = await this.headsOf(rows.map((r) => r.userId));
    const people = new Map((await this.people()).map((p) => [p.id, p]));
    return {
      canHr: can(req.auth, HR),
      canSeePlan: can(req.auth, HR, 'ops.staff.view'),
      rows: rows.filter((t) => can(req.auth, HR) || mine.includes(heads.get(t.userId) ?? '')).map((t) => ({
        id: t.id, userId: t.userId, name: people.get(t.userId)?.name ?? '', seat: people.get(t.userId)?.seat ?? '', course: t.course, toDay: day(t.toDay), due: addDays(day(t.toDay)!, EVALUATION_DAYS), result: t.result,
      })),
    };
  }

  @Put('evaluations/:id')
  async evaluate(@Param('id', ParseUUIDPipe) id: string, @Body(body(EvaluationDto)) dto: EvaluationDto, @Req() req: AuthedRequest) {
    const t = await this.prisma.training.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Không tìm thấy khoá đào tạo.');
    const head = (await this.headsOf([t.userId])).get(t.userId);
    if (!can(req.auth, HR) && !(head && (await this.auth.positionsOf(req.auth.sub)).includes(head))) throw new ForbiddenException('Chỉ trưởng bộ phận của người học đánh giá.');
    await this.prisma.training.update({ where: { id }, data: { evaluation: dto.evaluation, evaluatedOn: new Date(vnDay(new Date())), evaluatedById: req.auth.sub } });
    return { ok: true };
  }

  /** Step 5, the quarterly training report: hours and cost by person, the plan held, required certificates and goals met. */
  @Get('report')
  @Need(HR, 'ops.staff.view')
  async report(@Query('year') y: string, @Query('quarter') q: string) {
    const year = Number(y), quarter = Number(q);
    if (!Number.isInteger(year) || !(quarter >= 1 && quarter <= 4)) throw new BadRequestException('Chọn năm và quý.');
    const from = `${year}-${String((quarter - 1) * 3 + 1).padStart(2, '0')}-01`;
    const to = addDays(quarter === 4 ? `${year + 1}-01-01` : `${year}-${String(quarter * 3 + 1).padStart(2, '0')}-01`, -1);
    const today = vnDay(new Date());
    const [people, trainings, items, certs, goals] = await Promise.all([
      this.people(),
      this.prisma.training.findMany({ where: { fromDay: { gte: new Date(`${year}-01-01`), lte: new Date(to) } } }),
      this.prisma.trainingPlanItem.findMany({ where: { year, quarter: { lte: quarter } } }),
      this.prisma.certificate.findMany({ where: { required: true } }),
      this.prisma.idpGoal.findMany({ where: { dueOn: { lte: new Date(to) } } }),
    ]);
    const inQuarter = trainings.filter((t) => day(t.fromDay)! >= from);
    const held = new Set(trainings.map((t) => t.planItemId).filter(Boolean));
    const active = new Set(people.map((p) => p.id));
    const required = certs.filter((c) => active.has(c.userId));
    const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
    const rows = people.map((p) => {
      const mine = inQuarter.filter((t) => t.userId === p.id), year_ = trainings.filter((t) => t.userId === p.id);
      return {
        userId: p.id, name: p.name, seat: p.seat, courses: mine.length, hours: mine.reduce((s, t) => s + Number(t.hours ?? 0), 0), cost: mine.reduce((s, t) => s + Number(t.cost ?? 0), 0),
        yearHours: year_.reduce((s, t) => s + Number(t.hours ?? 0), 0),
      };
    });
    return {
      year, quarter, from, to, hoursTarget: HOURS_TARGET,
      totals: {
        courses: inQuarter.length, hours: rows.reduce((s, r) => s + r.hours, 0), cost: rows.reduce((s, r) => s + r.cost, 0),
        hoursPerPerson: people.length ? Math.round((rows.reduce((s, r) => s + r.yearHours, 0) / people.length) * 10) / 10 : 0,
        planDone: pct(items.filter((i) => held.has(i.id)).length, items.length),
        certificates: pct(required.filter((c) => !c.expiresOn || day(c.expiresOn)! >= today).length, required.length),
        idpDone: pct(goals.filter((g) => g.doneOn).length, goals.length),
        evaluationsDue: trainings.filter((t) => !t.evaluatedOn && addDays(day(t.toDay)!, EVALUATION_DAYS) < today).length,
      },
      rows,
    };
  }

  private async people() {
    const today = new Date(vnDay(new Date()));
    const holders = await this.prisma.positionHolder.findMany({
      where: { startsOn: { lte: today }, OR: [{ endsOn: null }, { endsOn: { gte: today } }], user: { status: 'ACTIVE' } },
      orderBy: { position: { sortOrder: 'asc' } }, select: { userId: true, user: { select: { fullName: true } }, position: { select: { title: true } } },
    });
    const seen = new Map<string, { id: string; name: string; seat: string }>();
    for (const h of holders) if (!seen.has(h.userId)) seen.set(h.userId, { id: h.userId, name: h.user.fullName, seat: h.position.title });
    return [...seen.values()];
  }

  private async headsOf(users: string[]) {
    const holders = await this.prisma.positionHolder.findMany({ where: { userId: { in: users }, endsOn: null }, select: { userId: true, position: { select: { reportsTo: true } } } });
    return new Map(holders.map((h) => [h.userId, h.position.reportsTo ?? '']));
  }

  private async catchUp(p: TrainingPlan) {
    if (p.state !== 'PENDING' || !p.requestId || !(await lapsed(this.prisma, [p.requestId])).get(p.requestId)) return p;
    return this.prisma.trainingPlan.update({ where: { year: p.year }, data: { state: 'DRAFT', requestId: null } });
  }

  /** Lines change only while the plan is a draft; an approved plan is the year's commitment. */
  private async draft(year: number) {
    const p = await this.catchUp(await this.prisma.trainingPlan.upsert({ where: { year }, create: { year }, update: {} }));
    if (p.state !== 'DRAFT') throw new ConflictException(p.state === 'PENDING' ? 'Kế hoạch đang chờ duyệt.' : 'Kế hoạch đã được duyệt.');
  }

  private async itemOf(id: string) {
    const i = await this.prisma.trainingPlanItem.findUnique({ where: { id } });
    if (!i) throw new NotFoundException('Không tìm thấy khoá trong kế hoạch.');
    return i;
  }

  private item(dto: ItemDto) {
    return { title: dto.title, kind: dto.kind, quarter: dto.quarter, userIds: dto.userIds, competencyId: dto.competencyId ?? null, provider: dto.provider ?? '', hours: dto.hours, cost: dto.cost };
  }
}
