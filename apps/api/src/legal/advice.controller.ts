import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, fold, lines, searchText, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsIn, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import type { LegalAdvice, LegalAdviceStatus, Prisma } from '../generated/prisma/client';
import { readBytes } from '../files/storage';
import { partsOf, type Part } from '../intake/prepare';
import { DocumentReader } from '../intake/reader';
import { cited, findSources, sourceFacts } from './sources';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { holdersOf, nextCode } from '../sale/common';
import { day } from '../schedule/schedule.service';
import { today } from './common';

export const ADVICE_RULE = 'LEGAL_ADVICE_LETTER';
// Spec v3 §3.5: a request nobody has picked up yet still reaches the whole receiving group.
const LEGAL_SEATS = ['HOME-ADM-01', 'HOME-ADM-02'];
const SPECIALIST = 'HOME-ADM-02';
export const ADVICE_LABEL: Record<LegalAdviceStatus, string> = { NEW: 'Mới gửi', IN_PROGRESS: 'Đang xử lý', NEEDS_INFO: 'Cần bổ sung', AWAITING_APPROVAL: 'Chờ duyệt thư', ANSWERED: 'Đã trả lời', CANCELLED: 'Đã hủy' };
export const TOPICS: Record<string, string> = {
  LAND: 'Đất đai', INVESTMENT: 'Đầu tư, xây dựng', REAL_ESTATE: 'Kinh doanh bất động sản', CONTRACT: 'Hợp đồng, giao dịch', CORPORATE: 'Doanh nghiệp, quản trị',
  LABOUR: 'Lao động', TAX: 'Thuế, tài chính', DISPUTE: 'Tranh chấp, khiếu nại', OTHER: 'Khác',
};
const PRIORITIES = ['NORMAL', 'HIGH', 'URGENT'] as const;
const OPEN: LegalAdviceStatus[] = ['NEW', 'IN_PROGRESS', 'NEEDS_INFO'];
const link = (id: string) => `/tu-van-phap-ly?id=${id}`;

class AdviceDto {
  @Transform(lines) @IsString() @Length(5, 4000) question!: string;
  @IsOptional() @IsString() @Length(1, 20) entityCode?: string;
  @IsIn(Object.keys(TOPICS)) topic!: string;
  @IsDateString() occurredOn!: string;
  @IsOptional() @IsDateString() wantedBy?: string;
  @IsIn(PRIORITIES) priority!: (typeof PRIORITIES)[number];
  @IsOptional() @Transform(lines) @IsString() @Length(0, 20_000) facts?: string;
}

class NoteDto {
  @Transform(lines) @IsString() @Length(3, 2000) note!: string;
}

class AssignDto {
  @IsUUID() assigneeId!: string;
}

class AskDto {
  @Transform(lines) @IsString() @Length(3, 4000) question!: string;
}

class ConcludeDto {
  @Transform(lines) @IsString() @Length(10, 20_000) conclusion!: string;
}

class LetterDto {
  @Transform(trim) @IsString() @Length(3, 300) title!: string;
  @Transform(lines) @IsString() @Length(0, 20_000) summary!: string;
  @Transform(lines) @IsString() @Length(10, 40_000) analysis!: string;
  @Transform(lines) @IsString() @Length(5, 20_000) verdict!: string;
  @Transform(lines) @IsString() @Length(0, 20_000) advice!: string;
}

interface Turn { role: 'legal' | 'ai'; text: string; at: string; by: string | null }
const MAX_FILES = 10;

/**
 * Spec v3 §3 «Yêu cầu tư vấn pháp lý»: anyone asks; the head of Pháp chế (or a specialist) assigns; the specialist researches with
 * AI when a provider is set, by hand otherwise, settles one option and drafts the letter from it; the head approves the letter
 * through the approval matrix before the requester sees it.
 */
