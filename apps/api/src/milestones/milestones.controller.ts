import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { PHASE_CODES, LEGAL_PHASES } from '../legal-plan/rules';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { MilestonesService, phaseLight } from './milestones.service';
import { CAUSES, isoWeek, lineProblems, STATUS_LABEL, type Status } from './rules';

const STATUSES = Object.keys(STATUS_LABEL) as Status[];
const RELIABILITY = ['VB_GOC', 'DA_DOI_CHIEU', 'CAN_CU', 'BANG_TD', 'NHAP_TRUC_TIEP', 'QUY_UOC_NB', 'NGUON_THU_CAP', 'SUY_LUAN', 'OCR_CHUA_DUYET'];
const date = (v: string | null | undefined) => (v === undefined ? undefined : v ? new Date(`${v}T00:00:00Z`) : null);

class MilestoneFields {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 500) displayName?: string;
  @IsOptional() @IsString() @Length(0, 40) ownerPosition?: string | null;
  @IsOptional() @IsDateString({ strict: true }) commitmentOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) commitmentDoc?: string;
  @IsOptional() @IsString() @Length(0, 80) deadlineParam?: string | null;
  @IsOptional() @IsDateString({ strict: true }) plannedOn?: string | null;
  @IsOptional() @IsDateString({ strict: true }) plannedStartOn?: string | null;
  @IsOptional() @IsBoolean() applicable?: boolean;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) notApplicableReason?: string;
  @IsOptional() @IsString() @Length(0, 40) wbsCode?: string | null;
  @IsOptional() @IsUUID() taskId?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 2000) note?: string;
}
class NewMilestone {
  @Matches(/^MOC-\d{2}$/) defCode!: string;
  @IsOptional() @IsInt() @Min(1) @Max(99) batch?: number;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 500) displayName?: string;
}
class NewUpdate {
  @IsIn(['WEEKLY', 'ADHOC', 'INITIAL']) kind!: 'WEEKLY' | 'ADHOC' | 'INITIAL';
  @IsDateString({ strict: true }) dataOn!: string;
  @IsOptional() @IsIn(['MINE', 'ALL', 'NONE']) prefill?: 'MINE' | 'ALL' | 'NONE';
  @IsOptional() @Transform(trim) @IsString() @Length(0, 2000) note?: string;
}
class LineDto {
  @IsUUID() milestoneId!: string;
  @IsOptional() @IsBoolean() unchanged?: boolean;
  @IsOptional() @IsIn(STATUSES) status?: Status | null;
  @IsOptional() @IsDateString({ strict: true }) forecastOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) noForecastReason?: string;
  @IsOptional() @IsDateString({ strict: true }) actualStartOn?: string | null;
  @IsOptional() @IsDateString({ strict: true }) actualOn?: string | null;
  @IsOptional() @IsUUID() proofId?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 2000) reason?: string;
  @IsOptional() @IsIn(Object.keys(CAUSES)) cause?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) issues?: string;
  @IsOptional() @IsIn(RELIABILITY) reliability?: string;
}
class LinesDto {
  @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => LineDto) lines!: LineDto[];
}
class NoteDto {
  @IsOptional() @Transform(trim) @IsString() @Length(0, 2000) note?: string;
}
class NodeDto {
  @Transform(trim) @Matches(/^[A-Z0-9]+(\.\d+){1,2}$/, { message: 'Mã nút dạng <mã dự án>.<cấp 1>.<cấp 2>.' }) code!: string;
  @Transform(trim) @IsString() @Length(1, 300) name!: string;
  @IsOptional() @IsIn(PHASE_CODES) phase?: string | null;
  @IsOptional() @IsString() @Length(0, 40) ownerPosition?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 2000) description?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) tasks?: string[];
}
class NewWbs {
  @IsOptional() @Transform(trim) @IsString() @Length(0, 2000) changeReason?: string;
}

