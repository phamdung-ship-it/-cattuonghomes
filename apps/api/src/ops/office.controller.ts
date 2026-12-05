import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseIntPipe, ParseUUIDPipe, Post, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { sendDocx, textBlocks, writeDocx, type DocxBlock } from '../common/docx';
import { headLines, letterheadOf, logoOf } from '../legal/letterheads.controller';
import { can } from '@home/auth';
import { body, fold, lines, searchText, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { openFile } from '../files/storage';
import type { Letter, LetterKind, LetterStatus, Prisma, RecordFile, ReplaceMode } from '../generated/prisma/client';
import { partsOf } from '../intake/prepare';
import { DocumentReader } from '../intake/reader';
import { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { nextNumber } from '../common/codes';

const OFFICE = 'ops.letters' as const;
const LETTER_TITLE: Partial<Record<LetterKind, string>> = {
  SUBMISSION: 'TỜ TRÌNH', DECISION: 'QUYẾT ĐỊNH', NOTICE: 'THÔNG BÁO', MINUTES: 'BIÊN BẢN', INVITATION: 'GIẤY MỜI', PLAN: 'KẾ HOẠCH', REPORT: 'BÁO CÁO',
  CONTRACT: 'HỢP ĐỒNG', REGULATION: 'QUY CHẾ', PROCEDURE: 'QUY TRÌNH', POLICY: 'CHÍNH SÁCH', AUTHORIZATION: 'GIẤY ỦY QUYỀN', OTHER: 'VĂN BẢN',
};
const ASSIGN = 'ops.letters.assign' as const;
export const LETTER_OUT_RULE = 'LETTER_OUT';
export const LETTER_OUT_LEGAL_RULE = 'LETTER_OUT_LEGAL';
export const RECORD_DESTROY_RULE = 'RECORD_DESTROY';
/** QC-10 Điều 1: a state body's letter about a project goes at once to these seats. */
export const STATE_SEATS = ['HOME-PMO-02', 'HOME-ADM-02'];
/** QT-HC-01 step 4: a signed letter goes out within one day. */
export const ISSUE_DAYS = 1;
const PLACEHOLDER = 'Chưa đọc';

/** QĐ-05 kinds with the code printed in the number: [loại]-[số]/[năm]-HOME. */
export const KINDS: Record<LetterKind, { code: string; label: string }> = {
  LETTER: { code: 'CV', label: 'Công văn' },
  SUBMISSION: { code: 'TTr', label: 'Tờ trình' },
  DECISION: { code: 'QĐ', label: 'Quyết định' },
  NOTICE: { code: 'TB', label: 'Thông báo' },
  MINUTES: { code: 'BB', label: 'Biên bản' },
  INVITATION: { code: 'GM', label: 'Giấy mời' },
  PLAN: { code: 'KH', label: 'Kế hoạch' },
  REPORT: { code: 'BC', label: 'Báo cáo' },
  CONTRACT: { code: 'HĐ', label: 'Hợp đồng' },
  OTHER: { code: 'VB', label: 'Văn bản khác' },
  REGULATION: { code: 'QC', label: 'Quy chế' },
  PROCEDURE: { code: 'QT', label: 'Quy trình' },
  POLICY: { code: 'QyĐ', label: 'Quy định' },
  AUTHORIZATION: { code: 'GUQ', label: 'Giấy ủy quyền' },
};
/** Internal rules: the kinds that can replace, amend or repeal an earlier one (spec v3 §2.2). */
export const RULE_KINDS: LetterKind[] = ['REGULATION', 'PROCEDURE', 'POLICY', 'DECISION'];
export const REPLACE_MODES: Record<ReplaceMode, string> = { REPLACE: 'Thay thế', AMEND: 'Sửa đổi, bổ sung', REPEAL: 'Bãi bỏ' };
const KIND_KEYS = Object.keys(KINDS) as LetterKind[];

export const outNumber = (kind: LetterKind, seq: number, year: number) => `${KINDS[kind].code}-${String(seq).padStart(3, '0')}/${year}-HOME`;

/**
 * The next running number of a register; the advisory lock keeps two clerks from taking the same one (spec v3 VB-02), and a
 * voided number still counts, so it is never handed out again.
 */
export async function nextSeq(tx: Prisma.TransactionClient, direction: 'IN' | 'OUT', year: number): Promise<number> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`letter:${direction}:${year}`}))`;
  const [top, voided] = await Promise.all([
    tx.letter.aggregate({ where: { direction, year }, _max: { seq: true } }),
    tx.letterVoidNumber.aggregate({ where: { direction, year }, _max: { seq: true } }),
  ]);
  return Math.max(top._max.seq ?? 0, voided._max.seq ?? 0) + 1;
}

/**
 * Spec v3 §2.3 numbering of a letter out; shared with the sign-off register's «Lấy số». The empty-number guard in the update
 * turns a second click in another tab into a conflict instead of a second number.
 */
export async function numberLetter(prisma: PrismaService, id: string, userId: string): Promise<string> {
  const cur = await prisma.letter.findUnique({ where: { id } });
  if (!cur) throw new NotFoundException('Không tìm thấy văn bản.');
  if (cur.direction !== 'OUT' || !['PENDING', 'SIGNED'].includes(cur.status)) throw new ConflictException('Chỉ cấp số văn bản đi đang trình ký hoặc đã ký.');
  if (cur.number) throw new ConflictException(`Văn bản đã có số ${cur.number}.`);
  if (cur.status === 'PENDING' && cur.legalReview && cur.requestId && !(await prisma.approvalStep.count({ where: { requestId: cur.requestId, check: true, status: 'APPROVED', positionCode: 'HOME-ADM-02' } }))) throw new ConflictException('Pháp chế chưa kiểm tra, ký nháy văn bản này.');
  const year = Number(vnDay(new Date()).slice(0, 4));
  return prisma.$transaction(async (tx) => {
    const seq = await nextSeq(tx, 'OUT', year);
    const number = outNumber(cur.kind, seq, year);
    const done = await tx.letter.updateMany({ where: { id, number: '' }, data: { year, seq, number, numberedAt: new Date(), numberedById: userId, search: searchText(number, cur.counterpart, cur.subject, cur.summary, cur.body) } });
    if (!done.count) throw new ConflictException('Văn bản vừa được cấp số.');
    return number;
  });
}

/** QT-HC-01 step 5: letters in not assigned in the day, past their handling date, and signed letters not sent the next day. */
export async function overdueLetters(prisma: PrismaService, today: string) {
  const [unassigned, open, signed] = await Promise.all([
    prisma.letter.findMany({ where: { direction: 'IN', status: 'NEW', receivedOn: { lt: new Date(today) } }, orderBy: { receivedOn: 'asc' } }),
    prisma.letter.findMany({ where: { direction: 'IN', status: 'OPEN', replyDue: { lt: new Date(today) } }, orderBy: { replyDue: 'asc' } }),
    prisma.letter.findMany({ where: { direction: 'OUT', status: 'SIGNED', signedAt: { lt: new Date(addDays(today, -ISSUE_DAYS)) } }, orderBy: { signedAt: 'asc' } }),
  ]);
  return { unassigned, open, signed };
}

class InDto {
  @IsDateString({ strict: true }) receivedOn!: string;
  @IsOptional() @IsDateString({ strict: true }) issuedOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) number?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) counterpart?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) subject?: string;
  @IsIn(KIND_KEYS) kind!: LetterKind;
  @IsOptional() @IsString() @Length(1, 20) projectCode?: string | null;
  @IsBoolean() fromState!: boolean;
  @IsBoolean() urgent!: boolean;
  @IsBoolean() confidential!: boolean;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}

class AssignDto {
  @IsUUID() assigneeId!: string;
  @IsArray() @ArrayMaxSize(20) @IsUUID('all', { each: true }) helperIds!: string[];
  @IsDateString({ strict: true }) due!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) note?: string;
}

class TaskDto {
  @IsUUID() assigneeId!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) department?: string;
  @Transform(lines) @IsString() @Length(2, 2000) ask!: string;
  @IsDateString({ strict: true }) due!: string;
}

class ContributionDto {
  @Transform(lines) @IsString() @Length(2, 20_000) contribution!: string;
}

class DoneDto {
  @Transform(lines) @IsString() @Length(2, 2000) result!: string;
}

class DraftDto {
  @IsIn(KIND_KEYS) kind!: LetterKind;
  @Transform(trim) @IsString() @Length(2, 300) counterpart!: string;
  @Transform(trim) @IsString() @Length(2, 500) subject!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 20_000) body?: string;
  @IsOptional() @IsString() @Length(1, 20) projectCode?: string | null;
  @IsOptional() @IsString() @Length(1, 20) entityCode?: string | null;
  @IsOptional() @IsUUID() replyToId?: string | null;
  @IsBoolean() urgent!: boolean;
  @IsBoolean() confidential!: boolean;
  @IsBoolean() legalReview!: boolean;
  @IsOptional() @IsUUID() replacesId?: string | null;
  @IsOptional() @IsIn(Object.keys(REPLACE_MODES)) replaceMode?: ReplaceMode | null;
  @IsOptional() @IsDateString({ strict: true }) effectiveOn?: string | null;
}

class VoidDto {
  @Transform(lines) @IsString() @Length(5, 500) reason!: string;
}

class IssueDto {
  @IsDateString({ strict: true }) issuedOn!: string;
  @IsBoolean() stamped!: boolean;
  @IsOptional() @IsInt() @Min(1) @Max(100) copies?: number;
}

class SealDto {
  @IsDateString({ strict: true }) usedOn!: string;
  @Transform(trim) @IsString() @Length(2, 500) document!: string;
  @Transform(trim) @IsString() @Length(2, 200) signer!: string;
  @IsInt() @Min(1) @Max(100) copies!: number;
}

class RecordDto {
  @IsInt() @Min(2020) @Max(2100) year!: number;
  @Transform(trim) @IsString() @Length(2, 300) title!: string;
  @IsString() @Length(1, 20) department!: string;
  @IsOptional() @IsString() @Length(1, 20) projectCode?: string | null;
  /** Empty keeps the file for good. */
  @IsOptional() @IsInt() @Min(1) @Max(100) retentionYears?: number | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) place?: string;
}

class CopyDto {
  @IsInt() @Min(2020) @Max(2100) from!: number;
  @IsInt() @Min(2020) @Max(2100) to!: number;
}

class FileDto {
  @IsOptional() @IsUUID() recordId?: string | null;
}

class DestroyDto {
  @Transform(trim) @IsString() @Length(2, 500) council!: string;
}

async function bytes(key: string): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of await openFile(key)) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

/** A record's state: open in its year, closed, past its term and so destroyable, being destroyed, destroyed. */
function recordState(r: RecordFile, year: number) {
  if (r.destroyedOn) return 'DESTROYED' as const;
  if (r.destroyRequestId) return 'DESTROYING' as const;
  if (!r.closedOn) return 'OPEN' as const;
  return r.retentionYears !== null && r.year + r.retentionYears < year ? ('EXPIRED' as const) : ('CLOSED' as const);
}

/**
 * OP-04 / QT-HC-01, QC-10: the records office. Letters in are scanned and registered in the day, read by the AI, sent to
 * BOD-01 for a handler (state letters about a project go at once to PMO-02 and Pháp chế); letters out are written, checked by
 * the writer's head, reviewed by Pháp chế when legal, signed by BOD-01, then numbered, sealed and sent by the office.
 */
@Controller('office')
@UseGuards(AccessTokenGuard)
export class OfficeController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(DocumentReader) private readonly reader: DocumentReader,
  ) {
    const signed = async (r: { payload: unknown }) => this.signed((r.payload as { id: string }).id);
    approvals.onApproved(LETTER_OUT_RULE, signed);
    approvals.onApproved(LETTER_OUT_LEGAL_RULE, signed);
    approvals.onApproved(RECORD_DESTROY_RULE, async (r) => {
      await this.prisma.recordFile.update({ where: { id: (r.payload as { id: string }).id }, data: { destroyedOn: new Date(vnDay(new Date())) } });
    });
  }

  @Get('letters')
  async list(@Query('q') q: string | undefined, @Req() req: AuthedRequest) {
    await this.catchUp();
    const words = fold(q ?? '').split(/\s+/).filter(Boolean);
    const rows = await this.prisma.letter.findMany({
      where: { AND: [this.scope(req), ...words.map((w) => ({ search: { contains: w } }))] },
      orderBy: [{ createdAt: 'desc' }],
      take: 2000,
      include: { tasks: { where: { assigneeId: req.auth.sub, submittedAt: null }, select: { id: true } } },
    });
    const names = await this.names(rows.flatMap((r) => [r.assigneeId, r.createdById]));
    const today = vnDay(new Date());
    return {
      canRegister: can(req.auth, OFFICE),
      canReadBooks: can(req.auth, OFFICE, 'ops.letters.view'),
      canAssign: can(req.auth, ASSIGN),
      letters: rows.map((r) => ({ ...this.view(r), assignee: r.assigneeId ? names.get(r.assigneeId) ?? '—' : null, createdBy: names.get(r.createdById) ?? '—', overdue: this.late(r, today), mine: [r.assigneeId, ...r.helperIds].includes(req.auth.sub) || r.tasks.length > 0, draft: r.status === 'DRAFT' && r.createdById === req.auth.sub })),
    };
  }

  /** Whom a letter can be given to, and the AI's choice of seat turned into its holders. */
  @Get('letters/:id')
  async one(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await this.catchUp();
    const r = await this.visible(id, req);
    const [related, record, seats] = await Promise.all([
      this.prisma.letter.findMany({ where: { OR: [{ replyToId: id }, ...(r.replyToId ? [{ id: r.replyToId }] : [])] }, select: { id: true, number: true, subject: true, status: true, replyToId: true, direction: true, seq: true, year: true } }),
      r.recordId ? this.prisma.recordFile.findUnique({ where: { id: r.recordId }, select: { id: true, code: true, title: true } }) : null,
      this.prisma.position.findMany({ select: { code: true, title: true } }),
    ]);
    const me = req.auth.sub;
    const office = can(req.auth, OFFICE);
    const handler = r.assigneeId === me || r.helperIds.includes(me);
    const reading = r.reading as { seat?: string; reason?: string; dueDays?: number } | null;
    const suggested = reading?.seat ? { seat: reading.seat, title: seats.find((s) => s.code === reading.seat)?.title ?? reading.seat, reason: reading.reason ?? '', due: addDays(vnDay(new Date()), reading.dueDays ?? 3), people: await this.people(reading.seat) } : null;
    const draft = r.status === 'DRAFT' && r.createdById === me;
    const [tasks, initials, signedScans, voids, links] = await Promise.all([
      this.prisma.letterTask.findMany({ where: { letterId: id }, orderBy: { createdAt: 'asc' } }),
      this.initials(r.requestId),
      this.prisma.storedFile.count({ where: { ownerType: 'lettersigned', ownerId: id, deletedAt: null, latest: true } }),
      this.prisma.letterVoidNumber.findMany({ where: { letterId: id }, orderBy: { voidedAt: 'asc' }, select: { number: true, reason: true, voidedAt: true } }),
      this.prisma.letter.findMany({ where: { id: { in: [r.replacesId, r.supersededById].filter((x): x is string => !!x) } }, select: { id: true, number: true, subject: true } }),
    ]);
    const names = await this.names([r.assigneeId, r.createdById, r.assignedById, ...r.helperIds, ...tasks.map((t) => t.assigneeId)]);
    const leads = this.leads(r, req);
    return {
      ...this.view(r),
      overdue: this.late(r, vnDay(new Date())),
      assignee: r.assigneeId ? { id: r.assigneeId, name: names.get(r.assigneeId) ?? '—' } : null,
      helpers: r.helperIds.map((h) => ({ id: h, name: names.get(h) ?? '—' })),
      assignedBy: r.assignedById ? names.get(r.assignedById) ?? '—' : null,
      createdBy: names.get(r.createdById) ?? '—',
      replyTo: related.find((x) => x.id === r.replyToId) ?? null,
      replies: related.filter((x) => x.replyToId === id),
      record,
      suggested,
      initials,
      signedScans,
      voids,
      replaces: links.find((x) => x.id === r.replacesId) ?? null,
      supersededBy: links.find((x) => x.id === r.supersededById) ?? null,
      tasks: tasks.map((t) => ({ id: t.id, assignee: { id: t.assigneeId, name: names.get(t.assigneeId) ?? '—' }, department: t.department, ask: t.ask, due: day(t.due), contribution: t.contribution, submittedAt: t.submittedAt, mine: t.assigneeId === me, canSubmit: t.assigneeId === me && r.status === 'OPEN' })),
      replyDraft: this.replyDraft(r, tasks, names),
      can: {
        addTask: leads && r.direction === 'IN' && ['NEW', 'OPEN'].includes(r.status),
        edit: (office && r.direction === 'IN' && ['NEW', 'OPEN'].includes(r.status)) || draft,
        read: office && r.direction === 'IN' && ['NEW', 'OPEN'].includes(r.status),
        assign: can(req.auth, ASSIGN) && r.direction === 'IN' && ['NEW', 'OPEN'].includes(r.status),
        done: (office || r.assigneeId === me) && r.direction === 'IN' && r.status === 'OPEN',
        reply: (office || handler || leads) && r.direction === 'IN' && r.status === 'OPEN',
        submit: draft,
        remove: draft,
        issue: office && r.status === 'SIGNED',
        // The Khối numbers a letter once its leader has signed it (QA 04/12): Dự thảo → kiểm tra → ký → cấp số → phát hành.
        number: office && r.direction === 'OUT' && !r.number && r.status === 'SIGNED',
        voidNumber: office && r.direction === 'OUT' && !!r.number && ['PENDING', 'SIGNED', 'DRAFT'].includes(r.status),
        signedScan: office && r.direction === 'OUT' && ['SIGNED', 'CLOSED'].includes(r.status),
        file: office,
        attach: office || draft,
      },
    };
  }

  /**
   * «Tải Word» of a letter out in the brand form: the issuing entity's letterhead (Nhận diện & sổ số), title, number, Về việc,
   * Kính gửi, body and the signature block. The issuing entity prints it, else the project's investor, else the first letterhead.
   */
  @Get('letters/:id/docx')
  async docx(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Res() res: Response) {
    const r = await this.visible(id, req);
    if (r.direction !== 'OUT') throw new ConflictException('Chỉ xuất Word văn bản đi.');
    const investor = r.projectCode ? (await this.prisma.project.findUnique({ where: { code: r.projectCode }, select: { investorCode: true } }))?.investorCode : null;
    const entityCode = r.entityCode ?? investor ?? (await this.prisma.entityLetterhead.findFirst({ orderBy: { entityCode: 'asc' }, select: { entityCode: true } }))?.entityCode;
    const head = await letterheadOf(this.prisma, entityCode);
    const issuer = head?.fullName ?? '';
    // The Khối's own brand forms («Mẫu 2026_bộ nhận diện», customer log 02/12): letterhead in the page header, the title,
    // «Số» and «Về việc» centred under it, no national motto, and «Nơi nhận» boxed beside the signing title.
    const blocks: DocxBlock[] = [
      ...(r.kind !== 'LETTER' ? [{ kind: 'p' as const, text: LETTER_TITLE[r.kind] ?? r.kind, bold: true, align: 'center' as const, size: 15, after: 0 }] : []),
      { kind: 'p', text: `Số: ${r.number || `……/${head?.docCode ?? ''}`}`, align: 'center', after: 0 },
      { kind: 'p', text: `Về việc: ${r.subject.replace(/^(V\/v|Về việc:?)\s*/i, '')}`, align: 'center', bold: r.kind !== 'LETTER' },
      { kind: 'p', text: `**Kính gửi:** ${r.counterpart}`, align: 'center' },
      ...textBlocks(r.body),
      { kind: 'table', borders: true, widths: [1, 1.2], rows: [[`*Nơi nhận:*\n- Như trên;\n- Lưu: VT.`, `**${issuer}**\n\n\n\n`]], center: false },
    ];
    sendDocx(res, r.number || r.subject, writeDocx({ head: head ? headLines(head) : undefined, logo: await logoOf(this.prisma, entityCode), foot: head?.slogan, blocks }));
  }

  /** Step 1: registered the day it arrives; with a scan and no subject yet, the AI fills it in right after. */
  @Post('letters/in')
  @Need(OFFICE)
  async register(@Body(body(InDto)) dto: InDto, @Req() req: AuthedRequest) {
    const year = Number(dto.receivedOn.slice(0, 4));
    const r = await this.prisma.$transaction(async (tx) => {
      const seq = await nextSeq(tx, 'IN', year);
      return tx.letter.create({ data: { ...this.inData(dto), direction: 'IN', status: 'NEW', year, seq, createdById: req.auth.sub } });
    });
    await this.route(r);
    return { id: r.id, seq: r.seq };
  }

  @Put('letters/:id/in')
  @Need(OFFICE)
  async editIn(@Param('id', ParseUUIDPipe) id: string, @Body(body(InDto)) dto: InDto) {
    const cur = await this.find(id);
    if (cur.direction !== 'IN' || !['NEW', 'OPEN'].includes(cur.status)) throw new ConflictException('Văn bản đã xử lý xong, không sửa được.');
    const r = await this.prisma.letter.update({ where: { id }, data: this.inData(dto) });
    await this.route(r);
    return this.view(r);
  }

  /** Step 1 by AI: kind, sender, subject and summary from the scan, and the seat it suggests; fields the clerk typed stay. */
  @Post('letters/:id/read')
  @HttpCode(200)
  @Need(OFFICE)
  async read(@Param('id', ParseUUIDPipe) id: string) {
    const cur = await this.find(id);
    if (cur.direction !== 'IN') throw new BadRequestException('Chỉ đọc văn bản đến.');
    if (!this.reader.configured()) throw new ConflictException('Chưa cấu hình dịch vụ AI đọc tài liệu.');
    const file = await this.prisma.storedFile.findFirst({ where: { ownerType: 'letter', ownerId: id, deletedAt: null }, orderBy: { createdAt: 'desc' } });
    if (!file) throw new BadRequestException('Đính kèm bản scan văn bản trước.');
    const { parts, note } = await partsOf(file.name, await bytes(file.storageKey));
    const [projects, seats] = await Promise.all([
      this.prisma.project.findMany({ where: { active: true }, select: { code: true, name: true } }),
      this.prisma.position.findMany({ where: { active: true }, select: { code: true, title: true } }),
    ]);
    const a = await this.reader.letter({ fileName: file.name, note, parts, projects, seats, kinds: KIND_KEYS });
    const blank = (v: string) => !v || v === PLACEHOLDER;
    const data: Prisma.LetterUpdateInput = { fromState: cur.fromState || a.fromState, urgent: cur.urgent || a.urgent, summary: a.summary, reading: { ...a } };
    if (!cur.reading) data.kind = a.kind as LetterKind;
    if (blank(cur.number) && a.number) data.number = a.number;
    if (blank(cur.counterpart) && a.counterpart) data.counterpart = a.counterpart;
    if (blank(cur.subject) && a.subject) data.subject = a.subject;
    // The clerk's date stands; the form's default (the day it arrived) gives way to the date printed on the letter.
    if (a.issuedOn && day(cur.issuedOn) === day(cur.receivedOn)) data.issuedOn = new Date(a.issuedOn);
    if (!cur.projectCode && a.projectCode) data.projectCode = a.projectCode;
    const read = await this.prisma.letter.update({ where: { id }, data });
    const r = await this.prisma.letter.update({ where: { id }, data: { search: this.searchOf(read) } });
    await this.route(r);
    return this.view(r);
  }

  /** Step 2: BOD-01 (or the office under a delegation) names the handler, those who help, and the date. */
  @Post('letters/:id/assign')
  @HttpCode(200)
  @Need(ASSIGN)
  async assign(@Param('id', ParseUUIDPipe) id: string, @Body(body(AssignDto)) dto: AssignDto, @Req() req: AuthedRequest) {
    const cur = await this.find(id);
    if (cur.direction !== 'IN' || !['NEW', 'OPEN'].includes(cur.status)) throw new ConflictException('Văn bản này không còn chờ phân công.');
    if (dto.due < vnDay(new Date())) throw new BadRequestException('Hạn xử lý không được trước hôm nay.');
    const helpers = [...new Set(dto.helperIds)].filter((h) => h !== dto.assigneeId);
    const active = await this.prisma.user.count({ where: { id: { in: [dto.assigneeId, ...helpers] }, status: 'ACTIVE' } });
    if (active !== helpers.length + 1) throw new BadRequestException('Người được giao không còn làm việc.');
    const r = await this.prisma.letter.update({
      where: { id },
      data: { status: 'OPEN', assigneeId: dto.assigneeId, helperIds: helpers, replyDue: new Date(dto.due), assignedById: req.auth.sub, assignedAt: new Date(), note: [cur.note, dto.note && `Chỉ đạo: ${dto.note}`].filter(Boolean).join('\n') },
    });
    const fresh = [dto.assigneeId, ...helpers].filter((u) => u !== cur.assigneeId && !cur.helperIds.includes(u));
    if (fresh.length) {
      await this.notifications.notify(fresh, { title: `${dto.assigneeId === fresh[0] ? 'Xử lý' : 'Phối hợp xử lý'} văn bản đến số ${r.seq}: ${r.subject}`, body: `${r.counterpart} · hạn ${dto.due.split('-').reverse().join('/')}`, link: `/van-thu/${id}` });
    }
    return this.view(r);
  }

  /** The handler closes the letter with what was done; an answer in writing goes through a letter out instead. */
  @Post('letters/:id/done')
  @HttpCode(200)
  async done(@Param('id', ParseUUIDPipe) id: string, @Body(body(DoneDto)) dto: DoneDto, @Req() req: AuthedRequest) {
    const cur = await this.find(id);
    if (cur.direction !== 'IN' || cur.status !== 'OPEN') throw new ConflictException('Văn bản không còn chờ xử lý.');
    if (cur.assigneeId !== req.auth.sub && !can(req.auth, OFFICE)) throw new ForbiddenException('Chỉ người chủ trì xử lý đóng văn bản.');
    await this.prisma.letter.update({ where: { id }, data: { status: 'CLOSED', note: [cur.note, `Kết quả: ${dto.result}`].filter(Boolean).join('\n') } });
    if (cur.assignedById && cur.assignedById !== req.auth.sub) await this.notifications.notify([cur.assignedById], { title: `Đã xử lý văn bản đến số ${cur.seq}: ${cur.subject}`, body: dto.result, link: `/van-thu/${id}` });
    return { ok: true };
  }

  /** L18: the head of Tổng hợp asks a department for one piece of the answer; several departments can each be asked. */
  @Post('letters/:id/tasks')
  async addTask(@Param('id', ParseUUIDPipe) id: string, @Body(body(TaskDto)) dto: TaskDto, @Req() req: AuthedRequest) {
    const cur = await this.find(id);
    if (cur.direction !== 'IN' || !['NEW', 'OPEN'].includes(cur.status)) throw new ConflictException('Văn bản này không còn chờ xử lý.');
    if (!this.leads(cur, req)) throw new ForbiddenException('Chỉ người phân công hoặc chủ trì xử lý giao việc cho phòng ban.');
    if (dto.due < vnDay(new Date())) throw new BadRequestException('Hạn nộp không được trước hôm nay.');
    if (!(await this.prisma.user.count({ where: { id: dto.assigneeId, status: 'ACTIVE' } }))) throw new BadRequestException('Người được giao không còn làm việc.');
    const me = req.auth.sub;
    const [task] = await this.prisma.$transaction([
      this.prisma.letterTask.create({ data: { letterId: id, assigneeId: dto.assigneeId, department: dto.department ?? '', ask: dto.ask, due: new Date(dto.due), createdById: me } }),
      ...(cur.status === 'NEW' ? [this.prisma.letter.update({ where: { id }, data: { status: 'OPEN', assigneeId: cur.assigneeId ?? me, assignedById: cur.assignedById ?? me, assignedAt: cur.assignedAt ?? new Date(), replyDue: cur.replyDue ?? new Date(dto.due) } })] : []),
    ]);
    await this.notifications.notify([dto.assigneeId], { title: `Cung cấp số liệu cho văn bản đến số ${cur.seq}: ${cur.subject}`.slice(0, 200), body: `${dto.ask} · hạn ${dto.due.split('-').reverse().join('/')}`, link: `/van-thu/${id}` });
    return { id: task.id };
  }

  @Delete('letter-tasks/:taskId')
  async removeTask(@Param('taskId', ParseUUIDPipe) taskId: string, @Req() req: AuthedRequest) {
    const t = await this.prisma.letterTask.findUnique({ where: { id: taskId }, include: { letter: true } });
    if (!t) throw new NotFoundException('Không tìm thấy việc.');
    if (!this.leads(t.letter, req)) throw new ForbiddenException('Chỉ người giao việc xoá được.');
    if (t.submittedAt) throw new ConflictException('Phòng ban đã nộp, không xoá được.');
    await this.prisma.letterTask.delete({ where: { id: taskId } });
    return { ok: true };
  }

  /** L18: the department hands in its piece (text, plus files on owner «lettertask»); the one who asked hears of it. */
  @Post('letter-tasks/:taskId/submit')
  @HttpCode(200)
  async submitTask(@Param('taskId', ParseUUIDPipe) taskId: string, @Body(body(ContributionDto)) dto: ContributionDto, @Req() req: AuthedRequest) {
    const t = await this.prisma.letterTask.findUnique({ where: { id: taskId }, include: { letter: true } });
    if (!t) throw new NotFoundException('Không tìm thấy việc.');
    if (t.assigneeId !== req.auth.sub) throw new ForbiddenException('Chỉ người được giao nộp phần việc này.');
    if (t.letter.status !== 'OPEN') throw new ConflictException('Văn bản không còn chờ xử lý.');
    await this.prisma.letterTask.update({ where: { id: taskId }, data: { contribution: dto.contribution, submittedAt: new Date() } });
    const left = await this.prisma.letterTask.count({ where: { letterId: t.letterId, submittedAt: null } });
    const who = (await this.names([t.assigneeId])).get(t.assigneeId) ?? '';
    const to = [...new Set([t.createdById, t.letter.assigneeId].filter((u): u is string => !!u && u !== req.auth.sub))];
    await this.notifications.notify(to, { title: `${t.department || who} đã nộp số liệu cho văn bản đến số ${t.letter.seq}${left ? ` (còn ${left} phần)` : ' · đã đủ, soạn văn bản trả lời'}`.slice(0, 200), body: t.ask, link: `/van-thu/${t.letterId}` });
    return { ok: true, left };
  }

  /** Step 3: anyone holding a seat writes a letter out; an answer is linked to the letter in it answers. */
  @Post('letters/out')
  async draft(@Body(body(DraftDto)) dto: DraftDto, @Req() req: AuthedRequest) {
    if (!req.auth.positions.length) throw new ForbiddenException('Chỉ người giữ vị trí trong Khối soạn văn bản đi.');
    if (dto.replyToId) await this.answerable(dto.replyToId, req);
    await this.replaceable(dto, null);
    const r = await this.prisma.letter.create({ data: { ...this.outData(dto), direction: 'OUT', status: 'DRAFT', issuedOn: new Date(vnDay(new Date())), createdById: req.auth.sub } });
    return { id: r.id };
  }

  @Put('letters/:id/out')
  async editDraft(@Param('id', ParseUUIDPipe) id: string, @Body(body(DraftDto)) dto: DraftDto, @Req() req: AuthedRequest) {
    const cur = await this.own(id, req);
    if (dto.replyToId && dto.replyToId !== cur.replyToId) await this.answerable(dto.replyToId, req);
    await this.replaceable(dto, id);
    return this.view(await this.prisma.letter.update({ where: { id }, data: this.outData(dto) }));
  }

  @Delete('letters/:id')
  async remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await this.own(id, req);
    await this.prisma.$transaction([
      this.prisma.letter.delete({ where: { id } }),
      this.prisma.storedFile.updateMany({ where: { ownerType: 'letter', ownerId: id, deletedAt: null }, data: { deletedAt: new Date() } }),
    ]);
    return { ok: true };
  }

  /** Step 3: the head checks, Pháp chế reviews when legal or external, BOD-01 signs (QC-10 Điều 2). */
  @Post('letters/:id/submit')
  @HttpCode(200)
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const cur = await this.own(id, req);
    const files = await this.prisma.storedFile.count({ where: { ownerType: 'letter', ownerId: id, deletedAt: null } });
    if (!files && cur.body.trim().length < 20) throw new BadRequestException('Đính kèm bản dự thảo hoặc viết nội dung văn bản trước khi trình.');
    const approval = await this.approvals.submit({
      ruleCode: cur.legalReview ? LETTER_OUT_LEGAL_RULE : LETTER_OUT_RULE, docRef: `VBĐI-${id.slice(0, 8)}`, title: `${KINDS[cur.kind].label} gửi ${cur.counterpart}: ${cur.subject}`, amount: 0,
      link: `/van-thu/${id}`, createdById: req.auth.sub, projectCode: cur.projectCode ?? undefined, payload: { id },
    });
    await this.prisma.letter.update({ where: { id }, data: { status: 'PENDING', requestId: approval.id } });
    return { ok: true, requestId: approval.id };
  }

  /** Step 4: the office numbers it, seals or signs it digitally, sends it and keeps the original; the letter it answers is answered. */
  @Post('letters/:id/issue')
  @HttpCode(200)
  @Need(OFFICE)
  async issue(@Param('id', ParseUUIDPipe) id: string, @Body(body(IssueDto)) dto: IssueDto, @Req() req: AuthedRequest) {
    const cur = await this.find(id);
    if (cur.status !== 'SIGNED') throw new ConflictException('Văn bản chưa được ký duyệt.');
    if (dto.issuedOn < day(cur.signedAt ?? cur.updatedAt)!) throw new BadRequestException('Ngày phát hành không được trước ngày ký.');
    const signer = await this.signer(cur.requestId);
    const year = Number(dto.issuedOn.slice(0, 4));
    const r = await this.prisma.$transaction(async (tx) => {
      // A number Hành chính gave before the signature stands; otherwise the letter is numbered as it goes out.
      const given = cur.number && cur.seq ? { year: cur.year!, seq: cur.seq, number: cur.number } : null;
      const seq = given?.seq ?? (await nextSeq(tx, 'OUT', year));
      const number = given?.number ?? outNumber(cur.kind, seq, year);
      const out = await tx.letter.update({ where: { id }, data: { status: 'CLOSED', year: given?.year ?? year, seq, number, issuedOn: new Date(dto.issuedOn), stamped: dto.stamped, ...(!given && { numberedAt: new Date(), numberedById: req.auth.sub }), search: searchText(number, cur.counterpart, cur.subject, cur.summary, cur.body) } });
      // Spec v3 VB-03: the older rule changes only now, on the date the new one takes effect.
      if (cur.replacesId && cur.replaceMode) {
        await tx.letter.updateMany({ where: { id: cur.replacesId, supersededById: null }, data: { supersededById: id, supersededOn: cur.effectiveOn ?? new Date(dto.issuedOn), supersededMode: cur.replaceMode } });
      }
      if (dto.stamped) await tx.sealUse.create({ data: { usedOn: new Date(dto.issuedOn), letterId: id, document: `${number} ${cur.subject}`, signer, copies: dto.copies ?? 1, byId: req.auth.sub } });
      if (cur.replyToId) await tx.letter.updateMany({ where: { id: cur.replyToId, status: { in: ['OPEN', 'NEW'] } }, data: { status: 'ANSWERED' } });
      return out;
    });
    await this.notifications.notify([cur.createdById], { title: `Đã phát hành ${r.number}: ${r.subject}`, body: `Gửi ${r.counterpart}`, link: `/van-thu/${id}` });
    return this.view(r);
  }

  /**
   * Spec v3 §2.3: Hành chính numbers the letter before it is signed: once Pháp chế has initialled it when it needed a legal
   * check, or once the leader has signed. A letter is numbered once; a wrong number is voided, never handed out again.
   */
  @Post('letters/:id/number')
  @HttpCode(200)
  @Need(OFFICE)
  async giveNumber(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const cur = await this.find(id);
    const r = await numberLetter(this.prisma, id, req.auth.sub);
    await this.notifications.notify([cur.createdById], { title: `Đã cấp số ${r}: ${cur.subject}`.slice(0, 200), link: `/van-thu/${id}` });
    return { ok: true, number: r };
  }

  /** Spec v3 §2.5: a wrong number is voided with its reason; it stays in the register and the letter can be numbered again. */
  @Post('letters/:id/void-number')
  @HttpCode(200)
  @Need(OFFICE)
  async voidNumber(@Param('id', ParseUUIDPipe) id: string, @Body(body(VoidDto)) dto: VoidDto, @Req() req: AuthedRequest) {
    const cur = await this.find(id);
    if (cur.direction !== 'OUT' || !cur.number || !cur.seq || !cur.year) throw new ConflictException('Văn bản chưa có số.');
    if (cur.status === 'CLOSED') throw new ConflictException('Văn bản đã phát hành, không hủy số được; ban hành văn bản thay thế.');
    await this.prisma.$transaction([
      this.prisma.letterVoidNumber.create({ data: { direction: 'OUT', year: cur.year, seq: cur.seq, number: cur.number, letterId: id, reason: dto.reason, voidedById: req.auth.sub } }),
      this.prisma.letter.update({ where: { id }, data: { year: null, seq: null, number: '', numberedAt: null, numberedById: null, search: searchText(cur.counterpart, cur.subject, cur.summary, cur.body) } }),
    ]);
    return { ok: true };
  }

  /** Spec v3 §2.2 «Sổ văn bản»: every number of the year in order, issued, waiting to go out, or voided with its reason. */
  @Get('register')
  @Need(OFFICE, 'ops.letters.view')
  async numberBook(@Query('year') year: string | undefined) {
    const y = Number(year) || Number(vnDay(new Date()).slice(0, 4));
    const [letters, voids] = await Promise.all([
      this.prisma.letter.findMany({ where: { direction: 'OUT', year: y, seq: { not: null } }, select: { id: true, seq: true, number: true, kind: true, subject: true, counterpart: true, status: true, issuedOn: true, numberedAt: true, numberedById: true } }),
      this.prisma.letterVoidNumber.findMany({ where: { direction: 'OUT', year: y } }),
    ]);
    const names = await this.names([...letters.map((l) => l.numberedById), ...voids.map((v) => v.voidedById)]);
    const rows = [
      ...letters.map((l) => ({ id: l.id, letterId: l.id, seq: l.seq!, number: l.number, kind: l.kind, subject: l.subject, counterpart: l.counterpart, state: l.status === 'CLOSED' ? 'ISSUED' : 'NUMBERED', on: l.status === 'CLOSED' ? day(l.issuedOn) : day(l.numberedAt), by: l.numberedById ? names.get(l.numberedById) ?? '—' : '—', reason: '' })),
      ...voids.map((v) => ({ id: v.id, letterId: v.letterId, seq: v.seq, number: v.number, kind: null, subject: '', counterpart: '', state: 'VOID', on: day(v.voidedAt), by: names.get(v.voidedById) ?? '—', reason: v.reason })),
    ].sort((a, b) => b.seq - a.seq);
    return { year: y, rows };
  }

  /** Spec v3 §2.4: issued internal rules on the same subject, so a new one names what it replaces instead of living beside it. */
  @Get('letters-similar')
  async similar(@Query('q') q: string | undefined, @Query('except') except: string | undefined) {
    const words = fold(q ?? '').split(/\s+/).filter((w) => w.length > 2 && !['quy', 'che', 'trinh', 'dinh', 'ban', 'hanh', 'cua', 'cho', 've', 'viec'].includes(w));
    if (!words.length) return [];
    const rows = await this.prisma.letter.findMany({
      where: { direction: 'OUT', status: 'CLOSED', kind: { in: RULE_KINDS }, supersededById: null, ...(except && { id: { not: except } }), OR: words.map((w) => ({ search: { contains: w } })) },
      select: { id: true, number: true, subject: true, kind: true, issuedOn: true, search: true },
      take: 50,
    });
    return rows
      .map((r) => ({ id: r.id, number: r.number, subject: r.subject, kind: KINDS[r.kind].label, issuedOn: day(r.issuedOn), hits: words.filter((w) => r.search.includes(w)).length }))
      .filter((r) => r.hits >= Math.min(2, words.length))
      .sort((a, b) => b.hits - a.hits)
      .slice(0, 5);
  }

  /** QC-10 Điều 4: a letter kept in a file of records. */
  @Put('letters/:id/record')
  @Need(OFFICE)
  async file(@Param('id', ParseUUIDPipe) id: string, @Body(body(FileDto)) dto: FileDto) {
    await this.find(id);
    if (dto.recordId) {
      const rec = await this.prisma.recordFile.findUnique({ where: { id: dto.recordId } });
      if (!rec) throw new NotFoundException('Không tìm thấy hồ sơ.');
      if (rec.destroyedOn || rec.destroyRequestId) throw new ConflictException('Hồ sơ đã huỷ hoặc đang trình huỷ.');
    }
    await this.prisma.letter.update({ where: { id }, data: { recordId: dto.recordId ?? null } });
    return { ok: true };
  }

  /** Step 5: the weekly overdue report, for the office and ADM-01. */
  @Get('overdue')
  async overdue(@Req() req: AuthedRequest) {
    if (!can(req.auth, OFFICE, ASSIGN)) throw new ForbiddenException('Chỉ văn thư và lãnh đạo xem báo cáo quá hạn.');
    const today = vnDay(new Date());
    const o = await overdueLetters(this.prisma, today);
    const names = await this.names([...o.open, ...o.unassigned, ...o.signed].flatMap((r) => [r.assigneeId, r.createdById]));
    const row = (r: Letter, since: string) => ({ ...this.view(r), assignee: r.assigneeId ? names.get(r.assigneeId) ?? '—' : null, createdBy: names.get(r.createdById) ?? '—', since, late: Math.max(1, Math.round((Date.parse(today) - Date.parse(since)) / 86_400_000)) });
    return {
      unassigned: o.unassigned.map((r) => row(r, day(r.receivedOn)!)),
      open: o.open.map((r) => row(r, day(r.replyDue)!)),
      signed: o.signed.map((r) => row(r, addDays(day(r.signedAt)!, ISSUE_DAYS))),
    };
  }

  /** QC-10 Điều 3: the seal book. */
  @Get('seal')
  @Need(OFFICE, 'ops.letters.view')
  async seal(@Query('year', new ParseIntPipe({ optional: true })) year: number | undefined) {
    const y = year ?? Number(vnDay(new Date()).slice(0, 4));
    const rows = await this.prisma.sealUse.findMany({ where: { usedOn: { gte: new Date(`${y}-01-01`), lte: new Date(`${y}-12-31`) } }, orderBy: [{ usedOn: 'desc' }, { createdAt: 'desc' }] });
    const names = await this.names(rows.map((r) => r.byId));
    return rows.map((r) => ({ id: r.id, usedOn: day(r.usedOn), letterId: r.letterId, document: r.document, signer: r.signer, copies: r.copies, by: names.get(r.byId) ?? '—' }));
  }

  /** A seal on a paper that is not a letter out (a contract, a minute), still only on one signed by the right person. */
  @Post('seal')
  @Need(OFFICE)
  async addSeal(@Body(body(SealDto)) dto: SealDto, @Req() req: AuthedRequest) {
    if (dto.usedOn > vnDay(new Date())) throw new BadRequestException('Không ghi sổ dấu cho ngày chưa tới.');
    const r = await this.prisma.sealUse.create({ data: { usedOn: new Date(dto.usedOn), document: dto.document, signer: dto.signer, copies: dto.copies, byId: req.auth.sub } });
    return { id: r.id };
  }

  /** QC-10 Điều 4: the year's list of record files, by project or department. */
  @Get('records')
  async records(@Query('year', new ParseIntPipe({ optional: true })) year: number | undefined, @Req() req: AuthedRequest) {
    if (!can(req.auth, OFFICE, ASSIGN)) throw new ForbiddenException('Chỉ văn thư xem danh mục hồ sơ.');
    await this.catchUpRecords();
    const now = Number(vnDay(new Date()).slice(0, 4));
    const y = year ?? now;
    const [rows, counts, departments, years] = await Promise.all([
      this.prisma.recordFile.findMany({ where: { year: y }, orderBy: [{ department: 'asc' }, { code: 'asc' }] }),
      this.prisma.letter.groupBy({ by: ['recordId'], where: { record: { year: y } }, _count: true }),
      this.prisma.department.findMany({ where: { active: true }, orderBy: { sortOrder: 'asc' }, select: { code: true, name: true } }),
      this.prisma.recordFile.findMany({ distinct: ['year'], select: { year: true }, orderBy: { year: 'desc' } }),
    ]);
    const n = new Map(counts.map((c) => [c.recordId, c._count]));
    return {
      canEdit: can(req.auth, OFFICE),
      year: y,
      years: [...new Set([now, now + 1, ...years.map((x) => x.year)])].sort((a, b) => b - a),
      departments,
      records: rows.map((r) => ({ ...this.recordView(r, now), letters: n.get(r.id) ?? 0 })),
    };
  }

  @Get('records/:id')
  async record(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    if (!can(req.auth, OFFICE, ASSIGN)) throw new ForbiddenException('Chỉ văn thư xem hồ sơ lưu trữ.');
    await this.catchUpRecords();
    const r = await this.prisma.recordFile.findUnique({ where: { id }, include: { letters: { orderBy: { issuedOn: 'asc' } } } });
    if (!r) throw new NotFoundException('Không tìm thấy hồ sơ.');
    const departments = await this.prisma.department.findMany({ where: { active: true }, orderBy: { sortOrder: 'asc' }, select: { code: true, name: true } });
    return { ...this.recordView(r, Number(vnDay(new Date()).slice(0, 4))), canEdit: can(req.auth, OFFICE), departments, letters: r.letters.map((l) => this.view(l)) };
  }

  @Post('records')
  @Need(OFFICE)
  async addRecord(@Body(body(RecordDto)) dto: RecordDto, @Req() req: AuthedRequest) {
    const r = await this.prisma.$transaction(async (tx) => tx.recordFile.create({ data: { ...this.recordData(dto), code: await this.recordCode(tx, dto), createdById: req.auth.sub } }));
    return { id: r.id, code: r.code };
  }

  @Put('records/:id')
  @Need(OFFICE)
  async editRecord(@Param('id', ParseUUIDPipe) id: string, @Body(body(RecordDto)) dto: RecordDto) {
    const cur = await this.prisma.recordFile.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không tìm thấy hồ sơ.');
    if (cur.destroyedOn || cur.destroyRequestId) throw new ConflictException('Hồ sơ đã huỷ hoặc đang trình huỷ.');
    if (dto.year !== cur.year) throw new BadRequestException('Không đổi năm của hồ sơ; lập hồ sơ mới cho năm khác.');
    await this.prisma.recordFile.update({ where: { id }, data: this.recordData(dto) });
    return { ok: true };
  }

  @Delete('records/:id')
  @Need(OFFICE)
  async removeRecord(@Param('id', ParseUUIDPipe) id: string) {
    if (await this.prisma.letter.count({ where: { recordId: id } })) throw new ConflictException('Hồ sơ đã có văn bản; chuyển văn bản sang hồ sơ khác trước.');
    if (await this.prisma.storedFile.count({ where: { ownerType: 'record', ownerId: id, deletedAt: null } })) throw new ConflictException('Hồ sơ đã có tệp; không xoá được.');
    await this.prisma.recordFile.delete({ where: { id } });
    return { ok: true };
  }

  /** The year's list is issued from last year's: same files, new codes. */
  @Post('records/copy')
  @HttpCode(200)
  @Need(OFFICE)
  async copy(@Body(body(CopyDto)) dto: CopyDto, @Req() req: AuthedRequest) {
    if (dto.to <= dto.from) throw new BadRequestException('Chỉ sao danh mục sang năm sau.');
    const [from, have] = await Promise.all([
      this.prisma.recordFile.findMany({ where: { year: dto.from, destroyedOn: null }, orderBy: { code: 'asc' } }),
      this.prisma.recordFile.findMany({ where: { year: dto.to }, select: { title: true, department: true, projectCode: true } }),
    ]);
    const key = (r: { title: string; department: string; projectCode: string | null }) => `${r.department}|${r.projectCode ?? ''}|${fold(r.title)}`;
    const taken = new Set(have.map(key));
    let added = 0;
    for (const r of from.filter((x) => !taken.has(key(x)))) {
      const dto2 = { year: dto.to, title: r.title, department: r.department, projectCode: r.projectCode, retentionYears: r.retentionYears, place: r.place };
      await this.prisma.$transaction(async (tx) => tx.recordFile.create({ data: { ...this.recordData(dto2), code: await this.recordCode(tx, dto2), createdById: req.auth.sub } }));
      added++;
    }
    return { added };
  }

  @Post('records/:id/close')
  @HttpCode(200)
  @Need(OFFICE)
  async closeRecord(@Param('id', ParseUUIDPipe) id: string) {
    const cur = await this.prisma.recordFile.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không tìm thấy hồ sơ.');
    await this.prisma.recordFile.update({ where: { id }, data: { closedOn: cur.closedOn ? null : new Date(vnDay(new Date())) } });
    return { ok: true };
  }

  /** QC-10 Điều 4: past its term, destroyed by a council with minutes, on BOD-01's approval. */
  @Post('records/:id/destroy')
  @HttpCode(200)
  @Need(OFFICE)
  async destroy(@Param('id', ParseUUIDPipe) id: string, @Body(body(DestroyDto)) dto: DestroyDto, @Req() req: AuthedRequest) {
    await this.catchUpRecords();
    const cur = await this.prisma.recordFile.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không tìm thấy hồ sơ.');
    if (recordState(cur, Number(vnDay(new Date()).slice(0, 4))) !== 'EXPIRED') throw new ConflictException('Chỉ huỷ hồ sơ đã đóng và hết thời hạn lưu trữ.');
    if (!(await this.prisma.storedFile.count({ where: { ownerType: 'record', ownerId: id, deletedAt: null } }))) throw new BadRequestException('Đính kèm biên bản của hội đồng huỷ hồ sơ trước.');
    const approval = await this.approvals.submit({
      ruleCode: RECORD_DESTROY_RULE, docRef: cur.code, title: `Huỷ hồ sơ ${cur.code}: ${cur.title}`, amount: 0, link: `/ho-so-luu-tru/${id}`, createdById: req.auth.sub, projectCode: cur.projectCode ?? undefined, payload: { id },
    });
    await this.prisma.recordFile.update({ where: { id }, data: { destroyRequestId: approval.id, destroyCouncil: dto.council } });
    return { ok: true };
  }

  private async signed(id: string) {
    const r = await this.prisma.letter.findUnique({ where: { id } });
    if (!r || r.status !== 'PENDING') throw new ConflictException('Văn bản không còn chờ ký.');
    await this.prisma.letter.update({ where: { id }, data: { status: 'SIGNED', signedAt: new Date() } });
    const office = [...new Set([...(await this.notifications.holdersOf('HOME-ADM-03')), ...(await this.notifications.holdersOf('HOME-ADM-01'))])];
    await this.notifications.notify(office, { title: `Phát hành văn bản đã ký: ${r.subject}`, body: `Gửi ${r.counterpart} · trong ${ISSUE_DAYS} ngày`, link: `/van-thu/${id}` });
  }

  /** A letter out rejected or withdrawn in the approvals screen goes back to its writer as a draft. */
  private async catchUp() {
    const pending = await this.prisma.letter.findMany({ where: { status: 'PENDING', requestId: { not: null } }, select: { id: true, requestId: true } });
    const moved = await lapsed(this.prisma, pending.map((p) => p.requestId));
    const back = pending.filter((p) => moved.has(p.requestId!)).map((p) => p.id);
    if (back.length) await this.prisma.letter.updateMany({ where: { id: { in: back } }, data: { status: 'DRAFT' } });
  }

  private async catchUpRecords() {
    const pending = await this.prisma.recordFile.findMany({ where: { destroyRequestId: { not: null }, destroyedOn: null }, select: { id: true, destroyRequestId: true } });
    const moved = await lapsed(this.prisma, pending.map((p) => p.destroyRequestId));
    const back = pending.filter((p) => moved.has(p.destroyRequestId!)).map((p) => p.id);
    if (back.length) await this.prisma.recordFile.updateMany({ where: { id: { in: back } }, data: { destroyRequestId: null } });
  }

  /** QC-10 Điều 1: once it is known to be a state body's letter about a project, PMO-02 and Pháp chế hear of it at once. */
  private async route(r: Letter) {
    if (r.routedAt || !r.fromState || !r.projectCode) return;
    const claimed = await this.prisma.letter.updateMany({ where: { id: r.id, routedAt: null }, data: { routedAt: new Date() } });
    if (!claimed.count) return;
    const people = [...new Set((await Promise.all(STATE_SEATS.map((s) => this.notifications.holdersOf(s)))).flat())];
    await this.notifications.notify(people, { title: `Văn bản cơ quan nhà nước về dự án ${r.projectCode}: ${r.subject}`, body: `${r.counterpart}${r.number ? ` · số ${r.number}` : ''}`, link: `/van-thu/${r.id}` });
  }

  /** The office and BOD-01 see the whole register; project staff see the project's open letters; everyone sees what they write or handle. */
  private scope(req: AuthedRequest): Prisma.LetterWhereInput {
    if (can(req.auth, OFFICE, ASSIGN)) return {};
    const me = req.auth.sub;
    return {
      OR: [
        { createdById: me }, { assigneeId: me }, { helperIds: { has: me } }, { tasks: { some: { assigneeId: me } } },
        ...(can(req.auth, 'pm.dossier.view', 'pm.dossier') ? [{ projectCode: { not: null }, confidential: false, status: { notIn: ['DRAFT', 'PENDING'] as LetterStatus[] } }] : []),
        ...(req.auth.positions.some((p) => STATE_SEATS.includes(p)) ? [{ routedAt: { not: null } }] : []),
      ],
    };
  }

  private async visible(id: string, req: AuthedRequest) {
    const r = await this.prisma.letter.findFirst({ where: { AND: [{ id }, this.scope(req)] } });
    if (!r) throw new NotFoundException('Không tìm thấy văn bản, hoặc bạn không được xem.');
    return r;
  }

  private async answerable(id: string, req: AuthedRequest) {
    const r = await this.visible(id, req);
    if (r.direction !== 'IN' || r.status !== 'OPEN') throw new BadRequestException('Chỉ trả lời văn bản đến đang chờ xử lý.');
  }

  private async own(id: string, req: AuthedRequest) {
    const cur = await this.find(id);
    if (cur.createdById !== req.auth.sub) throw new ForbiddenException('Chỉ người soạn sửa văn bản này.');
    if (cur.status !== 'DRAFT') throw new ConflictException('Văn bản đã trình ký, không sửa được.');
    return cur;
  }

  private async find(id: string) {
    const r = await this.prisma.letter.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Không tìm thấy văn bản.');
    return r;
  }

  /** Spec v3 §2.3 «ký nháy»: the checks passed before the signature, Pháp chế's among them. */
  private async initials(requestId: string | null) {
    if (!requestId) return [];
    const steps = await this.prisma.approvalStep.findMany({ where: { requestId, check: true, status: 'APPROVED' }, orderBy: { order: 'asc' }, select: { label: true, positionCode: true, decidedById: true, decidedAt: true, note: true } });
    const names = await this.names(steps.map((s) => s.decidedById));
    return steps.map((s) => ({ label: s.label, by: s.decidedById ? names.get(s.decidedById) ?? '—' : '—', at: s.decidedAt, note: s.note ?? '', legal: s.positionCode === 'HOME-ADM-02' }));
  }

  /** The rule a draft replaces must be an issued internal rule still in force. */
  private async replaceable(dto: DraftDto, self: string | null) {
    if (!dto.replacesId) return;
    if (!RULE_KINDS.includes(dto.kind)) throw new BadRequestException('Chỉ quy chế, quy trình, quy định hoặc quyết định mới thay thế văn bản cũ.');
    if (!dto.replaceMode) throw new BadRequestException('Chọn hình thức: thay thế, sửa đổi bổ sung hay bãi bỏ.');
    if (dto.replacesId === self) throw new BadRequestException('Văn bản không thay thế chính nó.');
    const old = await this.prisma.letter.findUnique({ where: { id: dto.replacesId }, select: { direction: true, status: true, kind: true, supersededById: true } });
    if (!old || old.direction !== 'OUT' || old.status !== 'CLOSED' || !RULE_KINDS.includes(old.kind)) throw new BadRequestException('Văn bản bị thay thế phải là quy chế, quy trình, quy định đã ban hành.');
    if (old.supersededById) throw new ConflictException('Văn bản này đã bị thay thế hoặc bãi bỏ.');
  }

  /** The seat that signed last, as printed in the seal book. */
  private async signer(requestId: string | null) {
    if (!requestId) return '—';
    const step = await this.prisma.approvalStep.findFirst({ where: { requestId, status: 'APPROVED', check: false }, orderBy: { order: 'desc' }, select: { label: true, decidedById: true } });
    if (!step) return '—';
    const who = step.decidedById ? (await this.prisma.user.findUnique({ where: { id: step.decidedById }, select: { fullName: true } }))?.fullName : null;
    return [who, step.label].filter(Boolean).join(' · ');
  }

  private async people(seat: string) {
    const ids = await this.notifications.holdersOf(seat);
    return [...(await this.names(ids))].map(([value, label]) => ({ value, label }));
  }

  private async recordCode(tx: Prisma.TransactionClient, dto: Pick<RecordDto, 'year' | 'department' | 'projectCode'>) {
    const prefix = `HS-${dto.year}-${dto.projectCode || dto.department}-`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${prefix}))`;
    const last = await tx.recordFile.findFirst({ where: { code: { startsWith: prefix } }, orderBy: { code: 'desc' }, select: { code: true } });
    return `${prefix}${String(nextNumber(last, prefix)).padStart(3, '0')}`;
  }

  private recordData(dto: Omit<RecordDto, 'place'> & { place?: string }) {
    return { year: dto.year, title: dto.title, department: dto.department, projectCode: dto.projectCode || null, retentionYears: dto.retentionYears ?? null, place: dto.place ?? '' };
  }

  private recordView(r: RecordFile, year: number) {
    return {
      id: r.id, code: r.code, year: r.year, title: r.title, department: r.department, projectCode: r.projectCode, retentionYears: r.retentionYears, place: r.place,
      closedOn: day(r.closedOn), destroyedOn: day(r.destroyedOn), destroyCouncil: r.destroyCouncil, destroyRequestId: r.destroyRequestId,
      keepUntil: r.retentionYears === null ? null : r.year + r.retentionYears, state: recordState(r, year),
    };
  }

  private inData(dto: InDto) {
    const d = {
      receivedOn: new Date(dto.receivedOn), issuedOn: new Date(dto.issuedOn || dto.receivedOn), number: dto.number ?? '', counterpart: dto.counterpart || PLACEHOLDER, subject: dto.subject || PLACEHOLDER,
      kind: dto.kind, projectCode: dto.projectCode || null, fromState: dto.fromState, urgent: dto.urgent, confidential: dto.confidential, note: dto.note ?? '',
    };
    return { ...d, search: searchText(d.number, d.counterpart, d.subject) };
  }

  private outData(dto: DraftDto) {
    return {
      kind: dto.kind, counterpart: dto.counterpart, subject: dto.subject, body: dto.body ?? '', projectCode: dto.projectCode || null, entityCode: dto.entityCode || null, replyToId: dto.replyToId || null,
      urgent: dto.urgent, confidential: dto.confidential, legalReview: dto.legalReview, search: searchText(dto.counterpart, dto.subject, dto.body),
      replacesId: dto.replacesId || null, replaceMode: dto.replacesId ? dto.replaceMode ?? null : null, effectiveOn: dto.effectiveOn ? new Date(dto.effectiveOn) : null,
    };
  }

  private searchOf(r: Letter) {
    return searchText(r.number, r.counterpart, r.subject, r.summary, r.body);
  }

  private late(r: Letter, today: string) {
    if (r.status === 'NEW') return !!r.receivedOn && day(r.receivedOn)! < today;
    if (r.status === 'OPEN') return !!r.replyDue && day(r.replyDue)! < today;
    if (r.status === 'SIGNED') return !!r.signedAt && addDays(day(r.signedAt)!, ISSUE_DAYS) < today;
    return false;
  }

  private view(r: Letter) {
    return {
      id: r.id, direction: r.direction, kind: r.kind, seq: r.seq, year: r.year, number: r.number, issuedOn: day(r.issuedOn)!, receivedOn: day(r.receivedOn), counterpart: r.counterpart, subject: r.subject,
      summary: r.summary, body: r.body, projectCode: r.projectCode, entityCode: r.entityCode, fromState: r.fromState, urgent: r.urgent, confidential: r.confidential, legalReview: r.legalReview, replyDue: day(r.replyDue),
      status: r.status, note: r.note, requestId: r.requestId, signedAt: r.signedAt, stamped: r.stamped, routedAt: r.routedAt, replyToId: r.replyToId, recordId: r.recordId, read: !!r.reading, createdAt: r.createdAt,
      numberedAt: r.numberedAt, replacesId: r.replacesId, replaceMode: r.replaceMode, effectiveOn: day(r.effectiveOn), supersededById: r.supersededById, supersededOn: day(r.supersededOn), supersededMode: r.supersededMode,
    };
  }

  /** Who runs the department tasks of a letter in: whoever assigned it, its handler, or BOD-01 and the office. */
  private leads(r: Letter, req: AuthedRequest) {
    return can(req.auth, OFFICE, ASSIGN) || r.assignedById === req.auth.sub || r.assigneeId === req.auth.sub;
  }

  /** L18: the reply's first draft, the departments' pieces in the order they were asked. */
  private replyDraft(r: Letter, tasks: { assigneeId: string; department: string; ask: string; contribution: string; submittedAt: Date | null }[], names: Map<string, string>) {
    const done = tasks.filter((t) => t.submittedAt);
    if (!done.length) return '';
    const ref = [r.number && `số ${r.number}`, `ngày ${day(r.issuedOn)!.split('-').reverse().join('/')}`].filter(Boolean).join(' ');
    return [`Căn cứ văn bản ${ref} của ${r.counterpart} về việc ${r.subject.replace(/^(V\/v|Về việc:?)\s*/i, '')}, Công ty xin trả lời như sau:`, ...done.map((t, i) => `${i + 1}. ${t.department || names.get(t.assigneeId) || ''} (${t.ask}):\n${t.contribution}`)].join('\n\n');
  }

  private async names(ids: (string | null)[]) {
    const set = [...new Set(ids.filter((x): x is string => !!x))];
    return new Map((await this.prisma.user.findMany({ where: { id: { in: set } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
  }
}