@Controller('legal/advice')
export class LegalAdviceController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(DocumentReader) private readonly reader: DocumentReader,
  ) {
    approvals.onApproved(ADVICE_RULE, async (r) => {
      const a = await this.prisma.legalAdvice.findFirst({ where: { approvalId: r.id, status: 'AWAITING_APPROVAL' } });
      if (!a) return;
      await this.prisma.legalAdvice.update({ where: { id: a.id }, data: { status: 'ANSWERED', answeredAt: new Date(), returnNote: '' } });
      await this.notifications.notify([a.requestedById], { title: `Pháp chế đã trả lời: ${a.code}`, body: a.letterTitle, link: link(a.id) });
      if (a.assigneeId) await this.notifications.notify([a.assigneeId], { title: `Thư tư vấn đã được duyệt: ${a.code}`, link: link(a.id) });
    });
  }

  @Get()
  @UseGuards(AccessTokenGuard)
  async list(@Req() req: AuthedRequest, @Query('q') q?: string) {
    await this.catchUp();
    const all = can(req.auth, 'legal.view');
    const rows = await this.prisma.legalAdvice.findMany({
      where: { ...(!all && { requestedById: req.auth.sub }), ...(q?.trim() && { search: { contains: fold(q.trim()) } }) },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    const names = await this.names(rows.flatMap((r) => [r.requestedById, r.assigneeId]));
    const entities = await this.entities();
    const t = today();
    return {
      canHandle: can(req.auth, 'legal.review'),
      canAssign: can(req.auth, 'legal.advice', 'legal.review'),
      topics: TOPICS,
      items: rows.map((r) => ({ ...this.row(r, t, entities), requestedBy: names.get(r.requestedById) ?? '', assignee: r.assigneeId ? names.get(r.assigneeId) ?? '' : '', mine: r.assigneeId === req.auth.sub })),
    };
  }

  /** Who a request may be handed to: the specialists sitting in the seat today (the head approves, so does not draft). */
  @Get('specialists')
  @Need('legal.advice', 'legal.review')
  async specialists() {
    const ids = await holdersOf(this.prisma, SPECIALIST);
    const users = await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true }, orderBy: { fullName: 'asc' } });
    return users.map((u) => ({ value: u.id, label: u.fullName }));
  }

  @Get(':id')
  @UseGuards(AccessTokenGuard)
  async one(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await this.catchUp();
    const a = await this.advice(id, req);
    const legal = can(req.auth, 'legal.view');
    const handler = this.handles(a, req);
    const thread = a.thread as unknown as Turn[];
    const names = await this.names([a.requestedById, a.assigneeId, ...thread.map((x) => x.by)]);
    const steps = a.approvalId ? await this.prisma.approvalStep.findMany({ where: { requestId: a.approvalId }, orderBy: { order: 'asc' }, select: { label: true, status: true, decidedAt: true, note: true } }) : [];
    const mine = a.requestedById === req.auth.sub;
    // §3.4: the requester reads the approved letter only, never the research.
    const letterVisible = legal || a.status === 'ANSWERED';
    return {
      ...this.row(a, today(), await this.entities()), requestedBy: names.get(a.requestedById) ?? '', assignee: a.assigneeId ? names.get(a.assigneeId) ?? '' : '',
      facts: a.facts, infoNote: a.infoNote, cancelNote: a.cancelNote, returnNote: legal ? a.returnNote : '',
      thread: legal ? thread.map((x) => ({ ...x, by: x.by ? names.get(x.by) ?? '' : null })) : [],
      conclusion: legal ? a.conclusion : '', concludedAt: legal ? a.concludedAt : null,
      letter: letterVisible ? { title: a.letterTitle, summary: a.letterSummary, analysis: a.letterAnalysis, verdict: a.letterVerdict, advice: a.letterAdvice } : null,
      steps: legal ? steps : [],
      legal, aiReady: this.reader.configured(),
      canEdit: mine && (a.status === 'NEW' || a.status === 'NEEDS_INFO'),
      canCancel: (mine && (a.status === 'NEW' || a.status === 'NEEDS_INFO')) || (can(req.auth, 'legal.advice') && OPEN.includes(a.status)),
      canAssign: can(req.auth, 'legal.advice', 'legal.review') && OPEN.includes(a.status),
      canWork: handler && (a.status === 'NEW' || a.status === 'IN_PROGRESS'),
      canAskInfo: handler && (a.status === 'NEW' || a.status === 'IN_PROGRESS'),
    };
  }

  @Post()
  @UseGuards(AccessTokenGuard)
  async create(@Body(body(AdviceDto)) dto: AdviceDto, @Req() req: AuthedRequest) {
    const data = await this.fields(dto);
    const code = await nextCode(this.prisma.legalAdvice, 'TV');
    const created = await this.prisma.legalAdvice.create({ data: { ...data, code, requestedById: req.auth.sub, search: searchText(code, dto.question, TOPICS[dto.topic]) } });
    await this.notifications.notify(await holdersOf(this.prisma, ...LEGAL_SEATS), { title: `Yêu cầu tư vấn mới: ${code}`, body: dto.question.slice(0, 200), link: link(created.id) });
    return created;
  }

  /** The requester corrects the request, or answers Pháp chế's question for more; the request goes back to whoever holds it. */
  @Patch(':id')
  @UseGuards(AccessTokenGuard)
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(AdviceDto)) dto: AdviceDto, @Req() req: AuthedRequest) {
    const a = await this.advice(id, req);
    if (a.requestedById !== req.auth.sub) throw new ForbiddenException('Chỉ người gửi sửa được yêu cầu.');
    if (a.status !== 'NEW' && a.status !== 'NEEDS_INFO') throw new ConflictException('Pháp chế đang xử lý, không sửa được nữa.');
    const data = await this.fields(dto);
    const supplied = a.status === 'NEEDS_INFO';
    const updated = await this.prisma.legalAdvice.update({
      where: { id },
      data: { ...data, search: searchText(a.code, dto.question, TOPICS[dto.topic]), ...(supplied && { status: a.assigneeId ? 'IN_PROGRESS' : 'NEW' }) },
    });
    if (supplied) await this.notifications.notify(a.assigneeId ? [a.assigneeId] : await holdersOf(this.prisma, ...LEGAL_SEATS), { title: `Người hỏi đã bổ sung: ${a.code}`, link: link(a.id) });
    return updated;
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @UseGuards(AccessTokenGuard)
  async cancel(@Param('id', ParseUUIDPipe) id: string, @Body(body(NoteDto)) dto: NoteDto, @Req() req: AuthedRequest) {
    const a = await this.advice(id, req);
    const mine = a.requestedById === req.auth.sub && (a.status === 'NEW' || a.status === 'NEEDS_INFO');
    if (!mine && !(can(req.auth, 'legal.advice') && OPEN.includes(a.status))) throw new ConflictException('Không hủy được yêu cầu này.');
    const updated = await this.prisma.legalAdvice.update({ where: { id }, data: { status: 'CANCELLED', cancelNote: dto.note } });
    const tell = a.requestedById === req.auth.sub ? (a.assigneeId ? [a.assigneeId] : []) : [a.requestedById];
    await this.notifications.notify(tell, { title: `Yêu cầu tư vấn đã hủy: ${a.code}`, body: dto.note, link: link(a.id) });
    return updated;
  }

  @Post(':id/assign')
  @HttpCode(200)
  @Need('legal.advice', 'legal.review')
  async assign(@Param('id', ParseUUIDPipe) id: string, @Body(body(AssignDto)) dto: AssignDto, @Req() req: AuthedRequest) {
    const a = await this.advice(id, req);
    if (!OPEN.includes(a.status)) throw new ConflictException('Yêu cầu đã xong hoặc đang chờ duyệt thư, không giao lại được.');
    if (!(await holdersOf(this.prisma, SPECIALIST)).includes(dto.assigneeId)) throw new BadRequestException('Chỉ giao cho chuyên viên Pháp chế.');
    if (dto.assigneeId === a.requestedById) throw new BadRequestException('Không giao yêu cầu cho chính người hỏi.');
    const updated = await this.prisma.legalAdvice.update({ where: { id }, data: { assigneeId: dto.assigneeId, assignedAt: new Date(), ...(a.status === 'NEW' && { status: 'IN_PROGRESS' }) } });
    if (dto.assigneeId !== req.auth.sub) await this.notifications.notify([dto.assigneeId], { title: `Bạn được giao yêu cầu tư vấn ${a.code}`, body: a.question.slice(0, 200), link: link(a.id) });
    return updated;
  }

  @Post(':id/ask-info')
  @HttpCode(200)
  @Need('legal.review')
  async askInfo(@Param('id', ParseUUIDPipe) id: string, @Body(body(NoteDto)) dto: NoteDto, @Req() req: AuthedRequest) {
    const a = await this.working(id, req);
    const updated = await this.prisma.legalAdvice.update({ where: { id }, data: { status: 'NEEDS_INFO', infoNote: dto.note, assigneeId: a.assigneeId ?? req.auth.sub, assignedAt: a.assignedAt ?? new Date() } });
    await this.notifications.notify([a.requestedById], { title: `Pháp chế cần bổ sung: ${a.code}`, body: dto.note.slice(0, 200), link: link(a.id) });
    return updated;
  }

  /** §3.4 one turn of the research thread: the specialist's question and the AI's options, sources and open points. */
  @Post(':id/ai')
  @HttpCode(200)
  @Need('legal.review')
  async ai(@Param('id', ParseUUIDPipe) id: string, @Body(body(AskDto)) dto: AskDto, @Req() req: AuthedRequest) {
    const a = await this.working(id, req);
    if (!this.reader.configured()) throw new ConflictException('Chưa cấu hình dịch vụ AI: nghiên cứu và soạn thư thủ công.');
    const thread = a.thread as unknown as Turn[];
    // Library articles go in numbered, so the answer cites what Pháp chế can open instead of a number from memory.
    const sources = await findSources(this.prisma, `${dto.question} ${a.question}`, { all: true, limit: 6 });
    const answer = await this.reader.brief({
      job: 'You help the legal officer of a Vietnamese real-estate developer research a question from a colleague. Answer under Vietnamese law in force on the date the matter arose. Cite the document number, article, clause and point you rely on with its effective date; when you are not sure a source exists or is still in force, write «cần xác minh» next to it and never make a citation up. Give the options side by side.',
      facts: [
        this.brief(a),
        thread.length && `Trao đổi trước:\n${thread.slice(-10).map((x) => `${x.role === 'ai' ? 'AI' : 'Pháp chế'}: ${x.text}`).join('\n\n').slice(-30_000)}`,
        sources.length && `Các điều trong kho tra cứu (dẫn bằng [n] khi dựa vào):\n${sourceFacts(sources)}`,
        `Câu hỏi của Pháp chế lúc này: ${dto.question}`,
      ].filter(Boolean).join('\n\n'),
      sections: [
        { key: 'answer', ask: 'the direct answer to the question asked now, with its legal basis.' },
        { key: 'options', ask: 'the options (PA1, PA2…), each with when it applies, pros, cons, risk and next steps.' },
        { key: 'unclear', ask: 'facts still missing and sources that need checking («cần xác minh»), or «Không có».' },
      ],
    });
    const now = new Date().toISOString();
    const used = cited(`${answer.answer ?? ''} ${answer.options ?? ''}`, sources);
    const text = [`${answer.answer ?? ''}`, `Phương án:\n${answer.options ?? ''}`, `Điểm chưa rõ:\n${answer.unclear ?? ''}`, used.length && `Căn cứ trích dẫn:\n${used.map((x) => `[${x.n}] ${x.number}, ${x.label}${x.heading ? ` (${x.heading})` : ''}`).join('\n')}`].filter(Boolean).join('\n\n');
    const next: Turn[] = [...thread, { role: 'legal', text: dto.question, at: now, by: req.auth.sub }, { role: 'ai', text, at: now, by: null }];
    return this.prisma.legalAdvice.update({ where: { id }, data: { thread: next as unknown as Prisma.InputJsonValue, ...this.take(a, req) } });
  }

  /**
   * CTG One docTep: the AI reads the request's attached papers and writes down what they say for the question asked. The
   * reading joins the research thread for the specialist to use; nothing reaches the requester until the letter is approved.
   */
  @Post(':id/read-files')
  @HttpCode(200)
  @Need('legal.review')
  async readFiles(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const a = await this.working(id, req);
    if (!this.reader.configured()) throw new ConflictException('Chưa cấu hình dịch vụ AI: đọc tệp đính kèm thủ công.');
    const files = await this.prisma.storedFile.findMany({ where: { ownerType: 'legaladvice', ownerId: id, latest: true }, orderBy: { createdAt: 'asc' }, take: MAX_FILES + 1 });
    if (!files.length) throw new ConflictException('Yêu cầu chưa có tệp đính kèm.');
    const warnings: string[] = files.length > MAX_FILES ? [`Chỉ đọc ${MAX_FILES} tệp đầu.`] : [];
    const parts: Part[] = [];
    const read: string[] = [];
    for (const f of files.slice(0, MAX_FILES)) {
      const got = await readBytes(f.storageKey).then((b) => partsOf(f.name, b)).catch(() => ({ parts: [] as Part[], note: 'Không mở được tệp.' }));
      if (!got.parts.length) { warnings.push(`«${f.name}»: ${got.note || 'không có nội dung đọc được'}`); continue; }
      read.push(f.name);
      parts.push({ kind: 'text', text: `--- Tài liệu: ${f.name}${got.note ? ` (${got.note})` : ''} ---` }, ...got.parts);
    }
    if (!parts.length) throw new ConflictException(`Không đọc được tệp nào. ${warnings.join(' ')}`);
    const r = await this.reader.brief({
      job: 'You read the papers a colleague attached to a legal question for the legal officer of a Vietnamese real-estate developer. Use only what the papers say; when a paper is unclear or a page is missing, say so.',
      facts: this.brief(a),
      parts,
      sections: [
        { key: 'summary', ask: 'what each paper is (kind, number, date, parties), one line each.' },
        { key: 'facts', ask: 'the facts in the papers that bear on the question: dates, amounts, obligations, conditions, signatures.' },
        { key: 'issues', ask: 'points in the papers that conflict with each other or with the question, and risks they show.' },
        { key: 'missing', ask: 'papers or facts still needed to answer, or «Không có».' },
      ],
    });
    const text = [`Tóm tắt tài liệu:\n${r.summary ?? ''}`, `Dữ kiện trong tài liệu:\n${r.facts ?? ''}`, `Điểm cần lưu ý:\n${r.issues ?? ''}`, `Còn thiếu:\n${r.missing ?? ''}`, warnings.length && `Tệp không đọc được:\n${warnings.map((w) => `- ${w}`).join('\n')}`].filter(Boolean).join('\n\n');
    const now = new Date().toISOString();
    const next: Turn[] = [...(a.thread as unknown as Turn[]), { role: 'legal', text: `Đọc tệp đính kèm: ${read.join(', ')}`, at: now, by: req.auth.sub }, { role: 'ai', text, at: now, by: null }];
    return this.prisma.legalAdvice.update({ where: { id }, data: { thread: next as unknown as Prisma.InputJsonValue, ...this.take(a, req) } });
  }

  /** «Chốt phương án»: the frozen conclusion the letter is written from; settling again replaces it. */
  @Post(':id/conclude')
  @HttpCode(200)
  @Need('legal.review')
  async conclude(@Param('id', ParseUUIDPipe) id: string, @Body(body(ConcludeDto)) dto: ConcludeDto, @Req() req: AuthedRequest) {
    const a = await this.working(id, req);
    return this.prisma.legalAdvice.update({ where: { id }, data: { conclusion: dto.conclusion, concludedAt: new Date(), ...this.take(a, req) } });
  }

  /** The letter's sections drafted by AI from the settled option and the request alone, never from the thread. */
  @Post(':id/letter/draft')
  @HttpCode(200)
  @Need('legal.review')
  async draftLetter(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const a = await this.working(id, req);
    if (!this.reader.configured()) throw new ConflictException('Chưa cấu hình dịch vụ AI: soạn thư thủ công.');
    if (!a.conclusion) throw new ConflictException('Chốt phương án trước khi soạn thư.');
    const l = await this.reader.brief({
      job: 'Write the advice letter the legal department of a Vietnamese real-estate developer sends to the colleague who asked. Use the settled conclusion only; keep internal discussion out. Cite documents with number, article and effective date; mark anything uncertain «cần xác minh».',
      facts: `${this.brief(a)}\n\nPhương án đã chốt:\n${a.conclusion}`,
      sections: [
        { key: 'title', ask: 'a short title for the letter, one line, no leading dash.' },
        { key: 'summary', ask: 'summary of the facts and the papers received.' },
        { key: 'analysis', ask: 'legal basis and analysis.' },
        { key: 'verdict', ask: 'the conclusion.' },
        { key: 'advice', ask: 'recommendations and next steps for the requester.' },
      ],
    });
    return this.prisma.legalAdvice.update({
      where: { id },
      data: { letterTitle: (l.title ?? '').replace(/^-\s*/, '').slice(0, 300) || `Thư tư vấn ${a.code}`, letterSummary: l.summary ?? '', letterAnalysis: l.analysis ?? '', letterVerdict: l.verdict ?? '', letterAdvice: l.advice ?? '' },
    });
  }

  @Put(':id/letter')
  @Need('legal.review')
  async saveLetter(@Param('id', ParseUUIDPipe) id: string, @Body(body(LetterDto)) dto: LetterDto, @Req() req: AuthedRequest) {
    const a = await this.working(id, req);
    return this.prisma.legalAdvice.update({
      where: { id },
      data: { letterTitle: dto.title, letterSummary: dto.summary, letterAnalysis: dto.analysis, letterVerdict: dto.verdict, letterAdvice: dto.advice, ...this.take(a, req) },
    });
  }

  @Post(':id/submit')
  @HttpCode(200)
  @Need('legal.review')
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const a = await this.working(id, req);
    if (!a.letterTitle || a.letterAnalysis.length < 10 || a.letterVerdict.length < 5) throw new ConflictException('Soạn đủ tiêu đề, căn cứ và kết luận của thư trước khi trình duyệt.');
    const round = (await this.prisma.approvalRequest.count({ where: { docRef: { startsWith: `LEGAL_ADVICE/${a.code}/` } } })) + 1;
    const request = await this.approvals.submit({
      ruleCode: ADVICE_RULE, docRef: `LEGAL_ADVICE/${a.code}/${round}`, title: `${a.code} · ${a.letterTitle}`.slice(0, 300), link: link(a.id),
      amount: 0, createdById: req.auth.sub, payload: { adviceId: a.id },
    });
    return this.prisma.legalAdvice.update({ where: { id }, data: { status: 'AWAITING_APPROVAL', approvalId: request.id, ...this.take(a, req) } });
  }

  private async fields(dto: AdviceDto) {
    if (dto.entityCode && !(await this.prisma.legalEntity.findUnique({ where: { code: dto.entityCode } }))) throw new BadRequestException('Không tìm thấy pháp nhân.');
    if (dto.wantedBy && dto.wantedBy.slice(0, 10) < dto.occurredOn.slice(0, 10)) throw new BadRequestException('Hạn mong muốn không sớm hơn ngày phát sinh.');
    return {
      question: dto.question, entityCode: dto.entityCode ?? null, topic: dto.topic, occurredOn: new Date(dto.occurredOn.slice(0, 10)),
      wantedBy: dto.wantedBy ? new Date(dto.wantedBy.slice(0, 10)) : null, priority: dto.priority, facts: dto.facts ?? '',
    };
  }

  private brief(a: LegalAdvice) {
    return [`Mã: ${a.code}`, `Lĩnh vực: ${TOPICS[a.topic] ?? a.topic}`, `Ngày phát sinh: ${day(a.occurredOn)}`, `Câu hỏi: ${a.question}`, a.facts && `Dữ kiện: ${a.facts.slice(0, 20_000)}`].filter(Boolean).join('\n');
  }

  /** Whoever works on an unassigned request takes it. */
  private take(a: LegalAdvice, req: AuthedRequest) {
    return { ...(!a.assigneeId && { assigneeId: req.auth.sub, assignedAt: new Date() }), ...(a.status === 'NEW' && { status: 'IN_PROGRESS' as const }) };
  }

  private handles(a: LegalAdvice, req: AuthedRequest) {
    return can(req.auth, 'legal.review') && a.requestedById !== req.auth.sub && (!a.assigneeId || a.assigneeId === req.auth.sub || can(req.auth, 'legal.advice'));
  }

  private async working(id: string, req: AuthedRequest) {
    const a = await this.advice(id, req);
    if (a.requestedById === req.auth.sub) throw new ForbiddenException('Người hỏi không tự trả lời yêu cầu của mình.');
    if (!this.handles(a, req)) throw new ForbiddenException('Yêu cầu này đã giao cho chuyên viên khác.');
    if (a.status !== 'NEW' && a.status !== 'IN_PROGRESS') throw new ConflictException(`Yêu cầu đang ở bước «${ADVICE_LABEL[a.status]}».`);
    return a;
  }

  private row(a: LegalAdvice, t: string, entities: Map<string, string>) {
    const wanted = a.wantedBy ? day(a.wantedBy)! : null;
    return {
      id: a.id, code: a.code, question: a.question, entityCode: a.entityCode, entity: a.entityCode ? entities.get(a.entityCode) ?? a.entityCode : '', topic: a.topic, topicLabel: TOPICS[a.topic] ?? a.topic,
      occurredOn: day(a.occurredOn)!, wantedBy: wanted, priority: a.priority, status: a.status, statusLabel: ADVICE_LABEL[a.status],
      late: !!wanted && wanted < t && OPEN.includes(a.status), createdAt: a.createdAt, answeredAt: a.answeredAt,
    };
  }

  private async advice(id: string, req: AuthedRequest) {
    const a = await this.prisma.legalAdvice.findUnique({ where: { id } });
    if (!a) throw new NotFoundException('Không tìm thấy yêu cầu tư vấn.');
    if (a.requestedById !== req.auth.sub && !can(req.auth, 'legal.view')) throw new ForbiddenException('Bạn không xem được yêu cầu này.');
    return a;
  }

  private async entities() {
    return new Map((await this.prisma.legalEntity.findMany({ select: { code: true, name: true } })).map((e) => [e.code, e.name]));
  }

  private async names(ids: (string | null)[]) {
    const list = [...new Set(ids.filter((x): x is string => !!x))];
    return new Map((await this.prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
  }

  /** §3.6 TV-03: the head refusing the letter (with a reason) hands it back to the specialist. */
  private async catchUp() {
    const waiting = await this.prisma.legalAdvice.findMany({ where: { status: 'AWAITING_APPROVAL' }, select: { id: true, approvalId: true, assigneeId: true, code: true } });
    const gone = await lapsed(this.prisma, waiting.map((w) => w.approvalId));
    for (const w of waiting) {
      if (!w.approvalId || !gone.has(w.approvalId)) continue;
      const refused = await this.prisma.approvalStep.findFirst({ where: { requestId: w.approvalId, status: 'REJECTED' }, select: { note: true } });
      await this.prisma.legalAdvice.update({ where: { id: w.id }, data: { status: 'IN_PROGRESS', approvalId: null, returnNote: refused?.note ?? '' } });
      if (w.assigneeId) await this.notifications.notify([w.assigneeId], { title: `Thư tư vấn bị trả lại: ${w.code}`, body: refused?.note ?? '', link: link(w.id) });
    }
  }
}
