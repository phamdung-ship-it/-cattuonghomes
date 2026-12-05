import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import type { Response } from 'express';
import { zipSync } from 'fflate';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { readBytes } from '../files/storage';
import type { LegalItemKind, LegalPlanStatus, Prisma } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { WorkCalendar } from '../schedule/calendar';
import { day } from '../schedule/schedule.service';
import { DOC_KINDS, ISSUE_KINDS, itemFacts, makesCycle, overview, PHASE_CODES, schedule, stepFacts, type FactItem, type FactStep, type PlanStep } from './rules';

export const LEGAL_ITEM_OWNER = 'legalitem';
const STATUSES: LegalPlanStatus[] = ['TODO', 'PREPARING', 'FILED', 'DONE', 'SKIPPED'];
const KINDS: LegalItemKind[] = ['DRAFT', 'INPUT', 'RESULT'];
const date = (v: string | null | undefined) => (v === undefined ? undefined : v ? new Date(`${v}T00:00:00Z`) : null);

class StepFields {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 500) name?: string;
  @IsOptional() @IsIn(PHASE_CODES) phase?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) sheet?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) section?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 20) seq?: string | null;
  @IsOptional() @IsIn(STATUSES) status?: LegalPlanStatus;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) agency?: string;
  @IsOptional() @IsString() @Length(0, 40) ownerPosition?: string | null;
  @IsOptional() @IsString() @Length(0, 40) procedureCode?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(3650) prepDays?: number;
  @IsOptional() @IsInt() @Min(0) @Max(3650) procDays?: number;
  @IsOptional() @IsBoolean() workdays?: boolean;
  @IsOptional() @IsBoolean() fixed?: boolean;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 4000) note?: string;
  @IsOptional() @IsDateString({ strict: true }) planStart?: string | null;
  @IsOptional() @IsDateString({ strict: true }) planSubmit?: string | null;
  @IsOptional() @IsDateString({ strict: true }) planEnd?: string | null;
  @IsOptional() @IsDateString({ strict: true }) actualStart?: string | null;
  @IsOptional() @IsDateString({ strict: true }) actualSubmit?: string | null;
  @IsOptional() @IsDateString({ strict: true }) actualEnd?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsUUID('all', { each: true }) deps?: string[];
}
class NewStep extends StepFields {
  @Transform(trim) @IsString() @Length(1, 500) declare name: string;
  @IsIn(PHASE_CODES) declare phase: string;
}

const PAPER_FORMS = ['ORIGINAL', 'COPY', 'PHOTO', 'SCAN'];

class ItemFields {
  @IsOptional() @IsIn(KINDS) kind?: LegalItemKind;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 1000) name?: string;
  @IsOptional() @IsBoolean() required?: boolean;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 2000) basis?: string;
  @IsOptional() @IsIn(Object.keys(DOC_KINDS)) docKind?: string | null;
  @IsOptional() @IsBoolean() notApplicable?: boolean;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) refText?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) docNumber?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) issuer?: string;
  @IsOptional() @IsDateString({ strict: true }) issuedOn?: string | null;
  @IsOptional() @IsIn([...PAPER_FORMS, null]) paperForm?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 2000) note?: string;
  @IsOptional() @IsDateString({ strict: true }) dueOn?: string | null;
  @IsOptional() @IsBoolean() supplement?: boolean;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 2000) reason?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) requestedBy?: string;
  @IsOptional() @IsDateString({ strict: true }) startOn?: string | null;
}
class NewItem extends ItemFields {
  @IsIn(KINDS) declare kind: LegalItemKind;
  @Transform(trim) @IsString() @Length(1, 1000) declare name: string;
}

