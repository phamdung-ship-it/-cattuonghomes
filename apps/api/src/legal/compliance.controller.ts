import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsOptional, IsString, IsUUID, Length, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import type { Prisma } from '../generated/prisma/client';
import { readBytes } from '../files/storage';
import { partsOf, type Part } from '../intake/prepare';
import { DocumentReader } from '../intake/reader';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { CYCLES, dueRuleText, type Schedule } from './calendar';
import { today } from './common';
import { ensurePeriods, PERIOD_STATUS, periodKey } from './compliance';
import { ACTIVATION_OPS, AREAS, BASIS_KINDS, CHANNELS, CHECK_RESULTS, type Activation, confirmBlock, EVIDENCE_KINDS, FINAL, periodLabel, receiptState, SEVERITY, verdictState } from './duties';
import { EVENT_KINDS, OBJECT_KINDS } from './events';
import { rollDue } from './records.controller';

class SubmitDto {
  @IsDateString({ strict: true }) submittedOn!: string;
  @IsOptional() @IsUUID() itemId?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 120) receiptNo?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 120) docNo?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) submitterName?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) receivedBy?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
  /** The screen uploads the files right after; the filing counts them as proof. */
  @IsOptional() @IsBoolean() withFiles?: boolean;
}

class NoteDto {
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}

class CheckLineDto {
  @IsUUID() itemId!: string;
  @IsIn(Object.keys(CHECK_RESULTS)) result!: string;
}
class CheckDto {
  @IsArray() @ArrayMaxSize(40) @ValidateNested({ each: true }) @Type(() => CheckLineDto) results!: CheckLineDto[];
}

class ConcludeDto {
  @IsIn(['ACCEPTED', 'NEEDS_INFO', 'FAILED', 'EXEMPT']) verdict!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}

class CorrectionDto {
  @Transform(lines) @IsString() @Length(5, 2000) action!: string;
  @IsDateString({ strict: true }) dueOn!: string;
  @IsOptional() @IsString() @Length(1, 40) ownerSeat?: string;
}
class ReportDto {
  @Transform(lines) @IsString() @Length(5, 4000) report!: string;
}
class RecheckDto {
  @IsIn(['PASSED', 'FAILED']) result!: 'PASSED' | 'FAILED';
  @Transform(lines) @IsString() @Length(5, 2000) note!: string;
}
export const CORRECTION_STATUS: Record<string, string> = { OPEN: 'Đang khắc phục', DONE: 'Chờ tái kiểm tra', PASSED: 'Tái kiểm tra đạt', FAILED: 'Tái kiểm tra không đạt' };
/** Jessica's reading of a component: «Kết quả | nhận xét», the result in CHECK_RESULTS' words. */
export function parseAiCheck(line: string): { result: string; note: string } | null {
  const [head, ...rest] = line.replace(/^[-•*]\s*/, '').split('|');
  const label = (head ?? '').trim().toLowerCase();
  const result = Object.entries(CHECK_RESULTS).find(([k, v]) => k !== 'UNCHECKED' && v.toLowerCase() === label)?.[0];
  const note = rest.join('|').trim();
  return result && note ? { result, note: note.slice(0, 1000) } : null;
}
class StateDto {
  @IsIn(['ACTIVE', 'PAUSED', 'ENDED']) state!: 'ACTIVE' | 'PAUSED' | 'ENDED';
}

class ApproveManyDto {
  /** The ticked duties; left out, every duty still waiting. */
  @IsOptional() @IsArray() @ArrayMaxSize(1000) @IsUUID('all', { each: true }) ids?: string[];
}

const HEAD = 'HOME-ADM-01';
const LEGAL = 'HOME-ADM-02';
type PeriodRow = Prisma.CompliancePeriodGetPayload<{ include: { task: true } }>;

/**
 * Legal spec v3 §6 and CTG One SCR-P05-03…05: the duty's periods. The owner files each checklist component with its
 * receipt; Pháp chế checks every component and a second person confirms compliance. «Đã nhận hồ sơ» and «Đã tuân thủ»
 * stay two columns (KT11): a file is never compliance.
 */
