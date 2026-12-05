import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { can } from '@home/auth';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsObject, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { PrismaService } from '../prisma.service';
import { paged, pageArgs, searchWhere, type ListQuery } from '../common/list';
import { sendDocx, writeDocx, type DocxBlock } from '../common/docx';
import type { Prisma } from '../generated/prisma/client';
import { day } from '../schedule/schedule.service';
import { DOC_KINDS } from './rules';
import { render } from './templates';

class DraftFields {
  @IsOptional() @IsIn(Object.keys(DOC_KINDS)) kind?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) number?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) issuer?: string;
  // free text: the issuing office's name as printed on the document.
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) unit?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) place?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) dateText?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 1000) subject?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) authority?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) recipients?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsString({ each: true }) bases?: string[];
  @IsOptional() @IsString() @Length(0, 50_000) body?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) receivers?: string[];
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) signerTitle?: string;
}
class NewDraft extends DraftFields {
  @IsOptional() @IsUUID() itemId?: string;
  @IsOptional() @IsUUID() templateId?: string;
}
class FillDto {
  @IsObject() values!: Record<string, string>;
}

/** The blanks the project fills once in «Thông tin điền mẫu». */
const PROJECT_SOURCE = 'DU_AN';

/** «[cần bổ sung: …]» and other bracketed blanks the drafter still has to fill. */
export const blanks = (...texts: (string | string[])[]) => texts.flat().reduce((n, t) => n + [...t.matchAll(/\[[^\]\n]{1,200}\]/g)].length, 0);