class ScheduleDto {
  @IsIn(['PLAN', 'ACTUAL', 'BASELINE']) mode!: 'PLAN' | 'ACTUAL' | 'BASELINE';
  @IsOptional() @IsDateString({ strict: true }) start?: string;
}
class IssueDto {
  @IsUUID() stepId!: string;
  @IsOptional() @IsUUID() itemId?: string | null;
  @IsOptional() @IsIn(Object.keys(ISSUE_KINDS)) issueKind?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 2000) issueText?: string;
}
class ExtensionDto {
  @IsUUID() stepId!: string;
  @IsOptional() @IsUUID() itemId?: string | null;
  @IsDateString({ strict: true }) newDue!: string;
  @Transform(trim) @IsString() @Length(5, 2000, { message: 'Ghi lý do gia hạn (ít nhất 5 ký tự).' }) reason!: string;
}
class DecideDto {
  @IsBoolean() approve!: boolean;
  @IsOptional() @IsDateString({ strict: true }) newDue?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 2000) note?: string;
}
class DoneDto {
  @IsBoolean() done!: boolean;
}

/** SCR-T5-22…24: the project's legal plan, its papers and the extensions asked for. */
@Controller('projects/:project/legal-plan')
export class LegalPlanController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @UseGuards(AccessTokenGuard)
  async plan(@Param('project') project: string, @Req() req: AuthedRequest) {
    const x = await this.load(project, req);
    return { today: x.today, steps: x.steps, items: x.items, extensions: x.extensions, canEdit: x.canEdit, canApprove: x.canApprove, locks: x.locks };
  }

  @Get('overview')
  @UseGuards(AccessTokenGuard)
  async summary(@Param('project') project: string, @Req() req: AuthedRequest) {
    const x = await this.load(project, req);
    const drafts = await this.prisma.legalPlanDraft.findMany({ where: { projectCode: project, status: 'DRAFT' }, select: { id: true, stepId: true, subject: true }, orderBy: { updatedAt: 'desc' } });
    return { ...overview(x.steps as FactStep[], x.items as FactItem[], x.today, x.extensions.filter((e) => e.status === 'PENDING').length, drafts), canEdit: x.canEdit, canApprove: x.canApprove };
  }

  @Get('steps/:id')
  @UseGuards(AccessTokenGuard)
  async step(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const x = await this.load(project, req);
    const s = x.steps.find((v) => v.id === id);
    if (!s) throw new NotFoundException('Không tìm thấy công việc.');
    const name = new Map(x.steps.map((v) => [v.id, v]));
    return {
      ...s,
      depSteps: s.deps.map((d) => name.get(d)).filter(Boolean).map((d) => ({ id: d!.id, name: d!.name, status: d!.status })),
      nextSteps: x.steps.filter((v) => v.deps.includes(id)).map((d) => ({ id: d.id, name: d.name, status: d.status })),
      items: x.items.filter((i) => i.stepId === id),
      extensions: x.extensions.filter((e) => e.stepId === id),
      canEdit: x.canEdit, canApprove: x.canApprove,
    };
  }

  @Post('steps')
  @Need('pm.legal')
  async create(@Param('project') project: string, @Body(body(NewStep)) dto: NewStep) {
    await this.mustProject(project);
    const last = await this.prisma.legalPlanStep.aggregate({ where: { projectCode: project }, _max: { sortOrder: true } });
    const procedure = dto.procedureCode ? await this.prisma.legalProcedure.findUnique({ where: { code: dto.procedureCode } }) : null;
    if (dto.procedureCode && !procedure) throw new BadRequestException('Không có thủ tục mẫu này.');
    this.checkDates(dto);
    // `papers` details the names in `documents`; a name typed later on the library screen has no detail yet.
    const detail = new Map(((procedure?.papers ?? []) as { name: string; kind?: LegalItemKind; required?: boolean; basis?: string; docKind?: string | null }[]).map((p) => [p.name, p]));
    const papers = (procedure?.documents ?? []).map((name) => detail.get(name) ?? { name });
    const step = await this.prisma.$transaction(async (tx) => {
      const s = await tx.legalPlanStep.create({
        data: {
          ...(this.stepData(dto) as object), projectCode: project, name: dto.name, phase: dto.phase, sortOrder: (last._max.sortOrder ?? 0) + 10,
          agency: dto.agency ?? procedure?.authority ?? '', procDays: dto.procDays ?? procedure?.statutoryDays ?? 0, workdays: dto.workdays ?? (procedure ? !procedure.calendarDays : false),
        },
      });
      if (papers.length) await tx.legalPlanItem.createMany({ data: papers.map((p, i) => ({ stepId: s.id, name: p.name, kind: p.kind ?? 'INPUT', required: p.required ?? true, basis: p.basis ?? '', docKind: p.docKind ?? null, source: 'RULE', sortOrder: (i + 1) * 10 })) });
      return s;
    });
    if (dto.deps?.length) await this.setDeps(project, step.id, dto.deps);
    return { id: step.id };
  }

  @Patch('steps/:id')
  @Need('pm.legal')
  async update(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Body(body(StepFields)) dto: StepFields) {
    const s = await this.mustStep(project, id);
    const today = vnDay(new Date());
    const merged = { planStart: day(s.planStart), planSubmit: day(s.planSubmit), planEnd: day(s.planEnd), actualStart: day(s.actualStart), actualSubmit: day(s.actualSubmit), actualEnd: day(s.actualEnd), ...dto };
    // As the customer's app does: moving a step on fills the actual date it moved on, unless one is typed.
    if (dto.status && dto.status !== s.status) {
      if ((dto.status === 'PREPARING' || dto.status === 'FILED') && s.status === 'TODO' && !merged.actualStart) merged.actualStart = today;
      if (dto.status === 'FILED' && !merged.actualSubmit) merged.actualSubmit = today;
      if (dto.status === 'DONE' && !merged.actualEnd) merged.actualEnd = today;
    }
    this.checkDates(merged);
    if (dto.procedureCode && !(await this.prisma.legalProcedure.findUnique({ where: { code: dto.procedureCode } }))) throw new BadRequestException('Không có thủ tục mẫu này.');
    await this.prisma.legalPlanStep.update({ where: { id }, data: this.stepData({ ...dto, actualStart: merged.actualStart, actualSubmit: merged.actualSubmit, actualEnd: merged.actualEnd }) });
    if (dto.deps) await this.setDeps(project, id, dto.deps);
    const moved = await this.reschedule(project, 'PUSH', null);
    return { moved };
  }

  @Delete('steps/:id')
  @Need('pm.legal')
  async remove(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Query('reason') reason?: string) {
    const s = await this.mustStep(project, id);
    if (!reason?.trim() || reason.trim().length < 5) throw new BadRequestException('Ghi lý do xoá công việc (ít nhất 5 ký tự).');
    if (s.status !== 'TODO') throw new ConflictException('Chỉ xoá được công việc chưa làm. Công việc đã làm thì chuyển sang «Không thực hiện».');
    await this.prisma.legalPlanStep.delete({ where: { id } });
    return { ok: true };
  }

  /** «Lập kế hoạch», «Cập nhật theo thực tế», «Chốt kế hoạch gốc». */
  @Post('schedule')
  @Need('pm.legal', 'pm.legal.approve')
  async runSchedule(@Param('project') project: string, @Body(body(ScheduleDto)) dto: ScheduleDto, @Req() req: AuthedRequest) {
    await this.mustProject(project);
    if (dto.mode === 'BASELINE') {
      if (!can(req.auth, 'pm.legal.approve')) throw new ForbiddenException('Chỉ Giám đốc Khối, Trưởng phòng Quản lý dự án chốt kế hoạch gốc.');
      const steps = await this.prisma.legalPlanStep.findMany({ where: { projectCode: project }, select: { id: true, planStart: true, planEnd: true } });
      await this.prisma.$transaction([
        ...steps.map((s) => this.prisma.legalPlanStep.update({ where: { id: s.id }, data: { baselineStart: s.planStart, baselineEnd: s.planEnd } })),
        this.prisma.legalPlanLock.create({ data: { projectCode: project, lockedById: req.auth.sub, stepCount: steps.length, finish: steps.map((s) => s.planEnd).filter(Boolean).sort((a, b) => +a! - +b!).at(-1) ?? null } }),
      ]);
      return { mode: dto.mode, moved: 0, steps: steps.length, message: `Đã chốt kế hoạch gốc (${steps.length} bước)` };
    }
    if (!can(req.auth, 'pm.legal')) throw new ForbiddenException('Bạn không có quyền lập kế hoạch pháp lý.');
    if (dto.mode === 'PLAN' && !dto.start) throw new BadRequestException('Chọn ngày bắt đầu các bước chưa làm.');
    const moved = await this.reschedule(project, dto.mode, dto.start ?? null);
    return { mode: dto.mode, moved, message: `Đã ${dto.mode === 'PLAN' ? 'lập' : 'cập nhật'} kế hoạch — ${moved} bước đổi ngày` };
  }

  @Post('steps/:id/items')
  @Need('pm.legal')
  async addItem(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Body(body(NewItem)) dto: NewItem) {
    await this.mustStep(project, id);
    if (dto.supplement && !dto.reason?.trim()) throw new BadRequestException('Ghi lý do bổ sung hồ sơ.');
    const last = await this.prisma.legalPlanItem.aggregate({ where: { stepId: id }, _max: { sortOrder: true } });
    const i = await this.prisma.legalPlanItem.create({ data: { stepId: id, ...this.itemData(dto), kind: dto.kind, name: dto.name, sortOrder: (last._max.sortOrder ?? 0) + 10 } });
    return { id: i.id };
  }

  @Patch('items/:id')
  @Need('pm.legal')
  async updateItem(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Body(body(ItemFields)) dto: ItemFields) {
    await this.mustItem(project, id);
    await this.prisma.legalPlanItem.update({ where: { id }, data: this.itemData(dto) });
    return { ok: true };
  }

  @Delete('items/:id')
  @Need('pm.legal')
  async removeItem(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string) {
    await this.mustItem(project, id);
    if (await this.prisma.storedFile.count({ where: { ownerType: LEGAL_ITEM_OWNER, ownerId: id, latest: true, deletedAt: null } })) throw new ConflictException('Hồ sơ đã có tệp. Gỡ tệp trước, hoặc đánh dấu «Không áp dụng cho dự án này».');
    await this.prisma.legalPlanItem.delete({ where: { id } });
    return { ok: true };
  }

  @Post('items/:id/done')
  @Need('pm.legal')
  async done(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Body(body(DoneDto)) dto: DoneDto, @Req() req: AuthedRequest) {
    await this.mustItem(project, id);
    await this.prisma.legalPlanItem.update({ where: { id }, data: dto.done ? { done: true, doneAt: new Date(), doneById: req.auth.sub } : { done: false, doneAt: null, doneById: null } });
    return { ok: true };
  }

  /** «Ghi nguyên nhân»: why the step or paper is late, and where it is stuck. */
  @Put('issues')
  @Need('pm.legal')
  async issue(@Param('project') project: string, @Body(body(IssueDto)) dto: IssueDto) {
    const s = await this.mustStep(project, dto.stepId);
    const kind = dto.issueKind ?? null;
    if (!kind && dto.issueText?.trim()) throw new BadRequestException('Chọn nguyên nhân.');
    if (dto.itemId) {
      await this.mustItem(project, dto.itemId, s.id);
      await this.prisma.legalPlanItem.update({ where: { id: dto.itemId }, data: { issueKind: kind, issueText: kind ? dto.issueText ?? '' : '' } });
    } else {
      const since = kind ? (s.issueKind === kind && s.issueSince ? s.issueSince : date(vnDay(new Date()))) : null;
      await this.prisma.legalPlanStep.update({ where: { id: s.id }, data: { issueKind: kind, issueText: kind ? dto.issueText ?? '' : '', issueSince: since } });
    }
    return { ok: true };
  }

  @Post('extensions')
  @Need('pm.legal')
  async requestExtension(@Param('project') project: string, @Body(body(ExtensionDto)) dto: ExtensionDto, @Req() req: AuthedRequest) {
    const s = await this.mustStep(project, dto.stepId);
    if (s.status === 'DONE' || s.status === 'SKIPPED') throw new ConflictException('Công việc đã đóng, không gia hạn được.');
    const item = dto.itemId ? await this.mustItem(project, dto.itemId, s.id) : null;
    if (await this.prisma.legalExtension.count({ where: { stepId: s.id, itemId: dto.itemId ?? null, status: 'PENDING' } })) throw new ConflictException('Đã có đề xuất gia hạn đang chờ duyệt.');
    const oldDue = item?.dueOn ?? s.planEnd;
    if (oldDue && dto.newDue <= day(oldDue)!) throw new BadRequestException('Hạn mới phải sau hạn hiện tại.');
    const e = await this.prisma.legalExtension.create({ data: { projectCode: project, stepId: s.id, itemId: item?.id ?? null, oldDue, newDue: date(dto.newDue)!, reason: dto.reason, requestedById: req.auth.sub } });
    return { id: e.id };
  }

  @Post('extensions/:id/withdraw')
  @Need('pm.legal')
  async withdraw(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const e = await this.mustExtension(project, id);
    if (e.requestedById !== req.auth.sub) throw new ForbiddenException('Chỉ người đề xuất được rút đề xuất gia hạn.');
    await this.prisma.legalExtension.update({ where: { id }, data: { status: 'WITHDRAWN' } });
    return { ok: true };
  }

  /** Approving moves the paper's or the step's due date, then pushes the steps behind it; it never pulls them earlier. */
  @Post('extensions/:id/decide')
  @Need('pm.legal.approve')
  async decide(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Body(body(DecideDto)) dto: DecideDto, @Req() req: AuthedRequest) {
    const e = await this.mustExtension(project, id);
    if (e.requestedById === req.auth.sub) throw new ForbiddenException('Người duyệt gia hạn phải khác người đề xuất.');
    if (!dto.approve) {
      if (!dto.note?.trim()) throw new BadRequestException('Ghi lý do từ chối.');
      await this.prisma.legalExtension.update({ where: { id }, data: { status: 'REJECTED', decisionNote: dto.note, decidedById: req.auth.sub, decidedAt: new Date() } });
      return { status: 'REJECTED' };
    }
    const due = date(dto.newDue ?? day(e.newDue))!;
    const s = (await this.prisma.legalPlanStep.findUnique({ where: { id: e.stepId } }))!;
    await this.prisma.$transaction(async (tx) => {
      await tx.legalExtension.update({ where: { id }, data: { status: 'APPROVED', approvedDue: due, decisionNote: dto.note ?? '', decidedById: req.auth.sub, decidedAt: new Date() } });
      const clip = (d: Date | null) => (d && d > due ? due : d);
      if (e.itemId) {
        await tx.legalPlanItem.update({ where: { id: e.itemId }, data: { dueOn: due } });
        if (s.planEnd && s.planEnd < due) await tx.legalPlanStep.update({ where: { id: s.id }, data: { planEnd: due, planSubmit: clip(s.planSubmit) } });
      } else {
        await tx.legalPlanStep.update({ where: { id: s.id }, data: { planEnd: due, planStart: clip(s.planStart), planSubmit: clip(s.planSubmit) } });
      }
    });
    await this.reschedule(project, 'PUSH', null);
    return { status: 'APPROVED' };
  }

  /** «Xuất bộ hồ sơ»: every file of the checklist in one zip, a folder per step. */
  @Get('export')
  @Need('pm.legal', 'pm.legal.approve', 'pm.dossier.view', 'pm.dossier', 'pm.legal.view')
  async export(@Param('project') project: string, @Res() res: Response) {
    const steps = await this.prisma.legalPlanStep.findMany({ where: { projectCode: project }, orderBy: { sortOrder: 'asc' }, select: { seq: true, name: true, items: { select: { id: true } } } });
    const owner = new Map(steps.flatMap((s) => s.items.map((i) => [i.id, s] as const)));
    const files = await this.prisma.storedFile.findMany({ where: { ownerType: LEGAL_ITEM_OWNER, ownerId: { in: [...owner.keys()] }, latest: true, deletedAt: null }, select: { ownerId: true, name: true, storageKey: true } });
    if (!files.length) throw new NotFoundException('Checklist chưa có tệp nào để xuất.');
    const clean = (s: string) => s.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 120);
    const zip: Record<string, Uint8Array> = {};
    for (const f of files) {
      const s = owner.get(f.ownerId)!;
      let path = `${clean(`${s.seq ? `${s.seq}. ` : ''}${s.name}`)}/${clean(f.name)}`;
      for (let n = 2; zip[path]; n++) path = path.replace(/(\.[^.]*)?$/, ` (${n})$1`);
      zip[path] = new Uint8Array(await readBytes(f.storageKey));
    }
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`Bộ hồ sơ pháp lý dự án ${project}.zip`)}`);
    res.send(Buffer.from(zipSync(zip, { level: 0 })));
  }

  async load(project: string, req: AuthedRequest) {
    const today = vnDay(new Date());
    const [steps, extensions, positions, holidays, locks] = await Promise.all([
      this.prisma.legalPlanStep.findMany({ where: { projectCode: project }, orderBy: { sortOrder: 'asc' }, include: { items: { orderBy: { sortOrder: 'asc' } }, deps: { select: { dependsOnId: true } } } }),
      this.prisma.legalExtension.findMany({ where: { projectCode: project }, orderBy: { requestedAt: 'desc' } }),
      this.prisma.position.findMany({ select: { code: true, title: true } }),
      this.prisma.holiday.findMany({ select: { day: true } }),
      this.prisma.legalPlanLock.findMany({ where: { projectCode: project }, orderBy: { lockedAt: 'desc' }, take: 5 }),
    ]);
    const itemIds = steps.flatMap((s) => s.items.map((i) => i.id));
    const files = itemIds.length ? await this.prisma.storedFile.findMany({ where: { ownerType: LEGAL_ITEM_OWNER, ownerId: { in: itemIds }, latest: true, deletedAt: null }, select: { id: true, ownerId: true, name: true }, orderBy: { createdAt: 'asc' } }) : [];
    const people = await this.names([...extensions.flatMap((e) => [e.requestedById, e.decidedById]), ...steps.flatMap((s) => s.items.map((i) => i.doneById))]);
    const title = new Map(positions.map((p) => [p.code, p.title]));
    const canEdit = can(req.auth, 'pm.legal');
    const canApprove = can(req.auth, 'pm.legal.approve');
    const latestExt = new Map<string, (typeof extensions)[number]>();
    for (const e of extensions) if (e.status !== 'WITHDRAWN' && !latestExt.has(e.itemId ?? e.stepId)) latestExt.set(e.itemId ?? e.stepId, e);
    const extBrief = (k: string) => { const e = latestExt.get(k); return e ? { id: e.id, status: e.status, newDue: day(e.newDue) } : null; };
    const items = steps.flatMap((s) => s.items.map((i) => {
      const fl = files.filter((f) => f.ownerId === i.id);
      const f = itemFacts({ required: i.required, done: i.done, files: fl.length, refText: i.refText, dueOn: day(i.dueOn), notApplicable: i.notApplicable }, { status: s.status, planEnd: day(s.planEnd) }, today);
      return {
        id: i.id, stepId: s.id, kind: i.kind, name: i.name, required: i.required, basis: i.basis, source: i.source, docKind: i.docKind, notApplicable: i.notApplicable,
        refText: i.refText, docNumber: i.docNumber, issuer: i.issuer, issuedOn: day(i.issuedOn), paperForm: i.paperForm, note: i.note, done: i.done, doneAt: i.doneAt, doneBy: i.doneById ? people.get(i.doneById) ?? null : null, dueOn: day(i.dueOn), supplement: i.supplement, reason: i.reason,
        requestedBy: i.requestedBy, startOn: day(i.startOn), issueKind: i.issueKind, issueText: i.issueText, files: fl.map((x) => ({ id: x.id, name: x.name })),
        ...f, ext: extBrief(i.id),
        step: s.name, seq: s.seq, sheet: s.sheet, section: s.section, stepStatus: s.status, planStart: day(s.planStart), planEnd: day(s.planEnd),
      };
    }));
    const out = steps.map((s) => {
      const mine = items.filter((i) => i.stepId === s.id);
      return {
        id: s.id, seq: s.seq, name: s.name, phase: s.phase, sheet: s.sheet, section: s.section, sortOrder: s.sortOrder, status: s.status, agency: s.agency,
        ownerPosition: s.ownerPosition, owner: s.ownerPosition ? title.get(s.ownerPosition) ?? s.ownerPosition : null, procedureCode: s.procedureCode,
        prepDays: s.prepDays, procDays: s.procDays, workdays: s.workdays, fixed: s.fixed, note: s.note,
        planStart: day(s.planStart), planSubmit: day(s.planSubmit), planEnd: day(s.planEnd), baselineStart: day(s.baselineStart), baselineEnd: day(s.baselineEnd),
        actualStart: day(s.actualStart), actualSubmit: day(s.actualSubmit), actualEnd: day(s.actualEnd),
        issueKind: s.issueKind, issueText: s.issueText, issueSince: day(s.issueSince), deps: s.deps.map((d) => d.dependsOnId),
        ...stepFacts({ status: s.status, planEnd: day(s.planEnd), baselineEnd: day(s.baselineEnd) }, mine, today),
        ext: extBrief(s.id), extWait: extensions.filter((e) => e.stepId === s.id && e.status === 'PENDING').length,
      };
    });
    const stepName = new Map(steps.map((s) => [s.id, s.name]));
    const itemName = new Map(items.map((i) => [i.id, i.name]));
    return {
      today, steps: out, items, canEdit, canApprove,
      calendar: new WorkCalendar([1, 2, 3, 4, 5], new Set(holidays.map((h) => day(h.day)!))),
      locks: locks.map((l) => ({ at: l.lockedAt, by: l.lockedById ? people.get(l.lockedById) ?? null : null, steps: l.stepCount, finish: day(l.finish) })),
      extensions: extensions.map((e) => ({
        id: e.id, stepId: e.stepId, itemId: e.itemId, step: stepName.get(e.stepId) ?? '', item: e.itemId ? itemName.get(e.itemId) ?? null : null,
        oldDue: day(e.oldDue), newDue: day(e.newDue), approvedDue: day(e.approvedDue), reason: e.reason, status: e.status, requestedAt: e.requestedAt,
        requester: e.requestedById ? people.get(e.requestedById) ?? null : null, decisionNote: e.decisionNote,
        canDecide: canApprove && e.status === 'PENDING' && e.requestedById !== req.auth.sub,
        canWithdraw: canEdit && e.status === 'PENDING' && e.requestedById === req.auth.sub,
      })),
    };
  }

  /** Runs a planning mode over the project and writes the dates that changed; returns how many moved. */
  private async reschedule(project: string, mode: 'PLAN' | 'ACTUAL' | 'PUSH', start: string | null) {
    const [steps, holidays] = await Promise.all([
      this.prisma.legalPlanStep.findMany({ where: { projectCode: project }, include: { deps: { select: { dependsOnId: true } } } }),
      this.prisma.holiday.findMany({ select: { day: true } }),
    ]);
    const cal = new WorkCalendar([1, 2, 3, 4, 5], new Set(holidays.map((h) => day(h.day)!)));
    const plan: PlanStep[] = steps.map((s) => ({
      id: s.id, status: s.status, sortOrder: s.sortOrder, fixed: s.fixed, prepDays: s.prepDays, procDays: s.procDays, workdays: s.workdays,
      planStart: day(s.planStart), planSubmit: day(s.planSubmit), planEnd: day(s.planEnd), actualStart: day(s.actualStart), actualSubmit: day(s.actualSubmit), actualEnd: day(s.actualEnd),
      deps: s.deps.map((d) => d.dependsOnId),
    }));
    const changed = schedule(plan, mode, start, vnDay(new Date()), cal);
    if (changed.length) await this.prisma.$transaction(changed.map((s) => this.prisma.legalPlanStep.update({ where: { id: s.id }, data: { planStart: date(s.planStart), planSubmit: date(s.planSubmit), planEnd: date(s.planEnd) } })));
    return changed.length;
  }

  private async setDeps(project: string, id: string, deps: string[]) {
    const unique = [...new Set(deps)];
    if (unique.includes(id)) throw new BadRequestException('Công việc không phụ thuộc chính nó.');
    const all = await this.prisma.legalPlanDep.findMany({ where: { step: { projectCode: project } } });
    const owned = new Set((await this.prisma.legalPlanStep.findMany({ where: { projectCode: project, id: { in: unique } }, select: { id: true } })).map((s) => s.id));
    if (owned.size !== unique.length) throw new BadRequestException('Công việc phải xong trước phải thuộc cùng dự án.');
    const map = new Map<string, string[]>();
    for (const d of all) if (d.stepId !== id) map.set(d.stepId, [...(map.get(d.stepId) ?? []), d.dependsOnId]);
    if (makesCycle(map, id, unique)) throw new BadRequestException('Phụ thuộc tạo vòng: công việc sau lại là công việc trước của chính nó.');
    await this.prisma.$transaction([
      this.prisma.legalPlanDep.deleteMany({ where: { stepId: id } }),
      this.prisma.legalPlanDep.createMany({ data: unique.map((d) => ({ stepId: id, dependsOnId: d })) }),
    ]);
  }

  private checkDates(d: { planStart?: string | null; planSubmit?: string | null; planEnd?: string | null; actualStart?: string | null; actualEnd?: string | null }) {
    const le = (a?: string | null, b?: string | null) => !a || !b || a <= b;
    if (!le(d.planStart, d.planSubmit) || !le(d.planSubmit, d.planEnd) || !le(d.planStart, d.planEnd)) throw new BadRequestException('Ngày kế hoạch phải theo thứ tự: bắt đầu, nộp hồ sơ, có kết quả.');
    if (!le(d.actualStart, d.actualEnd)) throw new BadRequestException('Ngày có kết quả thực tế không được trước ngày bắt đầu thực tế.');
  }

  private stepData(d: StepFields): Prisma.LegalPlanStepUncheckedUpdateInput {
    const { deps: _deps, planStart, planSubmit, planEnd, actualStart, actualSubmit, actualEnd, ...rest } = d;
    return { ...rest, planStart: date(planStart), planSubmit: date(planSubmit), planEnd: date(planEnd), actualStart: date(actualStart), actualSubmit: date(actualSubmit), actualEnd: date(actualEnd) } as never;
  }

  private itemData(d: ItemFields) {
    const { dueOn, startOn, issuedOn, ...rest } = d;
    return { ...rest, dueOn: date(dueOn), startOn: date(startOn), issuedOn: date(issuedOn) };
  }

  private async mustProject(project: string) {
    if (!(await this.prisma.project.findUnique({ where: { code: project }, select: { code: true } }))) throw new NotFoundException('Không tìm thấy dự án.');
  }
  private async mustStep(project: string, id: string) {
    const s = await this.prisma.legalPlanStep.findFirst({ where: { id, projectCode: project } });
    if (!s) throw new NotFoundException('Không tìm thấy công việc.');
    return s;
  }
  private async mustItem(project: string, id: string, stepId?: string) {
    const i = await this.prisma.legalPlanItem.findFirst({ where: { id, step: { projectCode: project }, ...(stepId ? { stepId } : {}) } });
    if (!i) throw new NotFoundException('Không tìm thấy hồ sơ.');
    return i;
  }
  private async mustExtension(project: string, id: string) {
    const e = await this.prisma.legalExtension.findFirst({ where: { id, projectCode: project } });
    if (!e) throw new NotFoundException('Không tìm thấy đề xuất gia hạn.');
    if (e.status !== 'PENDING') throw new ConflictException('Đề xuất gia hạn không còn chờ duyệt.');
    return e;
  }
  private async names(ids: (string | null)[]) {
    const list = [...new Set(ids.filter((i): i is string => !!i))];
    const users = list.length ? await this.prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, fullName: true } }) : [];
    return new Map(users.map((u) => [u.id, u.fullName]));
  }
}