@Controller('legal')
export class LegalComplianceController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(DocumentReader) private readonly reader: DocumentReader,
  ) {}

  /** Open to every seat that owns a duty; Pháp chế sees all. */
  @Get('periods')
  @UseGuards(AccessTokenGuard)
  async periods(@Req() req: AuthedRequest, @Query('mine') mine?: string) {
    await ensurePeriods(this.prisma);
    // «Nộp hồ sơ tuân thủ» asks for the caller's own seats only, Pháp chế included.
    const all = can(req.auth, 'legal.view') && mine !== 'true';
    const t = today();
    const rows = await this.prisma.compliancePeriod.findMany({
      where: all ? {} : { task: { ownerSeat: { in: req.auth.positions } } },
      include: { task: { select: { id: true, code: true, title: true, kind: true, authority: true, basis: true, ownerSeat: true, entityCode: true, recurrence: true, schedules: true } }, _count: { select: { submissions: true } } },
      orderBy: [{ dueOn: 'asc' }],
    });
    const fileCount = await this.fileCounts(rows.map((r) => r.id));
    const seats = new Map((await this.prisma.position.findMany({ select: { code: true, title: true } })).map((p) => [p.code, p.title]));
    const entities = new Map((await this.prisma.legalEntity.findMany({ select: { code: true, name: true } })).map((e) => [e.code, e.name]));
    return {
      canCheck: can(req.auth, 'legal.records'),
      status: PERIOD_STATUS,
      items: rows.map((r) => {
        const v = this.facts(r, fileCount.get(r.id) ?? 0);
        const schedule = ((r.task.schedules as unknown as Schedule[]) ?? []).find((s) => s.code === r.scheduleCode);
        return {
          id: r.id, periodKey: r.periodKey, periodLabel: periodLabel(r.periodKey), dueOn: v.dueOn, internalDueOn: v.internalDueOn, status: r.status, statusLabel: PERIOD_STATUS[r.status] ?? r.status,
          late: !FINAL.includes(r.status) && !r.submittedOn && v.dueOn < t,
          lateInternal: !FINAL.includes(r.status) && !r.submittedOn && !!v.internalDueOn && v.internalDueOn < t,
          receipt: receiptState(v, t), verdict: verdictState(v, t), cycle: schedule ? CYCLES[schedule.cycle] : CYCLES[r.task.recurrence as 'ONCE'] ?? '',
          submittedOn: v.submittedOn, receiptNo: r.receiptNo, receivedBy: r.receivedBy, note: r.note, reviewNote: r.reviewNote, files: v.files, submissions: r._count.submissions,
          requestedAt: r.requestedAt, reminderCount: r.reminderCount, reviewedAt: r.reviewedAt,
          mine: req.auth.positions.includes(r.task.ownerSeat),
          task: { ...r.task, schedules: undefined, owner: seats.get(r.task.ownerSeat) ?? r.task.ownerSeat, entityCode: r.entityCode ?? r.task.entityCode, entity: (r.entityCode ?? r.task.entityCode) ? entities.get((r.entityCode ?? r.task.entityCode)!) ?? r.entityCode ?? r.task.entityCode : null },
        };
      }),
    };
  }

  /** SCR-P05-04: one period with its checklist, filings, files and what the caller may do. */
  @Get('periods/:id')
  @UseGuards(AccessTokenGuard)
  async period(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const p = await this.load(id);
    const legal = can(req.auth, 'legal.records');
    if (!can(req.auth, 'legal.view') && !req.auth.positions.includes(p.task.ownerSeat)) throw new ForbiddenException('Kỳ này thuộc vị trí khác.');
    const t = today();
    const ai = (p.aiNotes ?? {}) as Record<string, { result: string; note: string; at: string }>;
    const [items, subs, checks, users, corrections] = await Promise.all([
      this.prisma.complianceChecklistItem.findMany({ where: { taskId: p.taskId }, orderBy: { ord: 'asc' } }),
      this.prisma.compliancePeriod.findUnique({ where: { id } }).submissions({ orderBy: { createdAt: 'desc' } }),
      this.prisma.complianceCheck.findMany({ where: { periodId: id } }),
      this.prisma.user.findMany({ where: { id: { in: [p.reviewedById, p.submittedById].filter((x): x is string => !!x) } }, select: { id: true, fullName: true } }),
      this.prisma.complianceCorrection.findMany({ where: { periodId: id }, orderBy: { createdAt: 'asc' } }),
    ]);
    const subFiles = await this.prisma.storedFile.findMany({ where: { ownerType: 'compliancesubmission', latest: true, ownerId: { in: (subs ?? []).map((s) => s.id) } }, select: { id: true, name: true, ownerId: true, createdAt: true } });
    const legacyFiles = await this.prisma.storedFile.findMany({ where: { ownerType: 'complianceperiod', latest: true, ownerId: id }, select: { id: true, name: true, ownerId: true, createdAt: true } });
    const people = await this.prisma.user.findMany({ where: { id: { in: [...new Set([...(subs ?? []).map((s) => s.createdById), ...checks.map((c) => c.checkedById), ...corrections.flatMap((c) => [c.reportedById, c.recheckedById]).filter((x): x is string => !!x)])] } }, select: { id: true, fullName: true } });
    const name = new Map([...users, ...people].map((u) => [u.id, u.fullName]));
    const checklist = items.map((i) => {
      const c = checks.find((x) => x.itemId === i.id);
      return {
        ...i, evidenceLabel: EVIDENCE_KINDS[i.evidenceKind] ?? i.evidenceKind, submissions: (subs ?? []).filter((s) => s.itemId === i.id).length,
        result: c?.result ?? null, resultLabel: c ? CHECK_RESULTS[c.result] : null, checkedBy: c ? name.get(c.checkedById) ?? '' : null, checkedAt: c?.checkedAt ?? null, checkedById: c?.checkedById ?? null,
        ai: ai[i.id] ? { ...ai[i.id], resultLabel: CHECK_RESULTS[ai[i.id]!.result] ?? ai[i.id]!.result } : null,
      };
    });
    const v = this.facts(p, subFiles.length + legacyFiles.length);
    const open = !FINAL.includes(p.status);
    const block = confirmBlock(checklist, (subs ?? []).length + (p.receiptNo || legacyFiles.length ? 1 : 0), req.auth.sub);
    const filed = !!p.submittedOn && open;
    const head = req.auth.positions.includes(HEAD) || !!req.auth.admin;
    return {
      id: p.id, periodKey: p.periodKey, periodLabel: periodLabel(p.periodKey), dueOn: v.dueOn, internalDueOn: v.internalDueOn, status: p.status, statusLabel: PERIOD_STATUS[p.status],
      receipt: receiptState(v, t), verdict: verdictState(v, t), requestedAt: p.requestedAt, reminderCount: p.reminderCount, submittedOn: v.submittedOn, reviewNote: p.reviewNote,
      reviewedAt: p.reviewedAt, reviewedBy: p.reviewedById ? name.get(p.reviewedById) ?? '' : null,
      task: { id: p.task.id, code: p.task.code, title: p.task.title, authority: p.task.authority, basis: p.task.basis, ownerSeat: p.task.ownerSeat, receiver: p.task.receiver, channel: CHANNELS[p.task.channel] ?? '', formName: p.task.formName, receiptRequired: p.task.receiptRequired, entityCode: p.task.entityCode },
      checklist,
      submissions: (subs ?? []).map((s) => ({ ...s, submittedOn: day(s.submittedOn), by: name.get(s.createdById) ?? '', item: items.find((i) => i.id === s.itemId)?.name ?? null, files: subFiles.filter((f) => f.ownerId === s.id) })),
      files: [...subFiles, ...legacyFiles],
      checkResults: CHECK_RESULTS,
      corrections: corrections.map((c) => ({ ...c, dueOn: day(c.dueOn), statusLabel: CORRECTION_STATUS[c.status], reportedBy: c.reportedById ? name.get(c.reportedById) ?? '' : null, recheckedBy: c.recheckedById ? name.get(c.recheckedById) ?? '' : null, mine: req.auth.positions.includes(c.ownerSeat) })),
      can: {
        aiCheck: legal && filed && checklist.length > 0 && this.reader.configured(), correct: legal && p.status === 'FAILED', recheck: legal,
        request: legal && open && !p.submittedOn, remind: legal && open && !p.submittedOn && !!p.requestedAt,
        submit: open && (legal || req.auth.positions.includes(p.task.ownerSeat)) && p.status !== 'CHECKING',
        check: legal && filed && checklist.length > 0, conclude: legal && filed,
        confirm: (legal || head) && filed && !block, confirmReason: block?.reason ?? null, risk: legal && (p.status === 'FAILED' || (open && v.dueOn < t)),
      },
    };
  }

  /** Pháp chế logs that the request for evidence went out; the owner gets a bell. */
  @Post('periods/:id/request')
  @HttpCode(200)
  @Need('legal.records')
  async request(@Param('id', ParseUUIDPipe) id: string) {
    const p = await this.load(id);
    if (FINAL.includes(p.status) || p.submittedOn) throw new ConflictException('Kỳ này đã nhận hồ sơ.');
    await this.prisma.compliancePeriod.update({ where: { id }, data: { requestedAt: new Date() } });
    await this.notifications.notify(await this.notifications.holdersOf(p.task.ownerSeat), { title: `Yêu cầu nộp hồ sơ: ${p.task.title} – kỳ ${periodLabel(p.periodKey)}`.slice(0, 200), body: `Hạn nộp nội bộ ${day(p.internalDueOn ?? p.dueOn)?.split('-').reverse().join('/')}.`, link: `/nop-ho-so-tuan-thu?id=${id}` }, {});
    return { ok: true };
  }

  @Post('periods/:id/remind')
  @HttpCode(200)
  @Need('legal.records')
  async remind(@Param('id', ParseUUIDPipe) id: string) {
    const p = await this.load(id);
    if (FINAL.includes(p.status) || p.submittedOn) throw new ConflictException('Kỳ này đã nhận hồ sơ.');
    await this.prisma.compliancePeriod.update({ where: { id }, data: { reminderCount: { increment: 1 }, requestedAt: p.requestedAt ?? new Date() } });
    await this.notifications.notify(await this.notifications.holdersOf(p.task.ownerSeat), { title: `Nhắc nộp hồ sơ: ${p.task.title} – kỳ ${periodLabel(p.periodKey)}`.slice(0, 200), link: `/nop-ho-so-tuan-thu?id=${id}` }, {});
    return { ok: true };
  }

  /** The owner files one component (or the whole period when the duty has no checklist). Filing is «received», not «complied». */
  @Post('periods/:id/submit')
  @HttpCode(200)
  @UseGuards(AccessTokenGuard)
  async submit(@Param('id', ParseUUIDPipe) id: string, @Body(body(SubmitDto)) dto: SubmitDto, @Req() req: AuthedRequest) {
    const p = await this.load(id);
    if (!can(req.auth, 'legal.records') && !req.auth.positions.includes(p.task.ownerSeat)) throw new ForbiddenException('Chỉ bộ phận phụ trách hoặc Pháp chế nộp kỳ này.');
    if (FINAL.includes(p.status)) throw new ConflictException(`Kỳ này đã kết luận: ${PERIOD_STATUS[p.status]!.toLowerCase()}.`);
    if (p.status === 'CHECKING') throw new ConflictException('Pháp chế đang kiểm tra hồ sơ kỳ này.');
    const files = await this.prisma.storedFile.count({ where: { ownerType: 'complianceperiod', ownerId: id, latest: true } });
    if (!dto.receiptNo && !dto.docNo && !dto.withFiles && !files && !dto.note) throw new BadRequestException('Chưa có biên nhận: ghi số biên nhận, số văn bản hoặc tải tệp lên trước khi nộp.');
    if (p.task.receiptRequired && !dto.receiptNo) throw new BadRequestException('Nghĩa vụ này bắt buộc ghi số biên nhận và ngày nộp.');
    if (dto.itemId && !(await this.prisma.complianceChecklistItem.count({ where: { id: dto.itemId, taskId: p.taskId } }))) throw new BadRequestException('Thành phần hồ sơ không thuộc nghĩa vụ này.');
    const [sub] = await this.prisma.$transaction([
      this.prisma.complianceSubmission.create({
        data: { periodId: id, itemId: dto.itemId ?? null, receiptNo: dto.receiptNo ?? '', docNo: dto.docNo ?? '', submittedOn: new Date(dto.submittedOn), submitterName: dto.submitterName ?? '', note: dto.note ?? '', createdById: req.auth.sub },
      }),
      this.prisma.compliancePeriod.update({
        where: { id },
        data: { status: 'SUBMITTED', submittedOn: new Date(dto.submittedOn), ...(dto.receiptNo && { receiptNo: dto.receiptNo }), ...(dto.receivedBy !== undefined && { receivedBy: dto.receivedBy }), note: dto.note ?? p.note, submittedById: req.auth.sub },
      }),
    ]);
    const missing = (await this.prisma.complianceChecklistItem.findMany({ where: { taskId: p.taskId, required: true, submissions: { none: { periodId: id } } }, select: { name: true } })).map((i) => i.name);
    await this.notifications.notify(await this.notifications.holdersOf(LEGAL), { title: `Đã nhận hồ sơ: ${p.task.title} – kỳ ${periodLabel(p.periodKey)}`.slice(0, 200), link: `/ky-tuan-thu?id=${id}` });
    return { ok: true, id: sub.id, missing };
  }

  /** Pháp chế's result per component: complete, right period, right unit, figures match. */
  @Post('periods/:id/check')
  @HttpCode(200)
  @Need('legal.records')
  async check(@Param('id', ParseUUIDPipe) id: string, @Body(body(CheckDto)) dto: CheckDto, @Req() req: AuthedRequest) {
    const p = await this.load(id);
    if (FINAL.includes(p.status) || !p.submittedOn) throw new ConflictException('Chỉ kiểm tra kỳ đã nhận hồ sơ, chưa kết luận.');
    const ids = new Set((await this.prisma.complianceChecklistItem.findMany({ where: { taskId: p.taskId }, select: { id: true } })).map((i) => i.id));
    if (dto.results.some((r) => !ids.has(r.itemId))) throw new BadRequestException('Thành phần hồ sơ không thuộc nghĩa vụ này.');
    await this.prisma.$transaction([
      ...dto.results.map((r) => this.prisma.complianceCheck.upsert({
        where: { periodId_itemId: { periodId: id, itemId: r.itemId } },
        create: { periodId: id, itemId: r.itemId, result: r.result, checkedById: req.auth.sub },
        update: { result: r.result, checkedById: req.auth.sub, checkedAt: new Date() },
      })),
      this.prisma.compliancePeriod.update({ where: { id }, data: { status: 'CHECKING' } }),
    ]);
    return { ok: true };
  }

  /**
   * The period's verdict. «Đã tuân thủ» needs every required component filed and checked «Đạt» by someone other than the
   * person confirming; when a required component was never filed the period goes back as «Yêu cầu bổ sung» instead.
   */
  @Post('periods/:id/conclude')
  @HttpCode(200)
  @Need('legal.records')
  async conclude(@Param('id', ParseUUIDPipe) id: string, @Body(body(ConcludeDto)) dto: ConcludeDto, @Req() req: AuthedRequest) {
    if (dto.verdict === 'ACCEPTED') return this.accept(id, { note: dto.note }, req);
    if (!dto.note || dto.note.length < 5) throw new BadRequestException('Ghi rõ ý kiến (ít nhất 5 ký tự).');
    const p = await this.load(id);
    if (FINAL.includes(p.status)) throw new ConflictException('Kỳ này đã kết luận.');
    if (dto.verdict !== 'EXEMPT' && !p.submittedOn) throw new ConflictException('Kỳ này chưa nhận hồ sơ.');
    if (dto.verdict === 'NEEDS_INFO') return this.sendBack(id, { note: dto.note }, req);
    await this.close(p, dto.verdict, dto.note, req.auth.sub);
    return { ok: true };
  }

  /** «Xác nhận tuân thủ»: the period closes and a legacy duty moves to its next period (a one-off closes). */
  @Post('periods/:id/accept')
  @HttpCode(200)
  @Need('legal.records')
  async accept(@Param('id', ParseUUIDPipe) id: string, @Body(body(NoteDto)) dto: NoteDto, @Req() req: AuthedRequest) {
    const p = await this.load(id);
    if (p.status !== 'SUBMITTED' && p.status !== 'CHECKING') throw new ConflictException('Chỉ xác nhận kỳ đã nhận hồ sơ.');
    const [items, subs, checks] = await Promise.all([
      this.prisma.complianceChecklistItem.findMany({ where: { taskId: p.taskId }, include: { _count: { select: { submissions: { where: { periodId: id } } } } } }),
      this.prisma.complianceSubmission.count({ where: { periodId: id } }),
      this.prisma.complianceCheck.findMany({ where: { periodId: id } }),
    ]);
    const facts = items.map((i) => ({ id: i.id, name: i.name, required: i.required, submissions: i._count.submissions, result: checks.find((c) => c.itemId === i.id)?.result ?? null, checkedById: checks.find((c) => c.itemId === i.id)?.checkedById ?? null }));
    const block = confirmBlock(facts, subs || (p.receiptNo ? 1 : 0), req.auth.sub);
    if (block?.missing.length) {
      await this.prisma.compliancePeriod.update({ where: { id }, data: { status: 'NEEDS_INFO', reviewNote: `Thiếu minh chứng: ${block.missing.join('; ')}`, reviewedById: req.auth.sub, reviewedAt: new Date() } });
      return { ok: false, missing: block.missing };
    }
    if (block) throw new ConflictException(block.reason);
    const next = await this.close(p, 'ACCEPTED', dto.note ?? '', req.auth.sub);
    if (p.submittedById) await this.notifications.notify([p.submittedById], { title: `Pháp chế đã xác nhận tuân thủ: ${p.task.title} – kỳ ${periodLabel(p.periodKey)}`.slice(0, 200), link: `/nop-ho-so-tuan-thu?id=${id}` });
    return { ok: true, next };
  }

  /**
   * «Jessica nhận xét»: a first reading of each filed component against its check rule, kept beside Pháp chế's own check
   * and never counted as one (CTG One compliance_check.is_ai_generated). A component never filed is noted as missing unread.
   */
  @Post('periods/:id/ai-check')
  @HttpCode(200)
  @Need('legal.records')
  async aiCheck(@Param('id', ParseUUIDPipe) id: string) {
    const p = await this.load(id);
    if (FINAL.includes(p.status) || !p.submittedOn) throw new ConflictException('Chỉ nhận xét kỳ đã nhận hồ sơ, chưa kết luận.');
    if (!this.reader.configured()) throw new ConflictException('Chưa cấu hình dịch vụ AI: Pháp chế kiểm từng thành phần.');
    const items = await this.prisma.complianceChecklistItem.findMany({ where: { taskId: p.taskId }, orderBy: { ord: 'asc' }, include: { submissions: { where: { periodId: id }, select: { id: true, receiptNo: true, docNo: true, submittedOn: true, note: true } } } });
    if (!items.length) throw new ConflictException('Nghĩa vụ này không có checklist hồ sơ.');
    const files = await this.prisma.storedFile.findMany({ where: { ownerType: 'compliancesubmission', latest: true, ownerId: { in: items.flatMap((i) => i.submissions.map((x) => x.id)) } }, orderBy: { createdAt: 'desc' } });
    const at = new Date().toISOString();
    const notes: Record<string, { result: string; note: string; at: string }> = {};
    const filed = items.filter((i) => i.submissions.length);
    for (const i of items.filter((x) => !x.submissions.length)) notes[i.id] = { result: 'MISSING', note: 'Chưa nộp thành phần này.', at };
    const parts: Part[] = [];
    for (const [n, i] of filed.entries()) {
      parts.push({ kind: 'text', text: `=== Thành phần [${n + 1}] ${i.name} ===` });
      for (const f of files.filter((x) => i.submissions.some((s) => s.id === x.ownerId)).slice(0, 2)) {
        const got = await readBytes(f.storageKey).then((b) => partsOf(f.name, b)).catch(() => ({ parts: [] as Part[], note: 'Không mở được tệp.' }));
        parts.push({ kind: 'text', text: `Tệp: ${f.name}${got.note ? ` (${got.note})` : ''}` }, ...got.parts);
      }
    }
    if (filed.length) {
      const a = await this.reader.brief({
        job: 'You give a first reading of the papers filed for one period of a Vietnamese compliance duty, component by component, for the legal officer who checks them. Judge only from the papers and the facts; when a paper cannot be read, say so.',
        facts: [`Nghĩa vụ: ${p.task.title}`, `Kỳ: ${periodLabel(p.periodKey)}, hạn ${day(p.dueOn)}`, p.task.entityCode && `Pháp nhân: ${p.task.entityCode}`,
          ...filed.map((i, n) => `[${n + 1}] ${i.name}${i.checkRule ? ` — cách kiểm: ${i.checkRule}` : ''}; đã nộp: ${i.submissions.map((x) => [x.receiptNo && `biên nhận ${x.receiptNo}`, x.docNo && `số ${x.docNo}`, day(x.submittedOn), x.note].filter(Boolean).join(', ')).join('; ')}`)].filter(Boolean).join('\n'),
        parts,
        sections: filed.map((_, n) => ({ key: `c${n + 1}`, ask: `component [${n + 1}]: one line «Kết quả | nhận xét», Kết quả being exactly one of ${Object.entries(CHECK_RESULTS).filter(([k]) => k !== 'UNCHECKED').map(([, v]) => v).join(', ')}.` })),
      });
      filed.forEach((i, n) => {
        const got = parseAiCheck(a[`c${n + 1}`] ?? '');
        notes[i.id] = got ? { ...got, at } : { result: 'UNCHECKED', note: (a[`c${n + 1}`] ?? '').slice(0, 1000) || 'Jessica không đọc được thành phần này.', at };
      });
    }
    await this.prisma.compliancePeriod.update({ where: { id }, data: { aiNotes: notes as Prisma.InputJsonValue } });
    return { ok: true, notes };
  }

  /** CTG One themKhacPhuc: after «Không đạt», what the owner must put right and by when. */
  @Post('periods/:id/corrections')
  @Need('legal.records')
  async addCorrection(@Param('id', ParseUUIDPipe) id: string, @Body(body(CorrectionDto)) dto: CorrectionDto, @Req() req: AuthedRequest) {
    const p = await this.load(id);
    if (p.status !== 'FAILED') throw new ConflictException('Chỉ lập kiến nghị khắc phục cho kỳ «Không đạt».');
    if (dto.dueOn < today()) throw new BadRequestException('Hạn khắc phục không được trước hôm nay.');
    const seat = dto.ownerSeat ?? p.task.ownerSeat;
    if (!(await this.prisma.position.count({ where: { code: seat } }))) throw new BadRequestException('Không tìm thấy vị trí phụ trách.');
    const c = await this.prisma.complianceCorrection.create({ data: { periodId: id, action: dto.action, dueOn: new Date(dto.dueOn), ownerSeat: seat, createdById: req.auth.sub } });
    await this.notifications.notify(await this.notifications.holdersOf(seat), { title: `Kiến nghị khắc phục: ${p.task.title} – kỳ ${periodLabel(p.periodKey)}`.slice(0, 200), body: `${dto.action.slice(0, 300)} — hạn ${dto.dueOn.split('-').reverse().join('/')}.`, link: `/nop-ho-so-tuan-thu?id=${id}` });
    return { id: c.id };
  }

  /** CTG One baoCaoKhacPhuc: the seat that owns the correction reports what was done; Pháp chế then checks again. */
  @Post('corrections/:cid/report')
  @HttpCode(200)
  @UseGuards(AccessTokenGuard)
  async reportCorrection(@Param('cid', ParseUUIDPipe) cid: string, @Body(body(ReportDto)) dto: ReportDto, @Req() req: AuthedRequest) {
    const c = await this.prisma.complianceCorrection.findUnique({ where: { id: cid } });
    if (!c) throw new NotFoundException('Không tìm thấy kiến nghị khắc phục.');
    if (!req.auth.positions.includes(c.ownerSeat) && !req.auth.admin) throw new ForbiddenException('Chỉ vị trí phụ trách báo cáo khắc phục.');
    if (c.status !== 'OPEN') throw new ConflictException('Kiến nghị không còn mở.');
    await this.prisma.complianceCorrection.update({ where: { id: cid }, data: { status: 'DONE', report: dto.report, reportedAt: new Date(), reportedById: req.auth.sub } });
    await this.notifications.notify(await this.notifications.holdersOf(LEGAL), { title: 'Đã báo khắc phục, chờ tái kiểm tra', body: dto.report.slice(0, 300), link: `/ky-tuan-thu?id=${c.periodId}` });
    return { ok: true };
  }

  /** CTG One taiKiem: Pháp chế checks the reported correction again; the reporter cannot pass their own work. */
  @Post('corrections/:cid/recheck')
  @HttpCode(200)
  @Need('legal.records')
  async recheck(@Param('cid', ParseUUIDPipe) cid: string, @Body(body(RecheckDto)) dto: RecheckDto, @Req() req: AuthedRequest) {
    const c = await this.prisma.complianceCorrection.findUnique({ where: { id: cid } });
    if (!c) throw new NotFoundException('Không tìm thấy kiến nghị khắc phục.');
    if (c.status !== 'DONE') throw new ConflictException('Chỉ tái kiểm tra kiến nghị đã báo khắc phục.');
    if (c.reportedById === req.auth.sub) throw new ForbiddenException('Người báo khắc phục không tự tái kiểm tra.');
    await this.prisma.complianceCorrection.update({ where: { id: cid }, data: { status: dto.result, recheckNote: dto.note, recheckedAt: new Date(), recheckedById: req.auth.sub } });
    return { ok: true };
  }

  /** «Yêu cầu bổ sung»: the period goes back to the owner with what is missing. */
  @Post('periods/:id/return')
  @HttpCode(200)
  @Need('legal.records')
  async sendBack(@Param('id', ParseUUIDPipe) id: string, @Body(body(NoteDto)) dto: NoteDto, @Req() req: AuthedRequest) {
    if (!dto.note || dto.note.length < 5) throw new BadRequestException('Ghi rõ cần bổ sung gì.');
    const p = await this.load(id);
    if (p.status !== 'SUBMITTED' && p.status !== 'CHECKING') throw new ConflictException('Chỉ yêu cầu bổ sung kỳ đã nhận hồ sơ.');
    await this.prisma.compliancePeriod.update({ where: { id }, data: { status: 'NEEDS_INFO', reviewedById: req.auth.sub, reviewedAt: new Date(), reviewNote: dto.note } });
    const to = [...(p.submittedById ? [p.submittedById] : []), ...(await this.notifications.holdersOf(p.task.ownerSeat))];
    await this.notifications.notify(to, { title: `Cần bổ sung hồ sơ: ${p.task.title} – kỳ ${periodLabel(p.periodKey)}`.slice(0, 200), body: dto.note, link: `/nop-ho-so-tuan-thu?id=${id}` }, {});
    return { ok: true };
  }

  /** SCR-P05-02: one duty with its checklist, schedules and periods. */
  @Get('duties/:id')
  @UseGuards(AccessTokenGuard)
  async duty(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const d = await this.prisma.complianceTask.findUnique({ where: { id }, include: { checklist: { orderBy: { ord: 'asc' } }, periods: { orderBy: { dueOn: 'desc' }, take: 60 } } });
    if (!d) throw new NotFoundException('Không tìm thấy nghĩa vụ.');
    if (!can(req.auth, 'legal.view') && !req.auth.positions.includes(d.ownerSeat)) throw new ForbiddenException('Nghĩa vụ này thuộc vị trí khác.');
    const t = today();
    const files = await this.fileCounts(d.periods.map((p) => p.id));
    const people = await this.prisma.user.findMany({ where: { id: { in: [d.approvedById, ...d.periods.map((p) => p.reviewedById)].filter((x): x is string => !!x) } }, select: { id: true, fullName: true } });
    const name = new Map(people.map((u) => [u.id, u.fullName]));
    const head = req.auth.positions.includes(HEAD) || !!req.auth.admin;
    const legal = can(req.auth, 'legal.records');
    const schedules = (d.schedules as unknown as Schedule[]) ?? [];
    const seats = new Map((await this.prisma.position.findMany({ where: { code: { in: [d.ownerSeat, d.escalationSeat].filter((x): x is string => !!x) } }, select: { code: true, title: true, unit: { select: { name: true } } } })).map((p) => [p.code, `${p.unit.name} · ${p.title}`]));
    return {
      ...d, owner: seats.get(d.ownerSeat) ?? d.ownerSeat, escalation: d.escalationSeat ? seats.get(d.escalationSeat) ?? d.escalationSeat : null,
      triggerLabels: d.triggerEvents.map((k) => EVENT_KINDS[k] ?? k), objectKindLabel: d.objectKind ? OBJECT_KINDS[d.objectKind] : null,
      objectNames: d.objectIds.length ? (await this.prisma.complianceObject.findMany({ where: { id: { in: d.objectIds } }, select: { name: true } })).map((o) => o.name) : [],
      activationLabels: ((d.activation as unknown as Activation[]) ?? []).map((c) => `${c.field} ${ACTIVATION_OPS[c.op] ?? c.op}${c.value ? ` ${c.value}` : ''}`),
      dueOn: day(d.dueOn), basisLabel: BASIS_KINDS[d.basisKind], areaLabel: AREAS[d.area], severityLabel: SEVERITY[d.severity], channelLabel: CHANNELS[d.channel] ?? '',
      approvedBy: d.approvedById ? name.get(d.approvedById) ?? '' : null,
      schedules: schedules.map((s) => ({ ...s, cycleLabel: CYCLES[s.cycle], rule: dueRuleText(s) })),
      checklist: d.checklist.map((c) => ({ ...c, evidenceLabel: EVIDENCE_KINDS[c.evidenceKind] ?? c.evidenceKind })),
      periods: d.periods.map((p) => {
        const v = this.facts(p, files.get(p.id) ?? 0);
        return { id: p.id, periodKey: p.periodKey, periodLabel: periodLabel(p.periodKey), dueOn: v.dueOn, internalDueOn: v.internalDueOn, receipt: receiptState(v, t), verdict: verdictState(v, t), reviewedBy: p.reviewedById ? name.get(p.reviewedById) ?? '' : null, reviewedAt: p.reviewedAt, status: p.status };
      }),
      state: d.closedAt ? 'ENDED' : !d.approvedAt ? 'PROPOSED' : d.pausedAt ? 'PAUSED' : 'ACTIVE',
      pending: d.pendingVersion, history: ((d.history as { versionNo: number; at: string }[]) ?? []).map((h) => ({ versionNo: h.versionNo, at: h.at })),
      can: {
        edit: legal, approve: head && !d.approvedAt, generate: legal && !!d.approvedAt && !d.closedAt && !d.pausedAt, state: head && !!d.approvedAt,
        approveVersion: head && !!d.pendingVersion && (d.pendingVersion as { by?: string }).by !== req.auth.sub, discardVersion: legal && !!d.pendingVersion,
      },
    };
  }

  /** «Sinh thêm kỳ»: opens any period the schedules now cover. */
  @Post('duties/:id/generate')
  @HttpCode(200)
  @Need('legal.records')
  async generate(@Param('id', ParseUUIDPipe) id: string) {
    return { created: await ensurePeriods(this.prisma, new Date(), id) };
  }

  /** Tạm dừng / Áp dụng lại / Kết thúc — the head of Pháp chế; periods already opened keep their history. */
  @Post('duties/:id/state')
  @HttpCode(200)
  @Need('legal.records')
  async setState(@Param('id', ParseUUIDPipe) id: string, @Body(body(StateDto)) dto: StateDto, @Req() req: AuthedRequest) {
    if (!req.auth.positions.includes(HEAD) && !req.auth.admin) throw new ForbiddenException('Chỉ Trưởng phòng Hành chính – Tổng hợp đổi trạng thái nghĩa vụ.');
    const d = await this.prisma.complianceTask.findUnique({ where: { id } });
    if (!d?.approvedAt) throw new ConflictException('Nghĩa vụ chưa được duyệt.');
    if (d.closedAt) throw new ConflictException('Nghĩa vụ đã kết thúc.');
    await this.prisma.complianceTask.update({ where: { id }, data: dto.state === 'ENDED' ? { closedAt: new Date() } : { pausedAt: dto.state === 'PAUSED' ? new Date() : null } });
    if (dto.state === 'ACTIVE') await ensurePeriods(this.prisma, new Date(), id);
    return { ok: true };
  }

  /** «Duyệt & kích hoạt»: a duty only runs once the head of Pháp chế approves it; its periods open at once. */
  @Post('duties/:id/approve')
  @HttpCode(200)
  @Need('legal.records')
  async approve(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    if (!req.auth.positions.includes(HEAD) && !req.auth.admin) throw new ForbiddenException('Chỉ Trưởng phòng Hành chính – Tổng hợp duyệt nghĩa vụ tuân thủ.');
    const d = await this.prisma.complianceTask.findUnique({ where: { id } });
    if (!d) throw new NotFoundException('Không tìm thấy nghĩa vụ.');
    if (d.approvedAt) throw new ConflictException('Nghĩa vụ này đã được duyệt.');
    await this.prisma.complianceTask.update({ where: { id }, data: { approvedAt: new Date(), approvedById: req.auth.sub } });
    return { ok: true, created: await ensurePeriods(this.prisma, new Date(), id) };
  }

  /** «Duyệt & kích hoạt tất cả» (customer log 04/12): the ticked proposals, or all of them, approved in one go. */
  @Post('duty-approvals')
  @HttpCode(200)
  @Need('legal.records')
  async approveMany(@Body(body(ApproveManyDto)) dto: ApproveManyDto, @Req() req: AuthedRequest) {
    if (!req.auth.positions.includes(HEAD) && !req.auth.admin) throw new ForbiddenException('Chỉ Trưởng phòng Hành chính – Tổng hợp duyệt nghĩa vụ tuân thủ.');
    const waiting = await this.prisma.complianceTask.findMany({ where: { approvedAt: null, ...(dto.ids && { id: { in: dto.ids } }) }, select: { id: true } });
    const now = new Date();
    await this.prisma.complianceTask.updateMany({ where: { id: { in: waiting.map((d) => d.id) }, approvedAt: null }, data: { approvedAt: now, approvedById: req.auth.sub } });
    let created = 0;
    for (const d of waiting) created += await ensurePeriods(this.prisma, now, d.id);
    return { approved: waiting.length, created };
  }

  /** Closes a period with a verdict; a legacy duty whose current period this is moves on (a one-off closes). */
  private async close(p: PeriodRow, verdict: string, note: string, by: string) {
    const due = day(p.dueOn)!;
    const legacy = !((p.task.schedules as unknown as Schedule[]) ?? []).length;
    const current = legacy && day(p.task.dueOn) === due;
    const next = current ? rollDue(due, p.task.recurrence) : null;
    const done = [...(p.task.done as unknown as object[]), { dueOn: due, doneOn: day(p.submittedOn) ?? today(), note: p.receiptNo ? `Biên nhận ${p.receiptNo}` : note || p.note, by: p.submittedById ?? by, verdict }];
    await this.prisma.$transaction([
      this.prisma.compliancePeriod.update({ where: { id: p.id }, data: { status: verdict, reviewedById: by, reviewedAt: new Date(), reviewNote: note } }),
      ...(current ? [this.prisma.complianceTask.update({ where: { id: p.taskId }, data: { done: done as never, ...(next ? { dueOn: new Date(next) } : { closedAt: new Date() }) } })] : []),
    ]);
    if (next && p.task.approvedAt) {
      await this.prisma.compliancePeriod.createMany({ data: [{ taskId: p.taskId, periodKey: periodKey(next, p.task.recurrence), dueOn: new Date(next), internalDueOn: new Date(new Date(next).getTime() - p.task.internalLeadDays * 864e5) }], skipDuplicates: true });
    }
    if (!legacy) await ensurePeriods(this.prisma, new Date(), p.taskId);
    return next;
  }

  private facts(r: { status: string; dueOn: Date; internalDueOn: Date | null; requestedAt: Date | null; reminderCount: number; submittedOn: Date | null; reviewNote: string }, files: number) {
    return { status: r.status, dueOn: day(r.dueOn)!, internalDueOn: day(r.internalDueOn), requestedAt: r.requestedAt, reminderCount: r.reminderCount, submittedOn: day(r.submittedOn), reviewNote: r.reviewNote, files };
  }

  private async fileCounts(periodIds: string[]) {
    const subs = await this.prisma.complianceSubmission.findMany({ where: { periodId: { in: periodIds } }, select: { id: true, periodId: true } });
    const byOwner = await this.prisma.storedFile.groupBy({ by: ['ownerId'], where: { latest: true, OR: [{ ownerType: 'complianceperiod', ownerId: { in: periodIds } }, { ownerType: 'compliancesubmission', ownerId: { in: subs.map((s) => s.id) } }] }, _count: { _all: true } });
    const sub = new Map(subs.map((s) => [s.id, s.periodId]));
    const out = new Map<string, number>();
    for (const f of byOwner) {
      const pid = sub.get(f.ownerId) ?? f.ownerId;
      out.set(pid, (out.get(pid) ?? 0) + f._count._all);
    }
    return out;
  }

  private async load(id: string) {
    const p = await this.prisma.compliancePeriod.findUnique({ where: { id }, include: { task: true } });
    if (!p) throw new NotFoundException('Không tìm thấy kỳ nghĩa vụ.');
    return p;
  }
}
