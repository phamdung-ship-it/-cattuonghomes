import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, fold, lines, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsNumberString, IsOptional, IsString, IsUUID, Length, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import type { LegalReview, LegalReviewStatus, Prisma } from '../generated/prisma/client';
import { DocumentReader } from '../intake/reader';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { holdersOf, nextCode } from '../sale/common';
import { money, render, vnDate } from '../sale/deal';
import { day } from '../schedule/schedule.service';
import { CONTRACT_KIND_TEMPLATE, diffLines, GROUP_KEYS, legalSetting, needsReview, officeCalendar, REVIEW_CHECKLIST, today } from './common';
import { assertCanDraw } from './templates.controller';

export const OPINION_RULE = 'LEGAL_OPINION';
export const OPINION_MATERIAL_RULE = 'LEGAL_OPINION_MATERIAL';
export const OPINION_DOC_RULE = 'LEGAL_OPINION_DOC';
const LEGAL_SEAT = 'HOME-ADM-02';
export const REVIEW_LABEL: Record<LegalReviewStatus, string> = { OPEN: 'Pháp chế đang rà soát', IN_APPROVAL: 'Chờ duyệt ý kiến', RETURNED: 'Trả lại để sửa', CLEARED: 'Đủ điều kiện ký', REJECTED: 'Không chấp thuận', CANCELLED: 'Đã hủy' };
const RESULTS = ['OK', 'OK_WITH_EDITS', 'NOT_OK'] as const;
const RISKS = ['LOW', 'MEDIUM', 'HIGH'] as const;

class RequestDto {
  /** May stay empty for a contract: its name is taken. */
  @Transform(trim) @IsString() @Length(0, 300) subject!: string;
  @IsIn(['CONTRACT', 'DOCUMENT']) kind!: 'CONTRACT' | 'DOCUMENT';
  @IsOptional() @IsIn(GROUP_KEYS) group?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) value?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) partner?: string;
  @IsOptional() @IsString() @Length(1, 20) projectCode?: string;
  @IsOptional() @IsUUID() contractId?: string;
  @IsOptional() @IsUUID() templateId?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 5000) context?: string;
  @IsOptional() @IsString() @Length(0, 300_000) draft?: string;
  @IsOptional() @IsBoolean() complex?: boolean;
  @IsOptional() @IsBoolean() material?: boolean;
}

class CheckLine {
  @IsString() @Length(1, 300) item!: string;
  @IsOptional() @IsBoolean() ok?: boolean | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
}

class ConcludeDto {
  @IsIn(RESULTS) result!: (typeof RESULTS)[number];
  @IsIn(RISKS) risk!: (typeof RISKS)[number];
  @Transform(lines) @IsString() @Length(5, 20_000) opinion!: string;
  @IsOptional() @IsArray() @ArrayMaxSize(40) @ValidateNested({ each: true }) @Type(() => CheckLine) checklist?: CheckLine[];
  @IsOptional() @IsBoolean() material?: boolean;
}

class ResubmitDto {
  @IsOptional() @IsString() @Length(0, 300_000) draft?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 5000) context?: string;
}

class DrawDto {
  @IsUUID() templateId!: string;
}

class BodyDto {
  @IsString() @Length(0, 300_000) body!: string;
}

interface Round { round: number; draft: string; opinion: string; result: string | null; risk: string | null; dueOn: string; concludedAt: string | null; by: string | null }

/**
 * LG-02 / QT-PC-01: a department asks for a legal opinion with the draft; AI-03 drafts a risk report against the checklist and
 * the template; ADM-02 concludes. A clean opinion goes to ADM-01 (FIN-01 checks a contract, BOD-01 ends a material one); edits
 * send it back for another round. A contract that needs an opinion (QC-05 Điều 3) cannot be recorded as signed without one.
 */
