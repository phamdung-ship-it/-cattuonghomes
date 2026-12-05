import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { can } from '@home/auth';
import { body, fold, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsObject, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import type { Response } from 'express';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { sendDocx } from '../common/docx';
import { friendlyWriteError } from '../common/list';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { nextCode } from '../sale/common';
import { day } from '../schedule/schedule.service';
import { periodsToOpen, scheduleError, type Schedule } from './calendar';
import { today } from './common';
import { eventOnly } from './records.controller';
import { dueRuleOf, historyEntry, historyPeriod, readBook, SHEET_LABEL, templateBook, type ReadRow } from './compliance-import';
import { complianceSummary, summaryDocx, type ComplianceSummary } from './compliance-report';
import { AREAS, CHANNELS, type Activation } from './duties';
import { EVENT_KINDS, eventPeriods, OBJECT_KINDS } from './events';

const HEAD = 'HOME-ADM-01';
const MAX_BYTES = 10 * 1024 * 1024;
const date = (v: string | null | undefined) => (v ? new Date(v) : null);
const range = (from: string, to: string) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(from ?? '') || !/^\d{4}-\d{2}-\d{2}$/.test(to ?? '') || to < from) throw new BadRequestException('Chọn khoảng ngày.'); };
export const RATINGS: Record<string, string> = { UNRATED: 'Chưa đánh giá', MET: 'Đạt', PARTLY: 'Đạt một phần', NOT_MET: 'Chưa đạt', NA: 'Không áp dụng' };
export const SELF_CHECK: Record<string, string> = { MET: 'Đủ', NOT_MET: 'Chưa đủ', UNKNOWN: 'Chưa kiểm' };

class ReviewEditDto {
  @IsOptional() @IsIn(Object.keys(RATINGS)) rating?: string;
  @IsOptional() @IsIn(['APPROVED', 'DISCARDED']) decision?: 'APPROVED' | 'DISCARDED';
  // free text: «Mô tả thực trạng» is a description of the situation, not a state code.
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) currentState?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) proposal?: string;
}

class ConditionDto {
  // free text: the block and the company as the sheet names them, matched to an entity when it can be.
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) block?: string;
  @IsOptional() @IsString() @Length(0, 40) entityCode?: string | null;
  @Transform(trim) @IsString() @Length(2, 500) businessLine!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) licenceRule?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) condition?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) basis?: string;
  @IsIn(Object.keys(SELF_CHECK)) selfCheck!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}

class ObjectDto {
  @IsIn(Object.keys(OBJECT_KINDS)) kind!: string;
  @Transform(trim) @IsString() @Length(2, 300) name!: string;
  @IsOptional() @IsString() @Length(0, 40) entityCode?: string | null;
  @IsOptional() @IsString() @Length(0, 40) projectCode?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) address?: string;
  @IsOptional() @IsBoolean() active?: boolean;
  /** CTG One thuoc_tinh, what the activation conditions of a duty read: { tong_von_ty: '120' }. */
  @IsOptional() @IsObject() attributes?: Record<string, unknown>;
}

class IssueDto {
  @IsDateString({ strict: true }) from!: string;
  @IsDateString({ strict: true }) to!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) note?: string;
}

class EventDto {
  @IsIn(Object.keys(EVENT_KINDS)) kind!: string;
  @IsOptional() @IsUUID() objectId?: string | null;
  @IsOptional() @IsString() @Length(0, 40) entityCode?: string | null;
  @IsDateString({ strict: true }) occurredOn!: string;
  @Transform(lines) @IsString() @Length(3, 2000) description!: string;
}

class UpdateDecisionDto {
  @IsIn(['APPLY', 'SKIP']) action!: 'APPLY' | 'SKIP';
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) note?: string;
}

class CertificateDto {
  @IsOptional() @IsUUID() holderId?: string | null;
  @Transform(trim) @IsString() @Length(2, 200) holderName!: string;
  // free text: the certificate's own title (hành nghề xây dựng hạng II, định giá…), as printed.
  @Transform(trim) @IsString() @Length(2, 200) certType!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) certNo?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) gradeScope?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) issuer?: string;
  @IsOptional() @IsDateString({ strict: true }) issuedOn?: string | null;
  @IsOptional() @IsDateString({ strict: true }) validTo?: string | null;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) note?: string;
}