/** SCR-T1-01…06: milestones, their weekly update batches, the work breakdown and the progress page that reads them. */
@Controller('projects/:project')
export class MilestonesController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService, @Inject(MilestonesService) private readonly ms: MilestonesService) {}

  @Get('milestones')
  @UseGuards(AccessTokenGuard)
  async list(@Param('project') project: string, @Query('on') on: string | undefined, @Req() req: AuthedRequest) {
    const today = on && /^\d{4}-\d{2}-\d{2}$/.test(on) ? on : vnDay(new Date());
    const [milestones, wbs, t] = await Promise.all([this.ms.states(project, today), this.effectiveWbs(project), this.ms.thresholds(today)]);
    return { today, thresholds: t, wbs: wbs && { id: wbs.id, code: wbs.code, name: wbs.name, version: wbs.version }, milestones, canEdit: can(req.auth, 'pm.plan.edit'), canUpdate: can(req.auth, 'pm.progress.update') };
  }

  @Get('milestones/:id')
  @UseGuards(AccessTokenGuard)
  async get(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const all = await this.ms.states(project);
    const m = all.find((x) => x.id === id);
    if (!m) throw new NotFoundException('Không tìm thấy mốc.');
    const [def, lines, alerts, constraints] = await Promise.all([
      this.prisma.milestoneDef.findUniqueOrThrow({ where: { code: m.defCode } }),
      this.prisma.milestoneUpdateLine.findMany({ where: { milestoneId: id, update: { status: 'APPROVED' } }, include: { update: { select: { code: true, kind: true, appliedAt: true, dataOn: true, createdById: true } } }, orderBy: { update: { appliedAt: 'desc' } } }),
      this.prisma.alert.findMany({ where: { projectCode: project, objectId: id }, orderBy: { raisedAt: 'desc' }, take: 20 }),
      this.prisma.milestoneConstraint.findMany({ where: { target: m.defCode } }),
    ]);
    const people = await this.names(lines.map((l) => l.update.createdById));
    const docs = await this.prisma.projectDocument.findMany({ where: { id: { in: lines.flatMap((l) => (l.proofId ? [l.proofId] : [])) } }, select: { id: true, number: true, code: true } });
    const doc = new Map(docs.map((d) => [d.id, d.number || d.code]));
    return {
      ...m, def: { code: def.code, name: def.name, proof: def.proof, procedure: def.procedure, agency: def.agency, prerequisite: def.prerequisite, gate: def.gate, condition: def.condition, docTypes: def.docTypes, deadlineParams: def.deadlineParams },
      constraints: constraints.map((c) => ({ code: c.code, name: c.name, source: c.source, kind: c.kind, params: c.params, brRefs: c.brRefs })),
      prerequisiteStates: all.filter((x) => def.prerequisites.includes(x.defCode)).map((x) => ({ id: x.id, code: x.code, name: x.name, color: x.color, statusLabel: x.statusLabel })),
      components: all.filter((x) => def.components.includes(x.defCode)).map((x) => ({ id: x.id, code: x.code, name: x.name, color: x.color, statusLabel: x.statusLabel })),
      history: lines.map((l) => ({ id: l.id, update: l.update.code, kind: l.update.kind, at: l.update.appliedAt, dataOn: day(l.update.dataOn), by: l.update.createdById ? people.get(l.update.createdById) ?? null : null, status: l.status ? STATUS_LABEL[l.status] : null, forecastOn: day(l.forecastOn), actualOn: day(l.actualOn), proof: l.proofId ? doc.get(l.proofId) ?? null : null, reason: l.reason, cause: l.cause ? CAUSES[l.cause] : null, reliability: l.reliability, unchanged: l.unchanged })),
      alerts: alerts.map((a) => ({ id: a.id, code: a.code, level: a.level, content: a.content, status: a.status, raisedAt: a.raisedAt })),
      canEdit: can(req.auth, 'pm.plan.edit'), canBaseline: can(req.auth, 'pm.plan.baseline'), canUpdate: can(req.auth, 'pm.progress.update'),
    };
  }

  @Post('milestones')
  @Need('pm.plan.edit')
  async add(@Param('project') project: string, @Body(body(NewMilestone)) dto: NewMilestone) {
    const def = await this.prisma.milestoneDef.findUnique({ where: { code: dto.defCode } });
    if (!def) throw new BadRequestException('Không có mốc thư viện này.');
    const used = await this.prisma.projectMilestone.findMany({ where: { projectCode: project, defCode: def.code }, select: { batch: true } });
    if (used.length && !def.allowBatches && !def.perItem) throw new ConflictException('Mốc này không chia đợt và đã có trong dự án.');
    const batch = dto.batch ?? (used.length ? Math.max(...used.map((u) => u.batch)) + 1 : 1);
    if (used.some((u) => u.batch === batch)) throw new ConflictException(`Đợt ${batch} đã có.`);
    const short = await this.shortCode(project);
    const m = await this.prisma.projectMilestone.create({ data: { projectCode: project, defCode: def.code, batch, code: `${short}-${def.code}${def.allowBatches ? `-D${batch}` : ''}`, displayName: dto.displayName ?? def.name, sortOrder: def.sortOrder * 10 + batch } });
    return { id: m.id };
  }

  /** «Áp danh sách mốc thư viện»: every library milestone the project does not have yet, first batch. */
  @Post('milestones/apply-library')
  @Need('pm.plan.edit')
  async applyLibrary(@Param('project') project: string) {
    const [defs, have, short] = await Promise.all([this.prisma.milestoneDef.findMany({ orderBy: { sortOrder: 'asc' } }), this.prisma.projectMilestone.findMany({ where: { projectCode: project }, select: { defCode: true } }), this.shortCode(project)]);
    const missing = defs.filter((d) => !have.some((h) => h.defCode === d.code));
    await this.prisma.projectMilestone.createMany({ data: missing.map((d) => ({ projectCode: project, defCode: d.code, batch: 1, code: `${short}-${d.code}${d.allowBatches ? '-D1' : ''}`, displayName: d.name, sortOrder: d.sortOrder * 10 + 1 })) });
    return { added: missing.length };
  }

  @Patch('milestones/:id')
  @Need('pm.plan.edit', 'pm.plan.baseline')
  async update(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Body(body(MilestoneFields)) dto: MilestoneFields, @Req() req: AuthedRequest) {
    const m = await this.must(project, id);
    const def = await this.prisma.milestoneDef.findUniqueOrThrow({ where: { code: m.defCode } });
    if ((dto.plannedOn !== undefined || dto.plannedStartOn !== undefined) && !can(req.auth, 'pm.plan.baseline')) throw new ForbiddenException('Ngày theo Concept dự án chỉ Trưởng phòng Quản lý dự án sửa.');
    const rest = Object.fromEntries(Object.entries(dto).filter(([k]) => k !== 'plannedOn' && k !== 'plannedStartOn'));
    if (Object.keys(rest).length && !can(req.auth, 'pm.plan.edit')) throw new ForbiddenException('Bạn không sửa được mốc.');
    if (dto.applicable === false && def.critical) throw new BadRequestException('Mốc găng luôn áp dụng.');
    if (dto.applicable === false && (dto.notApplicableReason ?? m.notApplicableReason).trim().length < 10) throw new BadRequestException('Ghi lý do không áp dụng (ít nhất 10 ký tự).');
    if ((dto.commitmentOn ?? null) && !(dto.commitmentDoc ?? m.commitmentDoc).trim()) throw new BadRequestException('Hạn cam kết pháp lý cần văn bản cam kết.');
    const { commitmentOn, plannedOn, plannedStartOn, ...plain } = dto;
    await this.prisma.projectMilestone.update({
      where: { id },
      data: { ...plain, commitmentOn: date(commitmentOn), plannedOn: date(plannedOn), plannedStartOn: date(plannedStartOn), ...(dto.applicable === false ? { status: 'NOT_APPLICABLE' } : dto.applicable === true && m.status === 'NOT_APPLICABLE' ? { status: 'NOT_STARTED' } : {}) },
    });
    return { ok: true };
  }

  @Delete('milestones/:id')
  @Need('pm.plan.edit')
  async remove(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Query('reason') reason?: string) {
    const m = await this.must(project, id);
    if (!reason || reason.trim().length < 10) throw new BadRequestException('Ghi lý do bỏ dòng mốc (ít nhất 10 ký tự).');
    if ((await this.prisma.milestoneDef.findUniqueOrThrow({ where: { code: m.defCode } })).critical) throw new ConflictException('Mốc găng không bỏ được.');
    if (await this.prisma.milestoneUpdateLine.count({ where: { milestoneId: id, update: { status: 'APPROVED' } } })) throw new ConflictException('Mốc đã có cập nhật được duyệt. Chuyển sang «Không áp dụng».');
    await this.prisma.projectMilestone.delete({ where: { id } });
    return { ok: true };
  }

  /** SCR-T1-01 «Tiến trình»: the KPI cards and blocks at an evaluation day. */
  @Get('progress')
  @UseGuards(AccessTokenGuard)
  async progress(@Param('project') project: string, @Query('on') on: string | undefined, @Req() req: AuthedRequest) {
    const today = on && /^\d{4}-\d{2}-\d{2}$/.test(on) ? on : vnDay(new Date());
    const [ms, wbs, report, alerts, steps, updates] = await Promise.all([
      this.ms.states(project, today), this.effectiveWbs(project),
      this.prisma.weeklyReport.findFirst({ where: { projectCode: project }, orderBy: { weekOf: 'desc' } }),
      this.prisma.alert.findMany({ where: { projectCode: project, level: 'RED', status: { in: ['NEW', 'ACKNOWLEDGED', 'WORKING'] }, rule: { module: 'T1' } }, orderBy: { raisedAt: 'desc' }, take: 10 }),
      this.prisma.legalPlanStep.findMany({ where: { projectCode: project, status: 'FILED' }, select: { planEnd: true } }),
      this.prisma.milestoneUpdate.findMany({ where: { projectCode: project, week: isoWeek(today) }, select: { code: true, status: true } }),
    ]);
    const L = ms.filter((m) => m.applicable);
    const due = L.filter((m) => m.due && m.plannedOn);
    const onTime = due.filter((m) => m.color === 'GREEN' || (m.color === 'DONE' && (m.slip ?? 0) <= 0));
    const critical = L.filter((m) => m.critical).sort((a, b) => (a.criticalOrder ?? 0) - (b.criticalOrder ?? 0));
    const nextCritical = critical.find((m) => m.status !== 'DONE') ?? null;
    const criticalLate = Math.max(0, ...critical.filter((m) => m.status !== 'DONE').map((m) => m.slip ?? 0));
    const overdueLegal = L.filter((m) => m.overdueLegal).length;
    const filingsLate = steps.filter((s) => s.planEnd && day(s.planEnd)! < today).length;
    const complete = L.filter((m) => m.due);
    const mine = new Set(req.auth.positions);
    const stale = L.filter((m) => m.status !== 'DONE' && m.due && (m.staleDays === null || m.staleDays > 5));
    return {
      today, week: isoWeek(today),
      wbs: wbs && { code: wbs.code, version: wbs.version, name: wbs.name },
      hasBaseline: L.some((m) => m.plannedOn),
      kpi: {
        onTimePct: due.length ? Math.round((onTime.length / due.length) * 100) : null, onTime: onTime.length, dueCount: due.length,
        criticalLate, decisive: nextCritical && { id: nextCritical.id, code: nextCritical.code, defCode: nextCritical.defCode, name: nextCritical.name, plannedOn: nextCritical.plannedOn },
        overdue: { total: overdueLegal + filingsLate + L.filter((m) => m.overdueCommit).length, legal: overdueLegal, filings: filingsLate, commitments: L.filter((m) => m.overdueCommit).length },
        completeness: complete.length ? Math.round((complete.filter((m) => m.complete).length / complete.length) * 100) : null,
      },
      critical: { done: critical.filter((m) => m.status === 'DONE').length, total: critical.length, next: nextCritical && nextCritical.code, rows: critical },
      late: L.filter((m) => m.color === 'RED' || m.color === 'YELLOW').sort((a, b) => (b.slip ?? 0) - (a.slip ?? 0)),
      upcoming: L.filter((m) => m.status !== 'DONE' && m.plannedOn && m.plannedOn >= today && Date.parse(m.plannedOn) - Date.parse(today) <= 30 * 86_400_000).sort((a, b) => a.plannedOn!.localeCompare(b.plannedOn!)),
      weekly: {
        week: isoWeek(today), updates,
        mineNotUpdated: stale.filter((m) => m.ownerPosition && mine.has(m.ownerPosition)).length,
        notUpdated: stale.length,
        staleForecast: L.filter((m) => m.status !== 'DONE' && m.staleDays !== null && m.staleDays > 5).length,
      },
      report: report && { weekOf: day(report.weekOf), status: report.status, submittedAt: report.submittedAt, decidedAt: report.decidedAt },
      alerts: alerts.map((a) => ({ id: a.id, code: a.code, content: a.content, raisedAt: a.raisedAt })),
      gates: ['G2', 'G3'].map((g) => {
        const G = L.filter((m) => m.gates.some((x) => x.startsWith(`${g} `)));
        return { gate: g, met: G.filter((m) => m.status === 'DONE' || !m.applicable).length, total: G.length, rows: G.map((m) => ({ id: m.id, code: m.code, name: m.name, color: m.color, statusLabel: m.statusLabel })) };
      }),
      phases: LEGAL_PHASES.map((p) => ({ code: p.code, name: p.name, light: phaseLight(ms.filter((m) => m.phase === p.code)), milestones: ms.filter((m) => m.phase === p.code).length })),
    };
  }

  /** SCR-CM-03 «Tổng quan dự án»: KPI cards, the seven phase lights, milestones needing attention and my counters. */
  @Get('front')
  @UseGuards(AccessTokenGuard)
  async front(@Param('project') project: string, @Req() req: AuthedRequest) {
    const today = vnDay(new Date());
    const [ms, p, contracts, alerts, updates, docs, exts] = await Promise.all([
      this.ms.states(project, today),
      this.prisma.project.findUnique({ where: { code: project }, select: { totalInvestment: true, name: true, displayName: true, location: true, startsOn: true, endsOn: true, t1On: true, investorName: true, investor: { select: { name: true } } } }),
      this.prisma.contract.findMany({ where: { projectCode: project }, select: { value: true, appendixValue: true } }),
      this.prisma.alert.findMany({ where: { projectCode: project, status: { in: ['NEW', 'ACKNOWLEDGED', 'WORKING'] } }, orderBy: { raisedAt: 'desc' }, include: { rule: { select: { name: true } } } }),
      can(req.auth, 'pm.report.approve') ? this.prisma.milestoneUpdate.count({ where: { projectCode: project, status: 'PENDING', createdById: { not: req.auth.sub } } }) : 0,
      can(req.auth, 'pm.legal.approve') ? this.prisma.projectDocument.count({ where: { projectCode: project, approval: 'PENDING', createdById: { not: req.auth.sub } } }) : 0,
      can(req.auth, 'pm.legal.approve') ? this.prisma.legalExtension.count({ where: { projectCode: project, status: 'PENDING', requestedById: { not: req.auth.sub } } }) : 0,
    ]);
    if (!p) throw new NotFoundException('Không tìm thấy dự án.');
    const L = ms.filter((m) => m.applicable);
    const critical = L.filter((m) => m.critical);
    const committed = contracts.reduce((n, c) => n + Number(c.value) + Number(c.appendixValue ?? 0), 0);
    const tmdt = p.totalInvestment ? Number(p.totalInvestment) : null;
    const red = alerts.filter((a) => a.level === 'RED');
    const returned = await this.prisma.milestoneUpdate.count({ where: { projectCode: project, status: 'RETURNED', createdById: req.auth.sub } });
    // Their project card: who invests, where, the money, the dates and who runs it here.
    const [director, works, lots] = await Promise.all([
      this.prisma.positionHolder.findFirst({ where: { positionCode: 'HOME-PMO-01', OR: [{ projectCode: project }, { projectCode: null }], endsOn: null }, orderBy: { projectCode: { sort: 'asc', nulls: 'last' } }, select: { user: { select: { fullName: true } } } }),
      this.prisma.work.count({ where: { projectCode: project } }),
      this.prisma.lot.count({ where: { projectCode: project } }),
    ]);
    const money = can(req.auth, 'pm.contracts.view', 'fin.view');
    // Their card: planned % counts milestones whose Concept date has come; none until the Concept is set.
    const planned = L.some((m) => m.plannedOn) ? L.filter((m) => m.plannedOn && m.plannedOn <= today).length : null;
    const share = (n: number | null) => (n === null || !L.length ? null : Math.round((n / L.length) * 10000) / 100);
    const phases = LEGAL_PHASES.map((ph) => {
      const P = ms.filter((m) => m.phase === ph.code && m.applicable);
      const light = phaseLight(P);
      const late = P.filter((m) => m.overdueLegal || m.overdueCommit).length;
      const text = light === 'RED' ? (P.some((m) => m.overdueLegal) ? 'Quá hạn luật định' : 'Chậm kế hoạch') : light === 'YELLOW' ? 'Có nguy cơ chậm' : light === 'GREEN' ? 'Đúng kế hoạch' : light === 'DONE' ? 'Hoàn thành' : light === 'NO_DATA' ? 'Chưa có dữ liệu' : '';
      return { code: ph.code, name: ph.name, light, text, late, done: P.filter((m) => m.status === 'DONE').length, total: P.length, current: light !== 'DONE' && P.some((m) => m.status !== 'NOT_STARTED' || m.color === 'RED' || m.color === 'YELLOW' || m.color === 'GREEN'), milestones: P.map((m) => m.code) };
    });
    const worst = phases.find((x) => x.light === 'RED') ?? phases.find((x) => x.light === 'YELLOW') ?? phases.filter((x) => x.current).at(-1);
    const info = {
      code: project, name: p.displayName ?? p.name, entity: p.investor?.name ?? null, investor: p.investorName ? `${p.investorName} (Nhà đầu tư)` : p.investor?.name ?? null, location: p.location, director: director?.user.fullName ?? null,
      tmdt: money ? tmdt : null, contracts: money ? committed : null, startsOn: day(p.t1On ?? p.startsOn), endsOn: day(p.endsOn), works, lots,
      planned: share(planned), actual: share(L.filter((m) => m.status === 'DONE').length),
      status: worst ? { text: `${worst.name} · ${worst.text || 'Đang thực hiện'}${worst.late ? ` — ${worst.late} mốc quá hạn` : ''}`, light: worst.light } : null,
    };
    return {
      today,
      info,
      kpi: {
        done: L.filter((m) => m.status === 'DONE').length, total: L.length, criticalDone: critical.filter((m) => m.status === 'DONE').length, criticalTotal: critical.length,
        overdue: L.filter((m) => m.overdueLegal || m.overdueCommit).length, overdueLegal: L.filter((m) => m.overdueLegal).length, overdueCommit: L.filter((m) => m.overdueCommit).length,
        commitment: can(req.auth, 'pm.contracts.view', 'fin.view') ? { committed, tmdt, pct: tmdt ? Math.round((committed / tmdt) * 1000) / 10 : null } : null,
        red: red.length, open: alerts.length, unassigned: alerts.filter((a) => !a.assigneeId).length, redUnassigned: red.filter((a) => !a.assigneeId).length,
      },
      phases,
      // Their table: every critical milestone, done or not, then the late and due-soon ones.
      attention: L.filter((m) => m.critical || (m.status !== 'DONE' && (m.color === 'RED' || m.color === 'YELLOW' || (m.plannedOn && Date.parse(m.plannedOn) - Date.parse(today) <= 30 * 86_400_000)))).slice(0, 15),
      mine: { checks: updates, approvals: docs + exts, returned, alerts: alerts.filter((a) => a.assigneeId === req.auth.sub).length },
      redAlerts: red.slice(0, 8).map((a) => ({ id: a.id, code: a.code, content: a.content, rule: a.rule.name, objectLabel: a.objectLabel, dueOn: day(a.dueOn), assigned: !!a.assigneeId })),
      openAlerts: alerts.slice(0, 50).map((a) => ({ id: a.id, code: a.code, level: a.level, content: a.content, objectLabel: a.objectLabel, dueOn: day(a.dueOn), assigned: !!a.assigneeId })),
    };
  }

  // ---- update batches (SCR-T1-06)

  @Get('milestone-updates')
  @UseGuards(AccessTokenGuard)
  async updates(@Param('project') project: string, @Req() req: AuthedRequest) {
    const [rows, ms] = await Promise.all([
      this.prisma.milestoneUpdate.findMany({ where: { projectCode: project }, orderBy: { createdAt: 'desc' }, include: { _count: { select: { lines: true } } } }),
      this.ms.states(project),
    ]);
    const people = await this.names(rows.map((r) => r.createdById));
    const open = ms.filter((m) => m.applicable && m.status !== 'DONE');
    // The milestone page calls a forecast stale after 5 working days without an update; the cards use the same rule.
    const stale = (m: (typeof ms)[number]) => m.staleDays === null || m.staleDays > 5;
    return {
      today: vnDay(new Date()), week: isoWeek(vnDay(new Date())),
      cards: {
        mineDue: open.filter((m) => m.due && !!m.ownerPosition && req.auth.positions.includes(m.ownerPosition) && stale(m)).length,
        staleForecast: open.filter((m) => !!m.forecastOn && stale(m)).length,
      },
      items: rows.map((r) => ({ id: r.id, code: r.code, kind: r.kind, week: r.week, dataOn: day(r.dataOn), status: r.status, lines: r._count.lines, by: r.createdById ? people.get(r.createdById) ?? null : null, mine: r.createdById === req.auth.sub, appliedAt: r.appliedAt, createdAt: r.createdAt })),
      canCreate: can(req.auth, 'pm.progress.update'), canApprove: can(req.auth, 'pm.report.approve'),
    };
  }

  @Post('milestone-updates')
  @Need('pm.progress.update')
  async createUpdate(@Param('project') project: string, @Body(body(NewUpdate)) dto: NewUpdate, @Req() req: AuthedRequest) {
    const today = vnDay(new Date());
    if (dto.dataOn > today) throw new BadRequestException('Ngày số liệu không được sau hôm nay.');
    const week = dto.kind === 'WEEKLY' ? isoWeek(dto.dataOn) : null;
    const n = await this.prisma.milestoneUpdate.count({ where: { projectCode: project } });
    const short = await this.shortCode(project);
    const u = await this.prisma.milestoneUpdate.create({ data: { projectCode: project, code: `CN-${short}-${week ?? dto.dataOn.replace(/-/g, '')}-${String(n + 1).padStart(2, '0')}`, kind: dto.kind, week, dataOn: date(dto.dataOn)!, note: dto.note ?? '', createdById: req.auth.sub } });
    if (dto.prefill && dto.prefill !== 'NONE') {
      const held = new Set((await this.prisma.milestoneUpdateLine.findMany({ where: { update: { projectCode: project, status: { in: ['DRAFT', 'PENDING', 'RETURNED'] } } }, select: { milestoneId: true } })).map((l) => l.milestoneId));
      const ms = (await this.ms.states(project, dto.dataOn)).filter((m) => m.applicable && m.status !== 'DONE' && m.due && !held.has(m.id) && (dto.prefill === 'ALL' || (m.ownerPosition && req.auth.positions.includes(m.ownerPosition))));
      await this.prisma.milestoneUpdateLine.createMany({ data: ms.map((m) => ({ updateId: u.id, milestoneId: m.id, unchanged: true })) });
    }
    return { id: u.id, code: u.code };
  }

  @Get('milestone-updates/:id')
  @UseGuards(AccessTokenGuard)
  async getUpdate(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const u = await this.mustUpdate(project, id);
    const ms = new Map((await this.ms.states(project, day(u.dataOn)!)).map((m) => [m.id, m]));
    const lines = await this.prisma.milestoneUpdateLine.findMany({ where: { updateId: id } });
    const docs = new Map((await this.prisma.projectDocument.findMany({ where: { id: { in: lines.flatMap((l) => (l.proofId ? [l.proofId] : [])) } }, select: { id: true, number: true, code: true, approval: true } })).map((d) => [d.id, d]));
    const people = await this.names([u.createdById, u.decidedById]);
    const editable = (u.status === 'DRAFT' || u.status === 'RETURNED') && u.createdById === req.auth.sub;
    return {
      id: u.id, code: u.code, kind: u.kind, week: u.week, dataOn: day(u.dataOn), note: u.note, status: u.status, decisionNote: u.decisionNote, appliedAt: u.appliedAt,
      by: u.createdById ? people.get(u.createdById) ?? null : null, decidedBy: u.decidedById ? people.get(u.decidedById) ?? null : null,
      lines: lines.map((l) => {
        const m = ms.get(l.milestoneId)!;
        const proof = l.proofId ? docs.get(l.proofId) : null;
        const lineIn = { unchanged: l.unchanged, status: l.status, forecastOn: day(l.forecastOn), actualStartOn: day(l.actualStartOn), actualOn: day(l.actualOn), proof: !!(l.proofId ?? m.proof), reason: l.reason, cause: l.cause, noForecastReason: l.noForecastReason, reliability: l.reliability };
        return {
          id: l.id, milestoneId: l.milestoneId, code: m.code, name: m.name, color: m.color, current: { status: m.status, forecastOn: m.forecastOn, actualStartOn: m.actualStartOn, actualOn: m.actualOn, proof: m.proof },
          ...lineIn, proofId: l.proofId, proofLabel: proof ? proof.number || proof.code : null, proofPending: proof ? proof.approval !== 'APPROVED' : false, issues: l.issues, before: l.before,
          problems: u.status === 'APPROVED' ? [] : lineProblems(lineIn, { status: m.status, forecastOn: m.forecastOn, actualStartOn: m.actualStartOn, actualOn: m.actualOn, proofId: m.proof?.id ?? null }, u.kind, day(u.dataOn)!),
        };
      }),
      canEdit: editable,
      canDecide: u.status === 'PENDING' && can(req.auth, 'pm.report.approve') && u.createdById !== req.auth.sub,
    };
  }

  @Put('milestone-updates/:id/lines')
  @Need('pm.progress.update')
  async setLines(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Body(body(LinesDto)) dto: LinesDto, @Req() req: AuthedRequest) {
    const u = await this.mustUpdate(project, id);
    if ((u.status !== 'DRAFT' && u.status !== 'RETURNED') || u.createdById !== req.auth.sub) throw new ConflictException('Chỉ người lập sửa lần cập nhật còn nháp hoặc bị trả lại.');
    const ids = dto.lines.map((l) => l.milestoneId);
    if ((await this.prisma.projectMilestone.count({ where: { projectCode: project, id: { in: ids } } })) !== new Set(ids).size) throw new BadRequestException('Mốc không thuộc dự án.');
    const held = await this.prisma.milestoneUpdateLine.findFirst({ where: { milestoneId: { in: ids }, updateId: { not: id }, update: { projectCode: project, status: { in: ['DRAFT', 'PENDING', 'RETURNED'] } } }, include: { update: { select: { code: true } }, milestone: { select: { code: true } } } });
    if (held) throw new ConflictException(`Mốc ${held.milestone.code} đang nằm trong lần cập nhật ${held.update.code}.`);
    await this.prisma.$transaction([
      this.prisma.milestoneUpdateLine.deleteMany({ where: { updateId: id } }),
      this.prisma.milestoneUpdateLine.createMany({ data: dto.lines.map((l) => ({ updateId: id, milestoneId: l.milestoneId, unchanged: l.unchanged ?? false, status: l.status ?? null, forecastOn: date(l.forecastOn) ?? null, noForecastReason: l.noForecastReason ?? '', actualStartOn: date(l.actualStartOn) ?? null, actualOn: date(l.actualOn) ?? null, proofId: l.proofId ?? null, reason: l.reason ?? '', cause: l.cause ?? null, issues: l.issues ?? '', reliability: l.reliability ?? 'NHAP_TRUC_TIEP' })) }),
    ]);
    return { ok: true };
  }

  @Post('milestone-updates/:id/submit')
  @Need('pm.progress.update')
  async submit(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const u = await this.mustUpdate(project, id);
    if ((u.status !== 'DRAFT' && u.status !== 'RETURNED') || u.createdById !== req.auth.sub) throw new ConflictException('Chỉ người lập gửi lần cập nhật còn nháp hoặc bị trả lại.');
    const d = await this.getUpdate(project, id, req);
    if (!d.lines.length) throw new BadRequestException('Lần cập nhật chưa có dòng mốc nào.');
    const bad = d.lines.find((l) => l.problems.length);
    if (bad) throw new BadRequestException(`${bad.code}: ${bad.problems[0]}`);
    await this.prisma.milestoneUpdate.update({ where: { id }, data: { status: 'PENDING', submittedAt: new Date() } });
    return { status: 'PENDING' };
  }

  /** «Kiểm tra đạt và áp dụng»: someone other than the preparer checks it; the lines then become the milestones' state. */
  @Post('milestone-updates/:id/approve')
  @Need('pm.report.approve')
  async approve(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Body(body(NoteDto)) dto: NoteDto, @Req() req: AuthedRequest) {
    const u = await this.mustUpdate(project, id);
    if (u.status !== 'PENDING') throw new ConflictException('Lần cập nhật không chờ kiểm tra.');
    if (u.createdById === req.auth.sub) throw new ForbiddenException('Người lập không tự kiểm tra lần cập nhật của mình.');
    const lines = await this.prisma.milestoneUpdateLine.findMany({ where: { updateId: id }, include: { milestone: true } });
    const pendingProof = lines.filter((l) => l.proofId);
    if (pendingProof.length && (await this.prisma.projectDocument.count({ where: { id: { in: pendingProof.map((l) => l.proofId!) }, approval: { not: 'APPROVED' } } }))) throw new ConflictException('Có văn bản chứng minh còn chờ kiểm tra trong sổ văn bản.');
    const at = new Date();
    await this.prisma.$transaction([
      ...lines.map((l) => this.prisma.milestoneUpdateLine.update({ where: { id: l.id }, data: { before: { status: l.milestone.status, forecastOn: day(l.milestone.forecastOn), actualOn: day(l.milestone.actualOn) } } })),
      ...lines.map((l) => this.prisma.projectMilestone.update({
        where: { id: l.milestoneId },
        data: l.unchanged ? { lastUpdateAt: at } : {
          lastUpdateAt: at, reliability: l.reliability,
          ...(l.status ? { status: l.status } : {}), ...(l.forecastOn ? { forecastOn: l.forecastOn } : {}), ...(l.noForecastReason ? { noForecastReason: l.noForecastReason } : {}),
          ...(l.actualStartOn ? { actualStartOn: l.actualStartOn } : {}), ...(l.actualOn ? { actualOn: l.actualOn } : {}), ...(l.proofId ? { proofId: l.proofId } : {}),
          ...(l.status && l.status !== 'DONE' && l.milestone.status === 'DONE' ? { actualOn: null } : {}),
        },
      })),
      this.prisma.milestoneUpdate.update({ where: { id }, data: { status: 'APPROVED', decidedById: req.auth.sub, decidedAt: at, appliedAt: at, decisionNote: dto.note ?? '' } }),
    ]);
    return { status: 'APPROVED' };
  }

  @Post('milestone-updates/:id/return')
  @Need('pm.report.approve')
  async giveBack(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Body(body(NoteDto)) dto: NoteDto, @Req() req: AuthedRequest) {
    const u = await this.mustUpdate(project, id);
    if (u.status !== 'PENDING') throw new ConflictException('Lần cập nhật không chờ kiểm tra.');
    if (!dto.note?.trim()) throw new BadRequestException('Ghi lý do trả lại.');
    await this.prisma.milestoneUpdate.update({ where: { id }, data: { status: 'RETURNED', decidedById: req.auth.sub, decidedAt: new Date(), decisionNote: dto.note } });
    return { status: 'RETURNED' };
  }

  @Post('milestone-updates/:id/cancel')
  @Need('pm.progress.update')
  async cancel(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const u = await this.mustUpdate(project, id);
    if (u.status === 'APPROVED' || u.status === 'CANCELLED') throw new ConflictException('Lần cập nhật đã áp dụng hoặc đã hủy.');
    if (u.createdById !== req.auth.sub) throw new ForbiddenException('Chỉ người lập hủy được.');
    await this.prisma.milestoneUpdate.update({ where: { id }, data: { status: 'CANCELLED' } });
    return { status: 'CANCELLED' };
  }

  // ---- work breakdown (SCR-T1-02)

  @Get('wbs')
  @UseGuards(AccessTokenGuard)
  async wbs(@Param('project') project: string, @Query('version') v: string | undefined, @Req() req: AuthedRequest) {
    const versions = await this.prisma.wbsVersion.findMany({ where: { projectCode: project }, orderBy: { version: 'desc' }, include: { _count: { select: { nodes: true } } } });
    const pick = versions.find((x) => String(x.version) === v) ?? versions.find((x) => x.status === 'APPROVED') ?? versions[0] ?? null;
    const nodes = pick ? await this.prisma.wbsNode.findMany({ where: { versionId: pick.id }, orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] }) : [];
    const ms = await this.ms.states(project);
    const seats = new Map((await this.prisma.position.findMany({ select: { code: true, title: true } })).map((p) => [p.code, p.title]));
    const order = ['RED', 'YELLOW', 'NO_DATA', 'GREEN', 'NOT_DUE', 'DONE', 'NOT_APPLICABLE'];
    return {
      versions: versions.map((x) => ({ id: x.id, code: x.code, name: x.name, version: x.version, status: x.status, nodes: x._count.nodes, changeReason: x.changeReason, decidedAt: x.decidedAt, createdAt: x.createdAt })),
      current: pick && { id: pick.id, code: pick.code, version: pick.version, status: pick.status, name: pick.name },
      nodes: nodes.map((n) => {
        const mine = ms.filter((m) => m.wbsCode === n.code || (n.level === 1 && m.wbsCode?.startsWith(`${n.code}.`)));
        const plans = mine.flatMap((m) => [m.plannedOn, m.forecastOn, m.actualOn]).filter((x): x is string => !!x).sort();
        return { id: n.id, code: n.code, name: n.name, level: n.level, parentCode: n.parentCode, phase: n.phase, owner: n.ownerPosition ? seats.get(n.ownerPosition) ?? n.ownerPosition : null, ownerPosition: n.ownerPosition, description: n.description, tasks: n.tasks, milestones: mine.length, from: plans[0] ?? null, to: plans.at(-1) ?? null, worst: mine.map((m) => m.color).sort((a, b) => order.indexOf(a) - order.indexOf(b))[0] ?? null };
      }),
      counters: { level1: nodes.filter((n) => n.level === 1).length, level2: nodes.filter((n) => n.level === 2).length, milestones: ms.filter((m) => m.applicable).length, unplaced: ms.filter((m) => m.applicable && !nodes.some((n) => n.code === m.wbsCode && n.level === 2)).length },
      canEdit: can(req.auth, 'pm.plan.edit'), canApprove: can(req.auth, 'pm.plan.baseline'),
    };
  }

  /** A draft version: a copy of the effective one, or the NOXH template when the project has none. */
  @Post('wbs')
  @Need('pm.plan.edit')
  async newWbs(@Param('project') project: string, @Body(body(NewWbs)) dto: NewWbs, @Req() req: AuthedRequest) {
    if (await this.prisma.wbsVersion.count({ where: { projectCode: project, status: { in: ['DRAFT', 'PENDING'] } } })) throw new ConflictException('Đã có một phiên bản đang soạn hoặc chờ duyệt.');
    const last = await this.prisma.wbsVersion.findFirst({ where: { projectCode: project }, orderBy: { version: 'desc' }, include: { nodes: true } });
    const effective = await this.effectiveWbs(project);
    if (effective && !dto.changeReason?.trim()) throw new BadRequestException('Ghi lý do điều chỉnh cơ cấu công việc.');
    const short = await this.shortCode(project);
    const version = (last?.version ?? 0) + 1;
    const base = effective ? await this.prisma.wbsNode.findMany({ where: { versionId: effective.id } }) : null;
    const tpl = base ? null : await this.prisma.wbsTemplateNode.findMany({ where: { template: 'MAU-WBS-NOXH' }, orderBy: { sortOrder: 'asc' } });
    const nodes = base ? base.map(({ id: _i, versionId: _v, sourceId: _s, ...n }) => n) : tpl!.map((t) => ({ code: `${short}.${t.code}`, name: t.name, level: t.level, parentCode: t.parentCode ? `${short}.${t.parentCode}` : null, phase: t.phase, ownerPosition: null, description: '', tasks: t.tasks, sortOrder: t.sortOrder }));
    const w = await this.prisma.wbsVersion.create({ data: { projectCode: project, code: `WBS-${short}-V${version}`, name: `Cơ cấu công việc — bản ${version}`, template: base ? effective!.template : 'MAU-WBS-NOXH', version, changeReason: dto.changeReason ?? '', createdById: req.auth.sub, nodes: { create: nodes } } });
    return { id: w.id, version };
  }

  @Post('wbs/:id/nodes')
  @Need('pm.plan.edit')
  async addNode(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Body(body(NodeDto)) dto: NodeDto) {
    const w = await this.draftWbs(project, id);
    const level = dto.code.split('.').length - 1;
    const parentCode = level === 2 ? dto.code.split('.').slice(0, 2).join('.') : null;
    if (parentCode && !(await this.prisma.wbsNode.findFirst({ where: { versionId: w.id, code: parentCode } }))) throw new BadRequestException('Chưa có nút cha.');
    const ever = await this.prisma.wbsNode.findFirst({ where: { code: dto.code, version: { projectCode: project } } });
    if (ever && ever.versionId === w.id) throw new ConflictException('Mã nút đã có.');
    if (ever && ever.name !== dto.name) throw new ConflictException('Mã nút đã dùng cho nút khác ở phiên bản trước, không dùng lại.');
    const n = await this.prisma.wbsNode.create({ data: { versionId: w.id, code: dto.code, name: dto.name, level, parentCode, phase: dto.phase ?? null, ownerPosition: dto.ownerPosition ?? null, description: dto.description ?? '', tasks: dto.tasks ?? [], sortOrder: 9999 } });
    return { id: n.id };
  }

  @Patch('wbs/:id/nodes/:nodeId')
  @Need('pm.plan.edit')
  async editNode(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Param('nodeId', ParseUUIDPipe) nodeId: string, @Body(body(NodeDto)) dto: NodeDto) {
    const w = await this.draftWbs(project, id);
    const { code: _c, ...data } = dto;
    await this.prisma.wbsNode.updateMany({ where: { id: nodeId, versionId: w.id }, data });
    return { ok: true };
  }

  @Delete('wbs/:id/nodes/:nodeId')
  @Need('pm.plan.edit')
  async dropNode(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Param('nodeId', ParseUUIDPipe) nodeId: string) {
    const w = await this.draftWbs(project, id);
    const n = await this.prisma.wbsNode.findFirst({ where: { id: nodeId, versionId: w.id } });
    if (!n) throw new NotFoundException('Không tìm thấy nút.');
    if (await this.prisma.wbsNode.count({ where: { versionId: w.id, parentCode: n.code } })) throw new ConflictException('Nút còn nút con.');
    if (await this.prisma.projectMilestone.count({ where: { projectCode: project, wbsCode: n.code, applicable: true } })) throw new ConflictException('Nút còn mốc áp dụng; chuyển mốc sang nút khác trước.');
    await this.prisma.wbsNode.delete({ where: { id: nodeId } });
    return { ok: true };
  }

  @Post('wbs/:id/submit')
  @Need('pm.plan.edit')
  async submitWbs(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string) {
    await this.draftWbs(project, id);
    const unplaced = await this.prisma.projectMilestone.findMany({ where: { projectCode: project, applicable: true }, select: { code: true, wbsCode: true, ownerPosition: true } });
    const leaves = new Set((await this.prisma.wbsNode.findMany({ where: { versionId: id, level: 2 }, select: { code: true } })).map((n) => n.code));
    const bad = unplaced.find((m) => !m.wbsCode || !leaves.has(m.wbsCode));
    if (bad) throw new BadRequestException(`Mốc ${bad.code} chưa gắn nút lá.`);
    await this.prisma.wbsVersion.update({ where: { id }, data: { status: 'PENDING' } });
    return { status: 'PENDING' };
  }

  @Post('wbs/:id/approve')
  @Need('pm.plan.baseline')
  async approveWbs(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const w = await this.prisma.wbsVersion.findFirst({ where: { id, projectCode: project } });
    if (!w || w.status !== 'PENDING') throw new ConflictException('Phiên bản không chờ duyệt.');
    if (w.createdById === req.auth.sub) throw new ForbiddenException('Người lập không tự duyệt cơ cấu công việc.');
    await this.prisma.$transaction([
      this.prisma.wbsVersion.updateMany({ where: { projectCode: project, status: 'APPROVED' }, data: { status: 'REPLACED' } }),
      this.prisma.wbsVersion.update({ where: { id }, data: { status: 'APPROVED', decidedById: req.auth.sub, decidedAt: new Date() } }),
    ]);
    return { status: 'APPROVED' };
  }

  @Get('milestone-library')
  @UseGuards(AccessTokenGuard)
  library() {
    return this.prisma.milestoneDef.findMany({ orderBy: { sortOrder: 'asc' } });
  }

  private async effectiveWbs(project: string) {
    return this.prisma.wbsVersion.findFirst({ where: { projectCode: project, status: 'APPROVED' }, orderBy: { version: 'desc' } });
  }
  private async draftWbs(project: string, id: string) {
    const w = await this.prisma.wbsVersion.findFirst({ where: { id, projectCode: project } });
    if (!w) throw new NotFoundException('Không tìm thấy phiên bản.');
    if (w.status !== 'DRAFT') throw new ConflictException('Chỉ sửa được phiên bản nháp.');
    return w;
  }
  private async shortCode(project: string) {
    const p = await this.prisma.project.findUnique({ where: { code: project }, select: { shortName: true } });
    if (!p) throw new NotFoundException('Không tìm thấy dự án.');
    return (p.shortName || `DA${project}`).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || `DA${project}`;
  }
  private async must(project: string, id: string) {
    const m = await this.prisma.projectMilestone.findFirst({ where: { id, projectCode: project } });
    if (!m) throw new NotFoundException('Không tìm thấy mốc.');
    return m;
  }
  private async mustUpdate(project: string, id: string) {
    const u = await this.prisma.milestoneUpdate.findFirst({ where: { id, projectCode: project } });
    if (!u) throw new NotFoundException('Không tìm thấy lần cập nhật.');
    return u;
  }
  private async names(ids: (string | null)[]) {
    const list = [...new Set(ids.filter((i): i is string => !!i))];
    const users = list.length ? await this.prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, fullName: true } }) : [];
    return new Map(users.map((u) => [u.id, u.fullName]));
  }
}