/** SCR-T5-25 «Dự thảo văn bản»: documents a step needs, drafted in the Decree 30/2020 layout and locked when final. */
@Controller('projects/:project/legal-plan/drafts')
export class LegalPlanDraftsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @UseGuards(AccessTokenGuard)
  async list(@Param('project') project: string, @Req() req: AuthedRequest) {
    const [drafts, pending] = await Promise.all([
      this.prisma.legalPlanDraft.findMany({ where: { projectCode: project }, orderBy: { updatedAt: 'desc' }, include: { step: { select: { name: true, seq: true } } } }),
      this.prisma.legalPlanItem.findMany({ where: { kind: 'DRAFT', notApplicable: false, done: false, step: { projectCode: project, status: { in: ['TODO', 'PREPARING', 'FILED'] } } }, orderBy: [{ step: { sortOrder: 'asc' } }, { sortOrder: 'asc' }], select: { id: true, name: true, docKind: true, step: { select: { id: true, name: true, seq: true, status: true, planStart: true, planEnd: true } } } }),
    ]);
    const drafted = new Set(drafts.map((d) => d.itemId).filter(Boolean));
    return {
      drafts: drafts.map((d) => ({ ...d, step: d.step ? `${d.step.seq ? `${d.step.seq}. ` : ''}${d.step.name}` : null, blanks: blanks(d.subject, d.body, d.recipients, d.bases, d.receivers, d.number, d.dateText) })),
      pending: pending.filter((i) => !drafted.has(i.id)),
      canEdit: can(req.auth, 'pm.legal'),
    };
  }

  /** The 78 templates of the Khối's library; a step's own procedure comes first. */
  @Get('templates')
  @UseGuards(AccessTokenGuard)
  async templates(@Param('project') _project: string, @Query() q: ListQuery) {
    const where: Prisma.LegalDocTemplateWhereInput = { ...searchWhere(q.q), ...(q.kind && { kind: { in: q.kind.split(',') } }), ...(q.procedure && { procedureCode: { in: q.procedure.split(',') } }), ...(q.usable === 'true' && { usable: true, perHousehold: false }) };
    return paged(this.prisma.legalDocTemplate.findMany({ where, select: { id: true, code: true, name: true, kind: true, procedureCode: true, usable: true, perHousehold: true, usageNote: true, fields: true }, ...pageArgs(q, ['code', 'name', 'sortOrder'], 'sortOrder:asc', 'code') }), this.prisma.legalDocTemplate.count({ where }));
  }

  /** «Thông tin điền mẫu»: the project's blanks with what is saved, else what the project record already says. */
  @Get('fill-values')
  @UseGuards(AccessTokenGuard)
  async fillValues(@Param('project') project: string) {
    const [fields, saved, defaults] = await Promise.all([
      this.prisma.legalDocField.findMany({ where: { source: PROJECT_SOURCE }, orderBy: { sortOrder: 'asc' } }),
      this.prisma.legalFillValue.findMany({ where: { projectCode: project } }),
      this.projectDefaults(project),
    ]);
    const have = new Map(saved.map((v) => [v.key, v.value]));
    // short list: the eleven project blanks of the library.
    return fields.map((f) => ({ key: f.key, label: f.label, description: f.description, example: f.example, value: have.get(f.key) ?? '', suggested: defaults[f.key] ?? '' }));
  }

  @Put('fill-values')
  @Need('pm.legal')
  async saveFillValues(@Param('project') project: string, @Body(body(FillDto)) dto: FillDto) {
    const keys = new Set((await this.prisma.legalDocField.findMany({ where: { source: PROJECT_SOURCE }, select: { key: true } })).map((f) => f.key));
    const bad = Object.keys(dto.values).filter((k) => !keys.has(k));
    if (bad.length) throw new BadRequestException(`Không có trường ${bad.join(', ')}.`);
    await this.prisma.$transaction(Object.entries(dto.values).map(([key, value]) => {
      const v = String(value ?? '').trim().slice(0, 500);
      return v ? this.prisma.legalFillValue.upsert({ where: { projectCode_key: { projectCode: project, key } }, create: { projectCode: project, key, value: v }, update: { value: v } })
        : this.prisma.legalFillValue.deleteMany({ where: { projectCode: project, key } });
    }));
    return this.fillValues(project);
  }

  /** «Soạn từ mẫu»: a draft for a paper of a step, addressed to the step's authority, filled from a template when one is chosen. */
  @Post()
  @Need('pm.legal')
  async create(@Param('project') project: string, @Body(body(NewDraft)) dto: NewDraft, @Req() req: AuthedRequest) {
    const item = dto.itemId ? await this.prisma.legalPlanItem.findFirst({ where: { id: dto.itemId, step: { projectCode: project } }, include: { step: true } }) : null;
    if (dto.itemId && !item) throw new NotFoundException('Không tìm thấy hồ sơ cần soạn.');
    const tpl = dto.templateId ? await this.prisma.legalDocTemplate.findUnique({ where: { id: dto.templateId } }) : null;
    if (dto.templateId && !tpl) throw new NotFoundException('Không tìm thấy mẫu văn bản.');
    if (tpl?.perHousehold) throw new BadRequestException('Mẫu cho từng hộ cần dữ liệu hộ dân, chưa soạn được ở đây.');
    if (!item && !tpl && !dto.subject) throw new BadRequestException('Nhập trích yếu.');
    const filled = tpl ? await this.fromTemplate(project, tpl, item?.stepId ?? null, item?.name ?? null) : null;
    const d = await this.prisma.legalPlanDraft.create({
      data: {
        projectCode: project, stepId: item?.stepId ?? null, itemId: item?.id ?? null, templateId: tpl?.id ?? null, kind: dto.kind ?? tpl?.kind ?? item?.docKind ?? 'CONG_VAN', subject: dto.subject ?? filled?.subject ?? item!.name,
        recipients: dto.recipients ?? filled?.recipients ?? (item?.step.agency ? [item.step.agency] : []), bases: dto.bases ?? filled?.bases ?? [], body: dto.body ?? filled?.body ?? '', receivers: dto.receivers ?? filled?.receivers ?? ['Như trên;', 'Lưu: VT, BQLDA.'],
        number: dto.number ?? filled?.number ?? '', issuer: dto.issuer ?? filled?.issuer ?? '', unit: dto.unit ?? filled?.unit ?? '', place: dto.place ?? '', dateText: dto.dateText ?? '', authority: dto.authority ?? filled?.authority ?? '',
        signerTitle: dto.signerTitle ?? (filled?.signerTitle || 'TỔNG GIÁM ĐỐC'), createdById: req.auth.sub,
      },
    });
    return { id: d.id };
  }

  /** «Tự điền lại»: the template filled again with today's project and step values; only a draft. */
  @Post(':id/refill')
  @Need('pm.legal')
  async refill(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string) {
    const d = await this.must(project, id);
    if (d.status !== 'DRAFT') throw new ConflictException('Văn bản đã chốt. Bấm «Mở lại để sửa».');
    const tpl = d.templateId ? await this.prisma.legalDocTemplate.findUnique({ where: { id: d.templateId } }) : null;
    if (!tpl) throw new BadRequestException('Dự thảo này không soạn từ mẫu.');
    const item = d.itemId ? await this.prisma.legalPlanItem.findUnique({ where: { id: d.itemId }, select: { name: true } }) : null;
    const f = await this.fromTemplate(project, tpl, d.stepId, item?.name ?? null);
    await this.prisma.legalPlanDraft.update({ where: { id }, data: { ...f, signerTitle: f.signerTitle || d.signerTitle, version: { increment: 1 } } });
    return { ok: true };
  }

  /** «Tải Word»: the draft in the Decree 30/2020 layout. */
  @Get(':id/docx')
  @UseGuards(AccessTokenGuard)
  async docx(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const d = await this.must(project, id);
    const kind = DOC_KINDS[d.kind] ?? d.kind;
    const blocks: DocxBlock[] = [
      { kind: 'table', borders: false, widths: [5, 6], rows: [
        [d.issuer.toUpperCase(), 'CỘNG HOÀ XÃ HỘI CHỦ NGHĨA VIỆT NAM'],
        [d.unit.toUpperCase(), 'Độc lập - Tự do - Hạnh phúc'],
        [`Số: ${d.number || '…'}`, `${d.place || '…'}, ${d.dateText || 'ngày … tháng … năm …'}`],
      ] },
      ...(d.kind === 'CONG_VAN' ? [{ kind: 'p' as const, text: `V/v ${d.subject}`, italic: true, align: 'left' as const, indent: false }]
        : [{ kind: 'p' as const, text: kind.toUpperCase(), bold: true, align: 'center' as const }, { kind: 'p' as const, text: d.subject, bold: true, align: 'center' as const }]),
      ...(d.authority ? [{ kind: 'p' as const, text: d.authority.toUpperCase(), bold: true, align: 'center' as const }] : []),
      ...d.bases.map((b) => ({ kind: 'p' as const, text: b, italic: true })),
      ...(d.recipients.length ? [{ kind: 'p' as const, text: `Kính gửi: ${d.recipients.length === 1 ? d.recipients[0] : d.recipients.map((r) => `\n- ${r}`).join('')}`, align: 'center' as const }] : []),
      ...d.body.split('\n').map((t) => ({ kind: 'p' as const, text: t })),
      { kind: 'table', borders: false, widths: [5, 6], rows: [[`Nơi nhận:\n${d.receivers.map((r) => `- ${r}`).join('\n')}`, d.signerTitle.toUpperCase()]] },
    ];
    sendDocx(res, d.subject || 'Du-thao', writeDocx({ blocks }));
  }

  private async projectDefaults(project: string): Promise<Record<string, string>> {
    const p = await this.prisma.project.findUnique({ where: { code: project }, select: { name: true, displayName: true, location: true, investor: { select: { name: true } } } });
    if (!p) return {};
    return { du_an: p.displayName ?? p.name, chu_dau_tu: p.investor?.name ?? '', dia_diem: p.location ?? '' };
  }

  private async fromTemplate(project: string, tpl: Prisma.LegalDocTemplateGetPayload<object>, stepId: string | null, itemName: string | null) {
    const [fields, saved, defaults, step] = await Promise.all([
      this.prisma.legalDocField.findMany({ select: { key: true, label: true } }),
      this.prisma.legalFillValue.findMany({ where: { projectCode: project } }),
      this.projectDefaults(project),
      stepId ? this.prisma.legalPlanStep.findUnique({ where: { id: stepId }, select: { name: true, agency: true, planEnd: true, procedureCode: true } }) : null,
    ]);
    const procedure = step?.procedureCode ?? tpl.procedureCode;
    const proc = procedure ? await this.prisma.legalProcedure.findUnique({ where: { code: procedure }, select: { name: true, authority: true } }) : null;
    const values: Record<string, string> = {
      ...defaults, ...Object.fromEntries(saved.map((v) => [v.key, v.value])),
      nam: String(new Date().getFullYear()), buoc: step?.name ?? '', thu_tuc: proc?.name ?? step?.name ?? '', co_quan_nhan: step?.agency || proc?.authority || '', noi_dung: itemName ?? '', han_ket_qua: step?.planEnd ? day(step.planEnd)!.split('-').reverse().join('/') : '',
    };
    return render(tpl, values, Object.fromEntries(fields.map((f) => [f.key, f.label])));
  }

  @Patch(':id')
  @Need('pm.legal')
  async update(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Body(body(DraftFields)) dto: DraftFields) {
    const d = await this.must(project, id);
    if (d.status !== 'DRAFT') throw new ConflictException('Văn bản đã chốt. Bấm «Mở lại để sửa».');
    await this.prisma.legalPlanDraft.update({ where: { id }, data: { ...dto, version: { increment: 1 } } });
    return { ok: true };
  }

  @Post(':id/finalize')
  @Need('pm.legal')
  async finalize(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string) {
    const d = await this.must(project, id);
    if (d.status !== 'DRAFT') throw new ConflictException('Văn bản đã chốt.');
    await this.prisma.legalPlanDraft.update({ where: { id }, data: { status: 'FINAL', finalizedAt: new Date() } });
    return { status: 'FINAL', blanks: blanks(d.subject, d.body, d.recipients, d.bases, d.receivers, d.number, d.dateText) };
  }

  @Post(':id/reopen')
  @Need('pm.legal')
  async reopen(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Query('reason') reason?: string) {
    const d = await this.must(project, id);
    if (d.status !== 'FINAL') throw new ConflictException('Văn bản chưa chốt.');
    if (!reason?.trim()) throw new BadRequestException('Ghi lý do mở lại.');
    await this.prisma.legalPlanDraft.update({ where: { id }, data: { status: 'DRAFT', finalizedAt: null } });
    return { status: 'DRAFT' };
  }

  @Delete(':id')
  @Need('pm.legal')
  async remove(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Query('reason') reason?: string) {
    const d = await this.must(project, id);
    if (d.status !== 'DRAFT') throw new ConflictException('Văn bản đã chốt, không xoá được.');
    if (!reason?.trim()) throw new BadRequestException('Ghi lý do xoá dự thảo.');
    await this.prisma.legalPlanDraft.delete({ where: { id } });
    return { ok: true };
  }

  private async must(project: string, id: string) {
    const d = await this.prisma.legalPlanDraft.findFirst({ where: { id, projectCode: project } });
    if (!d) throw new NotFoundException('Không tìm thấy dự thảo.');
    return d;
  }
}