@Controller('legal')
export class LegalReviewsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(DocumentReader) private readonly reader: DocumentReader,
  ) {
    for (const rule of [OPINION_RULE, OPINION_MATERIAL_RULE, OPINION_DOC_RULE]) {
      approvals.onApproved(rule, async (r) => {
        const rv = await this.prisma.legalReview.findFirst({ where: { approvalId: r.id, status: 'IN_APPROVAL' } });
        if (!rv) return;
        await this.prisma.legalReview.update({ where: { id: rv.id }, data: { status: 'CLEARED', clearedAt: new Date() } });
        await this.notifications.notify([rv.requestedById], { title: `Đủ điều kiện ký: ${rv.subject}`, body: 'Ý kiến pháp lý đã được duyệt.', link: `/ra-soat-phap-ly?id=${rv.id}` });
      });
    }
  }

  @Get('reviews')
  @UseGuards(AccessTokenGuard)
  async list(@Req() req: AuthedRequest, @Query('status') status?: string, @Query('q') q?: string) {
    await this.catchUp();
    const all = can(req.auth, 'legal.view');
    const term = q?.trim() ? fold(q.trim()) : '';
    const rows = await this.prisma.legalReview.findMany({
      where: { ...(!all && { requestedById: req.auth.sub }), ...(status === 'open' ? { status: { in: ['OPEN', 'IN_APPROVAL', 'RETURNED'] } } : status === 'done' ? { status: { in: ['CLEARED', 'REJECTED', 'CANCELLED'] } } : {}) },
      orderBy: [{ dueOn: 'asc' }, { createdAt: 'desc' }],
      take: 500,
    });
    const names = await this.names(rows.map((r) => r.requestedById));
    const investors = new Map((await this.prisma.project.findMany({ where: { code: { in: [...new Set(rows.map((r) => r.projectCode).filter((c): c is string => !!c))] } }, select: { code: true, investor: { select: { name: true } } } })).map((p) => [p.code, p.investor?.name ?? '']));
    const t = today();
    const items = rows
      .filter((r) => !term || fold(`${r.code} ${r.subject} ${r.partner}`).includes(term))
      .map((r) => ({ ...this.row(r, t), requestedBy: names.get(r.requestedById) ?? '', entity: investors.get(r.projectCode ?? '') ?? '' }));
    // SL-04 contracts edited away from the template wait for Pháp chế on their own screen; they belong to the same queue.
    const sales = all
      ? (await this.prisma.saleContract.findMany({ where: { status: 'LEGAL_REVIEW' }, select: { id: true, code: true, updatedAt: true, unit: { select: { code: true } }, customer: { select: { name: true } } }, orderBy: { updatedAt: 'asc' } }))
          .map((c) => ({ id: c.id, code: c.code, unit: c.unit.code, customer: c.customer.name, since: c.updatedAt }))
      : [];
    return { canReview: can(req.auth, 'legal.review'), items, sales, checklist: REVIEW_CHECKLIST };
  }

  @Get('reviews/:id')
  @UseGuards(AccessTokenGuard)
  async one(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await this.catchUp();
    const r = await this.review(id, req);
    const template = r.templateId ? await this.prisma.contractTemplate.findUnique({ where: { id: r.templateId }, select: { id: true, name: true, version: true, body: true } }) : null;
    const contract = r.contractId ? await this.prisma.contract.findUnique({ where: { id: r.contractId }, select: { id: true, number: true, name: true, projectCode: true, status: true } }) : null;
    const names = await this.names([r.requestedById, r.concludedById, ...((r.history as unknown as Round[]).map((h) => h.by))]);
    const steps = r.approvalId ? await this.prisma.approvalStep.findMany({ where: { requestId: r.approvalId }, orderBy: { order: 'asc' }, select: { label: true, status: true, decidedAt: true, note: true } }) : [];
    return {
      ...this.row(r, today()), requestedBy: names.get(r.requestedById) ?? '', context: r.context, draft: r.draft, aiReport: r.aiReport, aiAt: r.aiAt,
      checklist: (r.checklist as unknown as CheckLine[]).length ? r.checklist : REVIEW_CHECKLIST.map((item) => ({ item, ok: null, note: '' })),
      opinion: r.opinion, risk: r.risk, result: r.result, concludedBy: r.concludedById ? names.get(r.concludedById) ?? '' : null, concludedAt: r.concludedAt,
      history: (r.history as unknown as Round[]).map((h) => ({ ...h, by: h.by ? names.get(h.by) ?? '' : null })),
      template: template && { id: template.id, name: template.name, version: template.version },
      diff: template && r.draft ? diffLines(template.body, r.draft) : null,
      contract, steps,
      canReview: can(req.auth, 'legal.review') && ['OPEN'].includes(r.status),
      canResubmit: r.status === 'RETURNED' && (r.requestedById === req.auth.sub || can(req.auth, 'legal.review')),
      canCancel: ['OPEN', 'RETURNED'].includes(r.status) && r.requestedById === req.auth.sub,
    };
  }

  @Post('reviews')
  @UseGuards(AccessTokenGuard)
  async create(@Body(body(RequestDto)) dto: RequestDto, @Req() req: AuthedRequest) {
    let { subject, partner, value, draft, templateId, projectCode } = dto;
    let group = dto.kind === 'CONTRACT' ? dto.group : undefined;
    if (dto.contractId) {
      const c = await this.prisma.contract.findUnique({ where: { id: dto.contractId } });
      if (!c) throw new NotFoundException('Không tìm thấy hợp đồng.');
      if (c.status !== 'DRAFT') throw new ConflictException('Hợp đồng đã ký; rà soát trước ký chỉ cho hợp đồng dự kiến ký.');
      if (await this.prisma.legalReview.count({ where: { contractId: c.id, status: { in: ['OPEN', 'IN_APPROVAL', 'RETURNED'] } } })) throw new ConflictException('Hợp đồng đang có một yêu cầu rà soát chưa xong.');
      subject ||= c.name; partner ||= c.contractor; value ||= c.value.toFixed(0); draft ||= c.body; templateId ||= c.templateId ?? undefined; projectCode ||= c.projectCode; group ||= 'B';
    }
    if (subject.length < 3) throw new BadRequestException('Ghi tên văn bản cần rà soát.');
    if (dto.kind === 'CONTRACT' && !group) throw new BadRequestException('Chọn nhóm hợp đồng.');
    const s = await legalSetting(this.prisma);
    const cal = await officeCalendar(this.prisma);
    const complex = dto.complex ?? false;
    const created = await this.prisma.legalReview.create({
      data: {
        code: await nextCode(this.prisma.legalReview, 'RS'), subject, kind: dto.kind, group: group ?? null, value: value || null, partner: partner ?? '', projectCode: projectCode || null,
        contractId: dto.contractId ?? null, templateId: templateId ?? null, context: dto.context ?? '', draft: draft ?? '', complex, material: dto.material ?? group === 'D',
        dueOn: new Date(cal.add(today(), complex ? s.complexDays : s.reviewDays)), requestedById: req.auth.sub,
      },
    });
    await this.notifications.notify(await holdersOf(this.prisma, LEGAL_SEAT), { title: `Yêu cầu rà soát pháp lý: ${created.subject}`, body: `Hạn ${vnDate(day(created.dueOn)!)}.`, link: `/ra-soat-phap-ly?id=${created.id}` });
    return created;
  }

  /** AI-03 «so sánh dự thảo với mẫu»: a draft risk report Pháp chế reads before concluding; nothing is decided here. */
  @Post('reviews/:id/ai')
  @HttpCode(200)
  @Need('legal.review')
  async ai(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const r = await this.review(id, req);
    if (!this.reader.configured()) throw new ConflictException('Chưa cấu hình dịch vụ AI rà soát.');
    if (!r.draft.trim()) throw new ConflictException('Yêu cầu chưa có nội dung dự thảo để AI đọc.');
    const template = r.templateId ? await this.prisma.contractTemplate.findUnique({ where: { id: r.templateId } }) : null;
    const clauses = await this.prisma.legalClause.findMany({ where: { active: true, ...(r.group && { OR: [{ groups: { has: r.group } }, { groups: { isEmpty: true } }] }) }, take: 30 });
    const d = template ? diffLines(template.body, r.draft) : null;
    const facts = [
      `Văn bản: ${r.subject}`, r.group && `Nhóm hợp đồng: ${r.group}`, r.value && `Giá trị: ${money(BigInt(r.value.toFixed(0)))}`, r.partner && `Đối tác: ${r.partner}`, r.context && `Bối cảnh: ${r.context}`,
      `Danh mục kiểm tra:\n${REVIEW_CHECKLIST.map((c) => `- ${c}`).join('\n')}`,
      d && `Khác với mẫu «${template!.name}»:\nThêm:\n${d.added.slice(0, 60).join('\n')}\nBỏ:\n${d.removed.slice(0, 60).join('\n')}`,
      clauses.length && `Điều khoản chuẩn:\n${clauses.map((c) => `- ${c.title}: ${c.body.slice(0, 400)}`).join('\n')}`,
      `Dự thảo:\n${r.draft.slice(0, 60_000)}`,
    ].filter(Boolean).join('\n\n');
    const a = await this.reader.brief({
      job: 'You are the first reader for the legal officer of a Vietnamese real-estate developer. Read the draft against the checklist, the standard clauses and the template differences, and write a draft risk report in Vietnamese. Quote clause numbers. Do not decide; flag.',
      facts,
      sections: [
        { key: 'risks', ask: 'the risks found, one per line starting with «- », each naming the checklist line and the clause, most serious first.' },
        { key: 'differences', ask: 'the departures from the template that matter, one per line starting with «- »; «Không có» if none or no template.' },
        { key: 'edits', ask: 'proposed edits, one per line starting with «- ».' },
      ],
    });
    const report = [`Rủi ro:\n${a.risks ?? ''}`, `Khác mẫu:\n${a.differences ?? ''}`, `Đề xuất sửa:\n${a.edits ?? ''}`].join('\n\n');
    return this.prisma.legalReview.update({ where: { id }, data: { aiReport: report, aiAt: new Date() } });
  }

  @Post('reviews/:id/conclude')
  @HttpCode(200)
  @Need('legal.review')
  async conclude(@Param('id', ParseUUIDPipe) id: string, @Body(body(ConcludeDto)) dto: ConcludeDto, @Req() req: AuthedRequest) {
    const r = await this.review(id, req);
    if (r.status !== 'OPEN') throw new ConflictException('Yêu cầu không ở bước Pháp chế rà soát.');
    if (r.requestedById === req.auth.sub) throw new ForbiddenException('Người gửi yêu cầu không tự kết luận pháp lý.');
    const material = dto.material ?? r.material;
    const data: Prisma.LegalReviewUpdateInput = { result: dto.result, risk: dto.risk, opinion: dto.opinion, checklist: (dto.checklist ?? []) as unknown as Prisma.InputJsonValue, material, concludedById: req.auth.sub, concludedAt: new Date() };
    if (dto.result !== 'OK') {
      const updated = await this.prisma.legalReview.update({ where: { id }, data: { ...data, status: 'RETURNED' } });
      await this.notifications.notify([r.requestedById], { title: `Pháp chế đề nghị sửa: ${r.subject}`, body: dto.opinion.slice(0, 200), link: `/ra-soat-phap-ly?id=${r.id}` });
      return updated;
    }
    const rule = r.kind === 'DOCUMENT' ? OPINION_DOC_RULE : material ? OPINION_MATERIAL_RULE : OPINION_RULE;
    const request = await this.approvals.submit({
      ruleCode: rule, docRef: `LEGAL_REVIEW/${r.code}/${r.round}`, title: `${r.code} · ${r.subject}`.slice(0, 300), link: `/ra-soat-phap-ly?id=${r.id}`,
      amount: Number(r.value ?? 0), projectCode: r.projectCode ?? undefined, createdById: req.auth.sub, payload: { reviewId: r.id },
    });
    return this.prisma.legalReview.update({ where: { id }, data: { ...data, status: 'IN_APPROVAL', approvalId: request.id } });
  }

  /** QT-PC-01 step 4: the department edits after Pháp chế's opinion; a changed draft is a new round with its own time limit. */
  @Post('reviews/:id/resubmit')
  @HttpCode(200)
  @UseGuards(AccessTokenGuard)
  async resubmit(@Param('id', ParseUUIDPipe) id: string, @Body(body(ResubmitDto)) dto: ResubmitDto, @Req() req: AuthedRequest) {
    const r = await this.review(id, req);
    if (r.status !== 'RETURNED') throw new ConflictException('Chỉ gửi lại được yêu cầu Pháp chế đã trả để sửa.');
    if (r.requestedById !== req.auth.sub && !can(req.auth, 'legal.review')) throw new ForbiddenException('Chỉ người gửi yêu cầu được gửi lại.');
    let draft = dto.draft ?? r.draft;
    if (r.contractId && dto.draft !== undefined) await this.prisma.contract.update({ where: { id: r.contractId }, data: { body: dto.draft } });
    else if (r.contractId) draft = (await this.prisma.contract.findUnique({ where: { id: r.contractId }, select: { body: true } }))?.body ?? draft;
    const s = await legalSetting(this.prisma);
    const cal = await officeCalendar(this.prisma);
    const history = [...(r.history as unknown as Round[]), this.round(r)];
    const updated = await this.prisma.legalReview.update({
      where: { id },
      data: {
        status: 'OPEN', round: r.round + 1, draft, context: dto.context ?? r.context, history: history as unknown as Prisma.InputJsonValue,
        result: null, risk: null, opinion: '', concludedAt: null, concludedById: null, aiReport: null, aiAt: null, approvalId: null,
        dueOn: new Date(cal.add(today(), r.complex ? s.complexDays : s.reviewDays)),
      },
    });
    await this.notifications.notify(await holdersOf(this.prisma, LEGAL_SEAT), { title: `Rà soát lại vòng ${updated.round}: ${r.subject}`, link: `/ra-soat-phap-ly?id=${r.id}` });
    return updated;
  }

  @Post('reviews/:id/cancel')
  @HttpCode(200)
  @UseGuards(AccessTokenGuard)
  async cancel(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const r = await this.review(id, req);
    if (!['OPEN', 'RETURNED'].includes(r.status) || r.requestedById !== req.auth.sub) throw new ConflictException('Không hủy được yêu cầu này.');
    return this.prisma.legalReview.update({ where: { id }, data: { status: 'CANCELLED' } });
  }

  /** LG-01 «sinh hợp đồng từ mẫu ở PM-14»: the contract's text is drawn from a template in force, its fields filled in. */
  @Post('contracts/:id/draw')
  @HttpCode(200)
  @Need('pm.contracts')
  async draw(@Param('id', ParseUUIDPipe) id: string, @Body(body(DrawDto)) dto: DrawDto, @Req() req: AuthedRequest) {
    const c = await this.prisma.contract.findUnique({ where: { id }, include: { project: { select: { name: true, displayName: true } } } });
    if (!c) throw new NotFoundException('Không tìm thấy hợp đồng.');
    if (c.status !== 'DRAFT') throw new ConflictException('Chỉ soạn văn bản cho hợp đồng dự kiến ký.');
    const t = await this.prisma.contractTemplate.findUnique({ where: { id: dto.templateId } });
    if (!t || t.group === 'A') throw new NotFoundException('Không tìm thấy mẫu hợp đồng.');
    assertCanDraw(t, req.auth.positions, req.auth.admin);
    const lot = c.lotCode ? await this.prisma.lot.findUnique({ where: { projectCode_code: { projectCode: c.projectCode, code: c.lotCode } }, select: { name: true } }) : null;
    const partner = await this.prisma.partner.findFirst({ where: { name: c.contractor } });
    const pct = (v: { toString(): string } | null) => (v === null ? '' : `${Number(v)}%`);
    const values: Record<string, string> = {
      du_an: c.project.displayName ?? c.project.name, goi_thau: c.lotCode ? `${c.lotCode} · ${lot?.name ?? ''}` : '', so_hop_dong: c.number ?? '', ten_hop_dong: c.name, nha_thau: c.contractor,
      dai_dien: partner?.representative ?? '', ma_so_thue: partner?.taxCode ?? '', dia_chi: partner?.address ?? '', tai_khoan: partner ? `${partner.accountNo} tại ${partner.bank}` : '',
      gia_tri: money(BigInt(c.value.toFixed(0))), loai_gia: { LUMP_SUM: 'Trọn gói', FIXED_UNIT: 'Đơn giá cố định', ADJUSTED_UNIT: 'Đơn giá điều chỉnh', TIME_BASED: 'Theo thời gian' }[c.priceType],
      tam_ung: pct(c.advanceRate), thu_hoi: pct(c.recoveryRate), giu_lai: pct(c.retentionRate), dieu_khoan_thanh_toan: c.paymentTerms, phat_cham: c.latePenalty,
      ngay_bat_dau: c.startsOn ? vnDate(day(c.startsOn)!) : '', ngay_ket_thuc: c.endsOn ? vnDate(day(c.endsOn)!) : '', bao_hanh: c.warrantyMonths ? String(c.warrantyMonths) : '',
    };
    return this.prisma.contract.update({ where: { id }, data: { templateId: t.id, body: render(t.body, values) }, select: { id: true, templateId: true, body: true } });
  }

  @Put('contracts/:id/body')
  @Need('pm.contracts')
  async saveBody(@Param('id', ParseUUIDPipe) id: string, @Body(body(BodyDto)) dto: BodyDto) {
    const c = await this.prisma.contract.findUnique({ where: { id }, select: { status: true } });
    if (!c) throw new NotFoundException('Không tìm thấy hợp đồng.');
    if (c.status !== 'DRAFT') throw new ConflictException('Hợp đồng đã ký không sửa văn bản; điều chỉnh bằng phụ lục.');
    if (await this.prisma.legalReview.count({ where: { contractId: id, status: { in: ['OPEN', 'IN_APPROVAL'] } } })) throw new ConflictException('Pháp chế đang rà soát văn bản này; đợi kết luận rồi sửa.');
    return this.prisma.contract.update({ where: { id }, data: { body: dto.body }, select: { id: true, templateId: true, body: true } });
  }

  /** The contract screen's legal panel: whether an opinion is needed, the latest request and the templates the user may draw. */
  @Get('contracts/:id/legal')
  @Need('pm.contracts.view')
  async contractLegal(@Param('id', ParseUUIDPipe) id: string) {
    const c = await this.prisma.contract.findUnique({ where: { id }, select: { id: true, kind: true, value: true, status: true, body: true, templateId: true } });
    if (!c) throw new NotFoundException('Không tìm thấy hợp đồng.');
    const s = await legalSetting(this.prisma);
    const last = await this.prisma.legalReview.findFirst({ where: { contractId: id, status: { not: 'CANCELLED' } }, orderBy: { createdAt: 'desc' } });
    const template = c.templateId ? await this.prisma.contractTemplate.findUnique({ where: { id: c.templateId }, select: { name: true, version: true } }) : null;
    return {
      needed: needsReview('B', BigInt(c.value.toFixed(0)), BigInt(s.reviewFrom.toFixed(0))), kind: CONTRACT_KIND_TEMPLATE[c.kind], body: c.body, template,
      review: last && { id: last.id, code: last.code, status: last.status, statusLabel: REVIEW_LABEL[last.status], dueOn: day(last.dueOn), stale: last.status === 'CLEARED' && !!c.body && c.body !== last.draft },
    };
  }

  private row(r: LegalReview, t: string) {
    const due = day(r.dueOn)!;
    const open = r.status === 'OPEN';
    return {
      id: r.id, code: r.code, subject: r.subject, kind: r.kind, group: r.group, value: r.value?.toFixed(0) ?? null, partner: r.partner, projectCode: r.projectCode,
      contractId: r.contractId, complex: r.complex, material: r.material, round: r.round, dueOn: due, status: r.status, statusLabel: REVIEW_LABEL[r.status],
      late: open && due < t, createdAt: r.createdAt, concludedAt: r.concludedAt, onTime: r.concludedAt ? day(r.concludedAt)! <= due : null,
      // «Tiếp nhận» until Pháp chế has an AI draft or an opinion on it, «Đang thẩm định» after.
      started: !!r.aiReport || !!r.opinion.trim(),
    };
  }

  private round(r: LegalReview): Round {
    return { round: r.round, draft: r.draft, opinion: r.opinion, result: r.result, risk: r.risk, dueOn: day(r.dueOn)!, concludedAt: r.concludedAt?.toISOString() ?? null, by: r.concludedById };
  }

  private async review(id: string, req: AuthedRequest) {
    const r = await this.prisma.legalReview.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Không tìm thấy yêu cầu rà soát.');
    if (r.requestedById !== req.auth.sub && !can(req.auth, 'legal.view')) throw new ForbiddenException('Bạn không xem được yêu cầu này.');
    return r;
  }

  private async names(ids: (string | null)[]) {
    const list = [...new Set(ids.filter((x): x is string => !!x))];
    return new Map((await this.prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
  }

  /** ADM-01 refusing the opinion, or Pháp chế withdrawing it, hands the request back to Pháp chế. */
  private async catchUp() {
    const waiting = await this.prisma.legalReview.findMany({ where: { status: 'IN_APPROVAL' }, select: { id: true, approvalId: true } });
    const gone = await lapsed(this.prisma, waiting.map((w) => w.approvalId));
    for (const w of waiting) if (w.approvalId && gone.has(w.approvalId)) await this.prisma.legalReview.update({ where: { id: w.id }, data: { status: 'OPEN', approvalId: null } });
  }
}

/** QC-05 Điều 3 gate for PM-14: called when a contract leaves «dự kiến ký». */
export async function assertLegalCleared(db: PrismaService, contract: { id: string; value: bigint; body: string }) {
  const s = await legalSetting(db);
  if (!needsReview('B', contract.value, BigInt(s.reviewFrom.toFixed(0)))) return;
  const ok = await db.legalReview.findFirst({ where: { contractId: contract.id, status: 'CLEARED' }, orderBy: { clearedAt: 'desc' } });
  if (!ok) throw new ConflictException('Hợp đồng từ ngưỡng phải rà soát pháp lý: cần ý kiến pháp lý đã duyệt trước khi ghi ký.');
  if (contract.body && contract.body !== ok.draft) throw new ConflictException('Văn bản hợp đồng đã sửa sau khi Pháp chế rà soát: gửi rà soát lại trước khi ký.');
}