interface Planned { key: string; row: number; sheet: ReadRow['sheet']; errors: string[]; entityCode: string | null; label: string; data: Record<string, unknown> }

/**
 * CTG One SCR-P05-01 tabs beyond the duty list: «Rà soát pháp lý», «Điều kiện kinh doanh», «Dự án / cơ sở», «Cập nhật
 * theo pháp luật»; the Excel library import; SCR-P04-04 personal certificates; the compliance summary in Word.
 */
@Controller('legal')
@Need('legal.view')
export class LegalComplianceRegistersController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  @Get('review-items')
  async reviews(@Req() req: AuthedRequest) {
    const rows = await this.prisma.legalReviewItem.findMany({ where: { status: { not: 'DISCARDED' } }, orderBy: [{ group: 'asc' }, { ord: 'asc' }] });
    const names = await this.names(rows.map((r) => r.approvedById));
    return { canEdit: can(req.auth, 'legal.records'), ratings: RATINGS, items: rows.map((r) => ({ ...r, ratingLabel: RATINGS[r.rating], approvedBy: r.approvedById ? names.get(r.approvedById) ?? '' : null })) };
  }

  /** «Đánh giá» on the line; «Duyệt» / «Bỏ» of an imported line. */
  @Patch('review-items/:id')
  @Need('legal.records')
  async editReview(@Param('id', ParseUUIDPipe) id: string, @Body(body(ReviewEditDto)) dto: ReviewEditDto, @Req() req: AuthedRequest) {
    const r = await this.prisma.legalReviewItem.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Không tìm thấy đầu mục.');
    if (dto.decision && r.status !== 'PENDING') throw new ConflictException('Đầu mục đã được kiểm duyệt.');
    await this.prisma.legalReviewItem.update({
      where: { id },
      data: { ...(dto.rating && { rating: dto.rating }), ...(dto.currentState !== undefined && { currentState: dto.currentState }), ...(dto.proposal !== undefined && { proposal: dto.proposal }), ...(dto.decision && { status: dto.decision, ...(dto.decision === 'APPROVED' && { approvedById: req.auth.sub, approvedAt: new Date() }) }) },
    });
    return { ok: true };
  }

  @Get('business-conditions')
  async conditions(@Req() req: AuthedRequest) {
    return { canEdit: can(req.auth, 'legal.records'), selfCheck: SELF_CHECK, items: await this.prisma.businessCondition.findMany({ orderBy: [{ block: 'asc' }, { code: 'asc' }] }) };
  }

  @Post('business-conditions')
  @Need('legal.records')
  async addCondition(@Body(body(ConditionDto)) dto: ConditionDto) {
    const r = await this.prisma.businessCondition.create({ data: { ...this.condition(dto), code: await nextCode(this.prisma.businessCondition, 'DKKD') } }).catch((e) => friendlyWriteError(e));
    return { id: r.id };
  }

  @Patch('business-conditions/:id')
  @Need('legal.records')
  async editCondition(@Param('id', ParseUUIDPipe) id: string, @Body(body(ConditionDto)) dto: ConditionDto) {
    await this.prisma.businessCondition.update({ where: { id }, data: this.condition(dto) }).catch((e) => friendlyWriteError(e));
    return { id };
  }

  @Delete('business-conditions/:id')
  @Need('legal.records')
  async removeCondition(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.businessCondition.delete({ where: { id } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  @Get('compliance-objects')
  async objects(@Req() req: AuthedRequest) {
    const rows = await this.prisma.complianceObject.findMany({ orderBy: [{ active: 'desc' }, { code: 'asc' }] });
    // The attribute names in use, offered as the fields an activation condition may read.
    const fields = [...new Set(rows.flatMap((o) => Object.keys((o.attributes ?? {}) as object)))].sort();
    return { canEdit: can(req.auth, 'legal.records'), kinds: OBJECT_KINDS, fields, items: rows.map((o) => ({ ...o, kindLabel: OBJECT_KINDS[o.kind] })) };
  }

  @Post('compliance-objects')
  @Need('legal.records')
  async addObject(@Body(body(ObjectDto)) dto: ObjectDto) {
    const r = await this.prisma.complianceObject.create({ data: { ...this.object(dto), code: await nextCode(this.prisma.complianceObject, dto.kind === 'PROJECT' ? 'DA' : 'CS') } }).catch((e) => friendlyWriteError(e));
    return { id: r.id };
  }

  @Patch('compliance-objects/:id')
  @Need('legal.records')
  async editObject(@Param('id', ParseUUIDPipe) id: string, @Body(body(ObjectDto)) dto: ObjectDto) {
    await this.prisma.complianceObject.update({ where: { id }, data: this.object(dto) }).catch((e) => friendlyWriteError(e));
    return { id };
  }

  @Delete('compliance-objects/:id')
  @Need('legal.records')
  async removeObject(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.complianceObject.delete({ where: { id } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  @Get('compliance-events')
  async events(@Req() req: AuthedRequest) {
    const [rows, objects] = await Promise.all([this.prisma.complianceEvent.findMany({ orderBy: [{ occurredOn: 'desc' }, { code: 'desc' }], take: 200 }), this.prisma.complianceObject.findMany({ select: { id: true, name: true, kind: true } })]);
    const obj = new Map(objects.map((o) => [o.id, o]));
    return { canEdit: can(req.auth, 'legal.records'), kinds: EVENT_KINDS, items: rows.map((e) => ({ ...e, occurredOn: day(e.occurredOn), kindLabel: EVENT_KINDS[e.kind] ?? e.kind, object: e.objectId ? obj.get(e.objectId)?.name ?? '' : null })) };
  }

  /** CTG One ghiSuKien: logging what happened on a project, site or entity opens the event periods of the duties that follow it. */
  @Post('compliance-events')
  @Need('legal.records')
  async logEvent(@Body(body(EventDto)) dto: EventDto, @Req() req: AuthedRequest) {
    const object = dto.objectId ? await this.prisma.complianceObject.findUnique({ where: { id: dto.objectId } }) : null;
    if (dto.objectId && !object) throw new NotFoundException('Không tìm thấy dự án / cơ sở.');
    const entityCode = object ? object.entityCode : dto.entityCode || null;
    if (!object && !entityCode) throw new BadRequestException('Chọn dự án / cơ sở hoặc pháp nhân của sự kiện.');
    const e = await this.prisma.complianceEvent.create({ data: { code: await nextCode(this.prisma.complianceEvent, 'SK'), kind: dto.kind, objectId: object?.id ?? null, entityCode, occurredOn: new Date(dto.occurredOn), description: dto.description, createdById: req.auth.sub } });
    const duties = await this.prisma.complianceTask.findMany({ where: { approvedAt: { not: null }, closedAt: null, pausedAt: null, triggerEvents: { has: dto.kind } }, select: { id: true, title: true, ownerSeat: true, triggerEvents: true, objectKind: true, entityCode: true, schedules: true, internalLeadDays: true, entityCodes: true, objectIds: true, activation: true } });
    const periods = eventPeriods({ id: e.id, code: e.code, kind: e.kind, objectId: e.objectId, objectKind: object?.kind ?? null, entityCode, occurredOn: dto.occurredOn, attributes: (object?.attributes ?? {}) as Record<string, unknown> }, duties.map((d) => ({ ...d, schedules: (d.schedules as unknown as Schedule[]) ?? [], activation: (d.activation as unknown as Activation[]) ?? [] })));
    const { count } = await this.prisma.compliancePeriod.createMany({ data: periods.map((p) => ({ ...p, dueOn: new Date(p.dueOn), internalDueOn: new Date(p.internalDueOn) })), skipDuplicates: true });
    await this.prisma.complianceEvent.update({ where: { id: e.id }, data: { periods: count } });
    const where = object ? `${OBJECT_KINDS[object.kind]} ${object.name}` : entityCode;
    for (const d of duties.filter((x) => periods.some((p) => p.taskId === x.id))) {
      const p = periods.find((x) => x.taskId === d.id)!;
      await this.notifications.notify(await this.notifications.holdersOf(d.ownerSeat), { title: `Phát sinh kỳ: ${d.title} – ${EVENT_KINDS[dto.kind]} (${where})`.slice(0, 200), body: `Hạn ${p.dueOn.split('-').reverse().join('/')}.`, link: '/ky-tuan-thu' });
    }
    return { id: e.id, code: e.code, periods: count };
  }

  /** «Cập nhật theo pháp luật»: the duties a confirmed impact assessment says a changed law touches, to apply or drop. */
  @Get('duty-updates')
  async dutyUpdates() {
    const [items, newLaws, impactsOpen] = await Promise.all([
      this.prisma.legalImpactItem.findMany({ where: { kind: 'DUTY', status: { in: ['PROPOSED', 'CONFIRMED'] } }, include: { impact: { select: { id: true, code: true, title: true, source: true, effectiveOn: true, status: true } } }, orderBy: { impact: { createdAt: 'desc' } } }),
      // The two steps before this one, so the screen shows where a change in the law is up to.
      this.prisma.lawChange.count({ where: { status: 'NEW' } }),
      this.prisma.legalImpact.count({ where: { status: { in: ['DRAFT', 'SUBMITTED', 'RETURNED'] } } }),
    ]);
    return { steps: { newLaws, impactsOpen }, items: items.map((i) => ({ ...i, impact: { ...i.impact, effectiveOn: day(i.impact.effectiveOn) } })) };
  }

  @Post('duty-updates/:id')
  @HttpCode(200)
  @Need('legal.records')
  async decideUpdate(@Param('id', ParseUUIDPipe) id: string, @Body(body(UpdateDecisionDto)) dto: UpdateDecisionDto) {
    const i = await this.prisma.legalImpactItem.findUnique({ where: { id }, include: { impact: { select: { status: true } } } });
    if (!i || i.kind !== 'DUTY') throw new NotFoundException('Không tìm thấy đề xuất.');
    if (dto.action === 'SKIP' && !dto.note?.trim()) throw new BadRequestException('Ghi lý do bỏ đề xuất.');
    if (dto.action === 'APPLY' && i.impact.status !== 'CONFIRMED') throw new ConflictException('Đánh giá tác động chưa được xác nhận.');
    await this.prisma.legalImpactItem.update({ where: { id }, data: { status: dto.action === 'APPLY' ? 'DONE' : 'SKIPPED', action: dto.note ? `${i.action}${i.action ? ' · ' : ''}${dto.note}` : i.action } });
    return { ok: true, dutyId: i.refId };
  }

  @Get('compliance-import/template')
  async template(@Res() res: Response) {
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent('Mau-thu-vien-tuan-thu.xlsx')}`);
    res.send(await templateBook());
  }

  @Post('compliance-import/preview')
  @HttpCode(200)
  @Need('legal.records')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_BYTES } }))
  async preview(@UploadedFile() upload: Express.Multer.File | undefined) {
    const plan = await this.plan(upload);
    return { rows: plan.map((p) => ({ row: p.row, status: p.errors.length ? 'error' : 'ok', errors: p.errors, labels: { entity: p.entityCode ?? undefined, item: SHEET_LABEL[p.sheet], content: p.label } })) };
  }

  /** Duties come in as proposals: no period opens until the head of Pháp chế approves each one. */
  @Post('compliance-import/commit')
  @HttpCode(200)
  @Need('legal.records')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_BYTES } }))
  async commit(@UploadedFile() upload: Express.Multer.File | undefined, @Body('rows') rows: string) {
    const wanted = new Set(String(rows ?? '').split(',').map(Number).filter(Boolean));
    const plan = (await this.plan(upload)).filter((p) => wanted.has(p.row));
    let created = 0;
    const failed: { row: number; message: string }[] = [];
    for (const p of plan) {
      if (p.errors.length) { failed.push({ row: p.row, message: p.errors.join(' · ') }); continue; }
      try {
        if (p.sheet === 'DUTY') await this.prisma.complianceTask.create({ data: { ...p.data, code: await nextCode(this.prisma.complianceTask as never, 'NV'), importKey: p.key } as never });
        else if (p.sheet === 'REVIEW') await this.prisma.legalReviewItem.create({ data: { ...p.data, code: await nextCode(this.prisma.legalReviewItem, 'RS'), importKey: p.key } as never });
        else await this.prisma.businessCondition.create({ data: { ...p.data, code: await nextCode(this.prisma.businessCondition, 'DKKD'), importKey: p.key } as never });
        created++;
      } catch (e) {
        failed.push({ row: p.row, message: (e as Error).message.includes('Unique') ? 'Dòng này đã được nhập trước đó.' : 'Không ghi được dòng này.' });
      }
    }
    return { created, failed };
  }

  @Get('certificates')
  async certificates(@Req() req: AuthedRequest) {
    const t = today();
    const rows = await this.prisma.personalCertificate.findMany({ orderBy: [{ validTo: { sort: 'asc', nulls: 'last' } }, { holderName: 'asc' }] });
    const names = await this.names(rows.map((r) => r.verifiedById));
    return {
      canEdit: can(req.auth, 'legal.records'), canVerify: req.auth.positions.includes(HEAD) || !!req.auth.admin,
      items: rows.map((r) => {
        const to = day(r.validTo);
        return { ...r, issuedOn: day(r.issuedOn), validTo: to, verifiedBy: r.verifiedById ? names.get(r.verifiedById) ?? '' : null, expiry: !to ? 'NO_END' : to < t ? 'EXPIRED' : to <= new Date(Date.parse(t) + 60 * 864e5).toISOString().slice(0, 10) ? 'SOON' : 'VALID' };
      }),
    };
  }

  @Post('certificates')
  @Need('legal.records')
  async addCertificate(@Body(body(CertificateDto)) dto: CertificateDto, @Req() req: AuthedRequest) {
    const r = await this.prisma.personalCertificate.create({ data: { ...this.certificate(dto), code: await nextCode(this.prisma.personalCertificate, 'CC'), createdById: req.auth.sub } }).catch((e) => friendlyWriteError(e));
    return { id: r.id };
  }

  /** A change to a verified certificate clears the verification. */
  @Patch('certificates/:id')
  @Need('legal.records')
  async editCertificate(@Param('id', ParseUUIDPipe) id: string, @Body(body(CertificateDto)) dto: CertificateDto) {
    await this.prisma.personalCertificate.update({ where: { id }, data: { ...this.certificate(dto), verifiedAt: null, verifiedById: null } }).catch((e) => friendlyWriteError(e));
    return { id };
  }

  @Delete('certificates/:id')
  @Need('legal.records')
  async removeCertificate(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.personalCertificate.delete({ where: { id } }).catch((e) => friendlyWriteError(e, { inUse: 'Chứng chỉ đang là bằng chứng của điều kiện giấy phép, không xoá được.' }));
    return { ok: true };
  }

  @Post('certificates/:id/verify')
  @HttpCode(200)
  @Need('legal.records')
  async verifyCertificate(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    if (!req.auth.positions.includes(HEAD) && !req.auth.admin) throw new ForbiddenException('Chỉ Trưởng phòng Hành chính – Tổng hợp xác minh chứng chỉ.');
    const c = await this.prisma.personalCertificate.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Không tìm thấy chứng chỉ.');
    if (c.createdById === req.auth.sub && !req.auth.admin) throw new ForbiddenException('Người nhập không tự xác minh.');
    await this.prisma.personalCertificate.update({ where: { id }, data: { verifiedAt: new Date(), verifiedById: req.auth.sub } });
    return { ok: true };
  }

  /** CTG One «Báo cáo quản trị»: the compliance summary of a date range in Word — totals, by owner, what needs handling. */
  @Get('compliance-report.docx')
  async report(@Query('from') from: string, @Query('to') to: string, @Res() res: Response) {
    range(from, to);
    sendDocx(res, `Bao-cao-tuan-thu-${from}-${to}`, summaryDocx(await complianceSummary(this.prisma, from, to, today())));
  }

  /** The register of reports issued: each keeps its figures as they were, whatever changes afterwards. */
  @Get('compliance-reports')
  async reports(@Req() req: AuthedRequest) {
    const rows = await this.prisma.complianceReport.findMany({ orderBy: { issuedAt: 'desc' } });
    const names = await this.names(rows.map((r) => r.issuedById));
    return {
      canIssue: can(req.auth, 'legal.records'),
      items: rows.map((r) => {
        const s = r.summary as unknown as ComplianceSummary;
        return { id: r.id, code: r.code, from: day(r.periodFrom), to: day(r.periodTo), note: r.note, issuedAt: r.issuedAt, issuedBy: names.get(r.issuedById) ?? '', total: s.total, done: s.done, late: s.late, needsInfo: s.needsInfo };
      }),
    };
  }

  @Post('compliance-reports')
  @Need('legal.records')
  async issueReport(@Body(body(IssueDto)) dto: IssueDto, @Req() req: AuthedRequest) {
    range(dto.from, dto.to);
    const summary = await complianceSummary(this.prisma, dto.from, dto.to, today());
    const r = await this.prisma.complianceReport.create({ data: { code: await nextCode(this.prisma.complianceReport, 'BCTT'), periodFrom: new Date(dto.from), periodTo: new Date(dto.to), summary: summary as never, note: dto.note ?? '', issuedById: req.auth.sub } });
    return { id: r.id, code: r.code };
  }

  @Get('compliance-reports/:id/docx')
  async issuedDocx(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const r = await this.prisma.complianceReport.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Không tìm thấy báo cáo.');
    sendDocx(res, r.code, summaryDocx(r.summary as unknown as ComplianceSummary, r.code));
  }

  private async plan(upload: Express.Multer.File | undefined): Promise<Planned[]> {
    if (!upload || !upload.originalname.toLowerCase().endsWith('.xlsx')) throw new BadRequestException('Chọn tệp Excel .xlsx.');
    let book;
    try { book = await readBook(upload.buffer, today()); } catch { throw new BadRequestException('Không đọc được tệp Excel.'); }
    if (!book.rows.length) throw new BadRequestException(`Không thấy sheet nào: cần «Theo dõi tuân thủ», «Biểu rà soát thực trạng pháp lý» hoặc «Điều kiện kinh doanh»${book.skipped.length ? ` (bỏ qua: ${book.skipped.join(', ')})` : ''}.`);
    const [entities, seats, taken] = await Promise.all([
      this.prisma.legalEntity.findMany({ select: { code: true, name: true } }),
      this.prisma.position.findMany({ select: { code: true, title: true } }),
      Promise.all([this.prisma.complianceTask.findMany({ where: { importKey: { not: null } }, select: { importKey: true } }), this.prisma.legalReviewItem.findMany({ where: { importKey: { not: null } }, select: { importKey: true } }), this.prisma.businessCondition.findMany({ where: { importKey: { not: null } }, select: { importKey: true } })]),
    ]);
    const done = new Set(taken.flat().map((x) => x.importKey));
    const entityOf = (v: string | undefined) => { if (!v) return null; const f = fold(v); return entities.find((e) => fold(e.code) === f || f.includes(fold(e.name)) || fold(e.name).includes(f))?.code ?? null; };
    const pickOf = (v: string | undefined, m: Record<string, string>) => (v ? Object.entries(m).find(([, label]) => fold(v).includes(fold(label)) || fold(label).includes(fold(v)))?.[0] : undefined);
    return book.rows.map((r, i): Planned => {
      const v = r.values;
      const k = `${r.sheet}:${fold(v.name ?? v.content ?? v.line ?? '')}:${fold(v.entity ?? '')}:${fold(v.due ?? v.licence ?? v.group ?? r.group)}`.slice(0, 500);
      const errors: string[] = done.has(k) ? ['Dòng này đã được nhập trước đó.'] : [];
      const entityCode = entityOf(v.entity);
      if (v.entity && !entityCode) errors.push(`Không khớp pháp nhân «${v.entity}»`);
      if (r.sheet === 'REVIEW') {
        return { key: k, row: i + 1, sheet: r.sheet, errors, entityCode, label: v.content!, data: { group: v.group || r.group, ord: i, content: v.content, currentState: v.state ?? '', passRate: v.passRate ?? '', standardRate: v.standardRate ?? '', evidence: v.evidence ?? '', basis: v.basis ?? '', entityCode, proposal: v.proposal ?? '', note: v.note ?? '', rating: pickOf(v.rating, { MET: 'Đạt', NOT_MET: 'Chưa đạt', PARTLY: 'một phần', NA: 'Không áp dụng' }) ?? 'UNRATED' } };
      }
      if (r.sheet === 'CONDITION') {
        return { key: k, row: i + 1, sheet: r.sheet, errors, entityCode, label: v.line!, data: { block: v.block ?? r.group, company: v.entity ?? '', entityCode, businessLine: v.line, licenceRule: v.licence ?? '', condition: v.condition ?? '', basis: v.basis ?? '', note: v.note ?? '', selfCheck: pickOf(v.check, { NOT_MET: 'Chưa đủ', MET: 'Đủ' }) ?? 'UNKNOWN' } };
      }
      // Each deadline row (the first and its continuation rows) gives its own schedules; the same cycle and rule twice is one.
      const milestones = r.milestones ?? [{ row: r.row, values: v, cycles: r.cycles, months: {} }];
      const schedules: Schedule[] = [];
      const own: Schedule[][] = [];
      for (const m of milestones) {
        const mine: Schedule[] = [];
        if (!m.cycles.length) errors.push(m.row === r.row ? 'Chưa rõ chu kỳ (cột Loại báo cáo)' : `Dòng nối tiếp ${m.row}: chưa rõ chu kỳ`);
        for (const c of m.cycles) {
          const due = m.values.due ?? '';
          const rule = dueRuleOf(due, c);
          if (!rule) { errors.push(`Chưa đọc được hạn nộp «${due}»${m.row === r.row ? '' : ` (dòng ${m.row})`} — ghi dạng «ngày 15 tháng sau kỳ»`); break; }
          const same = schedules.find((x) => x.cycle === c && x.dueDay === rule.dueDay && x.monthsAfter === rule.monthsAfter && x.daysAfter === rule.daysAfter);
          if (same) { mine.push(same); continue; }
          const form = m.values.form && m.values.form !== v.form ? { formName: m.values.form.slice(0, 300) } : {};
          const s: Schedule = { code: `L${schedules.length + 1}`, cycle: c, ...rule, ...form };
          // «15/06» beside a yearly «15/12» (PCCC): the year report covers the second half, so the half is the first only.
          if (c === 'HALF_YEARLY' && /\d{1,2}\s*\/\s*\d{1,2}/.test(due) && milestones.some((x) => x.cycles.includes('YEARLY'))) s.onlyPeriods = [1];
          const bad = scheduleError(s, schedules.length + 1);
          if (bad) errors.push(bad); else { schedules.push(s); mine.push(s); }
        }
        own.push(mine);
      }
      // «Tháng 6 … 10» history: what was filed becomes an inherited «Đã nhận hồ sơ» period; regular periods start after it.
      const months: Record<string, string> = {};
      const submitted: { scheduleCode: string; periodKey: string; dueOn: string; submittedOn: string | null; note: string }[] = [];
      const unplaced = new Set<number>();
      if (r.historyYear) {
        for (const [i, m] of milestones.entries()) {
          for (const [mm, cell] of Object.entries(m.months)) {
            const h = historyEntry(cell, Number(mm), r.historyYear);
            if (!months[mm]?.startsWith('Đã nộp')) months[mm] = h?.note ?? (/nhac/.test(fold(cell)) ? 'Đã nhắc' : 'Chưa nộp');
            if (!h) continue;
            const p = historyPeriod(own[i] ?? [], schedules.filter((x) => !(own[i] ?? []).includes(x)), Number(mm), r.historyYear, h.submittedOn);
            if (!p) { unplaced.add(Number(mm)); continue; }
            if (!submitted.some((x) => x.periodKey === p.periodKey)) submitted.push({ ...p, submittedOn: h.submittedOn, note: h.note });
          }
        }
      }
      if (unplaced.size) errors.push(`Lịch sử tháng ${[...unplaced].sort((a, b) => a - b).join(', ')}: không có lịch định kỳ nào để gắn kỳ đã nộp`);
      const startFrom = r.historyYear ? r.startFrom : undefined;
      const first = schedules.flatMap((s) => periodsToOpen(s, today()).map((p) => p.due)).filter((d) => !startFrom || d >= startFrom).sort()[0];
      if (schedules.length && !first && !eventOnly(schedules)) errors.push('Lịch nộp chưa có kỳ nào tới hạn');
      const seat = v.owner ? seats.find((p) => fold(p.title).includes(fold(v.owner!)) || fold(v.owner!).includes(fold(p.title))) : undefined;
      return {
        key: k, row: i + 1, sheet: r.sheet, errors, entityCode, label: [v.name, milestones.length > 1 && `${milestones.length} mốc`, submitted.length && `${submitted.length} kỳ đã nộp kế thừa`].filter(Boolean).join(' · '),
        data: {
          inherited: Object.keys(months).length ? { months, submitted, ...(startFrom && { startFrom }) } : {},
          title: v.name, kind: 'REPORT', basis: v.basis ?? '', recurrence: schedules[0]?.cycle ?? 'ONCE', dueOn: first ? new Date(first) : new Date(today()), ownerSeat: seat?.code ?? 'HOME-ADM-02',
          entityCode, receiver: v.receiver ?? '', channel: pickOf(v.channel, CHANNELS) ?? '', formName: v.form ?? '', area: pickOf(v.area ?? r.group, AREAS) ?? 'GENERAL', schedules,
          description: [r.group && `Nhóm: ${r.group}`, v.owner && !seat && `Bộ phận theo bảng: ${v.owner}`, `Hạn theo bảng: ${milestones.map((m) => m.values.due).filter(Boolean).join(' | ')}`, v.note].filter((x) => x && x !== 'Hạn theo bảng: ').join('\n'),
        },
      };
    });
  }

  private condition(dto: ConditionDto) {
    return { block: dto.block ?? '', entityCode: dto.entityCode || null, businessLine: dto.businessLine, licenceRule: dto.licenceRule ?? '', condition: dto.condition ?? '', basis: dto.basis ?? '', selfCheck: dto.selfCheck, note: dto.note ?? '' };
  }

  private object(dto: ObjectDto) {
    const attrs = Object.entries(dto.attributes ?? {}).filter(([k, v]) => /^[\p{L}\p{N}_]{1,60}$/u.test(k) && ['string', 'number', 'boolean'].includes(typeof v)).slice(0, 30);
    return { kind: dto.kind, name: dto.name, entityCode: dto.entityCode || null, projectCode: dto.projectCode || null, address: dto.address ?? '', active: dto.active ?? true, attributes: Object.fromEntries(attrs.map(([k, v]) => [k, String(v).slice(0, 200)])) };
  }

  private certificate(dto: CertificateDto) {
    return { ...dto, holderId: dto.holderId || null, certNo: dto.certNo ?? '', gradeScope: dto.gradeScope ?? '', issuer: dto.issuer ?? '', note: dto.note ?? '', issuedOn: date(dto.issuedOn), validTo: date(dto.validTo) };
  }

  private async names(ids: (string | null)[]) {
    const users = await this.prisma.user.findMany({ where: { id: { in: ids.filter((x): x is string => !!x) } }, select: { id: true, fullName: true } });
    return new Map(users.map((u) => [u.id, u.fullName]));
  }
}

