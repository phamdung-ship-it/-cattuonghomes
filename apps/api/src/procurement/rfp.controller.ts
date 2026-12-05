import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines as multiline, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsObject, IsOptional, IsString, IsUUID, Length, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import type { AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError, paged, pageArgs, searchWhere, type ListQuery } from '../common/list';
import { approveInto, assertEditable, catchUp, sendRecord, withdrawRecord } from '../common/record-flow';
import { packagePrices } from '../cost/control';
import type { CriterionGroup, Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { PACKAGE_TYPES, SELECTION_METHODS } from './catalog';

export const TEMPLATE_RULE = 'RFP_TEMPLATE';
export const RFP_RULE = 'RFP';
const GROUPS: CriterionGroup[] = ['ELIGIBILITY', 'CAPABILITY', 'PRICE'];
/** Fields the composer fills from the package itself; the price ones are masked for whoever may not see prices (BR-412). */
const AUTO: Record<string, string> = { ten_goi: 'Tên gói', ma_goi: 'Mã gói', gia_goi: 'Giá gói thầu', hinh_thuc: 'Hình thức lựa chọn', ben_moi_thau: 'Bên mời thầu', han_nop: 'Hạn nộp HSĐX' };
const PRICE_FIELDS = new Set(['gia_goi']);

class CriterionDto {
  @Transform(trim) @IsString() @Length(1, 20) code!: string;
  @IsIn(GROUPS) group!: CriterionGroup;
  @Transform(trim) @IsString() @Length(1, 1000) content!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) method?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) threshold?: string;
  // free text: where the evaluator looks for the evidence, in words.
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) defaultSource?: string;
}
class FieldDto {
  @Transform(trim) @IsString() @Length(1, 40) key!: string;
  @Transform(trim) @IsString() @Length(1, 200) label!: string;
  // free text: where the value comes from, in words.
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) source?: string;
  @IsOptional() @IsBoolean() required?: boolean;
}
class TemplateFields {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 40) code?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 300) name?: string;
  @IsOptional() @IsIn(Object.keys(PACKAGE_TYPES)) packageType?: string;
  @IsOptional() @IsIn(Object.keys(SELECTION_METHODS)) selectionMethod?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) form?: string;
  @IsOptional() @IsInt() @Min(1) version?: number;
  @IsOptional() @IsDateString({ strict: true }) validFrom?: string | null;
  @IsOptional() @IsDateString({ strict: true }) validTo?: string | null;
  @IsOptional() @IsString() @Length(0, 200000) body?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => CriterionDto) criteria?: CriterionDto[];
  @IsOptional() @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => FieldDto) fields?: FieldDto[];
}

class DocDto {
  @Transform(trim) @IsString() @Length(1, 20) code!: string;
  @Transform(trim) @IsString() @Length(1, 300) name!: string;
  @IsBoolean() required!: boolean;
}
class InviteeDto {
  @Transform(trim) @IsString() @Length(1, 300) bidder!: string;
  @IsOptional() @IsString() @Length(0, 20) taxCode?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 120) letterRef?: string;
}
class RfpFields {
  @IsOptional() @IsUUID() templateId?: string;
  @IsOptional() @IsIn(Object.keys(SELECTION_METHODS)) selectionMethod?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) inviter?: string;
  @IsOptional() @IsObject() values?: Record<string, string>;
  @IsOptional() @IsArray() @ArrayMaxSize(60) @ValidateNested({ each: true }) @Type(() => DocDto) documents?: DocDto[];
  @IsOptional() @IsArray() @ArrayMaxSize(60) @ValidateNested({ each: true }) @Type(() => InviteeDto) invitees?: InviteeDto[];
}
class IssueDto {
  @IsDateString({ strict: true }) issuedOn!: string;
  @IsDateString() deadline!: string;
}

/** MN-56 «Mẫu HSYC» (SCR-T4-03a) and the HSYC composer of one package (SCR-T4-03b). */
@Controller('procurement')
export class RfpController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
  ) {
    approveInto(approvals, TEMPLATE_RULE, 'rfpTemplateId', () => this.prisma.rfpTemplate as never);
    approveInto(approvals, RFP_RULE, 'rfpId', () => this.prisma.rfp as never);
  }

  @Get('templates')
  @Need('pm.contracts.view')
  async templates(@Query() q: ListQuery) {
    const where: Prisma.RfpTemplateWhereInput = { ...(q.q?.trim() && { OR: [{ code: { contains: q.q.trim(), mode: 'insensitive' } }, { name: { contains: q.q.trim(), mode: 'insensitive' } }] }), ...(q.approved === 'true' && { status: 'APPROVED' }), ...(q.packageType && { packageType: q.packageType }) };
    const page = await paged(this.prisma.rfpTemplate.findMany({ where, include: { _count: { select: { criteria: true } } }, ...pageArgs(q, ['code', 'name', 'validFrom?'], 'code:asc') }), this.prisma.rfpTemplate.count({ where }));
    const items = await catchUp(this.prisma, this.prisma.rfpTemplate as never, page.items);
    return { ...page, items: items.map((t) => ({ ...this.templateView(t), criteria: t._count.criteria })) };
  }

  @Get('templates/:id')
  @Need('pm.contracts.view')
  async template(@Param('id', ParseUUIDPipe) id: string) {
    const t = await this.prisma.rfpTemplate.findUnique({ where: { id }, include: { criteria: { orderBy: { sortOrder: 'asc' } }, fields: true } });
    if (!t) throw new NotFoundException('Không tìm thấy mẫu HSYC.');
    const [row] = await catchUp(this.prisma, this.prisma.rfpTemplate as never, [t]);
    return { ...this.templateView({ ...t, status: row!.status }), body: t.body, criteria: t.criteria, fields: t.fields };
  }

  @Post('templates')
  @Need('pm.contracts')
  async createTemplate(@Body(body(TemplateFields)) dto: TemplateFields, @Req() req: AuthedRequest) {
    if (!dto.code || !dto.name || !dto.packageType || !dto.selectionMethod) throw new BadRequestException('Cần mã, tên, loại gói và hình thức lựa chọn.');
    this.checkTemplate(dto);
    return this.prisma.rfpTemplate.create({ data: { ...this.templateData(dto), code: dto.code, name: dto.name, packageType: dto.packageType, selectionMethod: dto.selectionMethod, createdById: req.auth.sub, criteria: { create: this.criteria(dto.criteria ?? []) }, fields: { create: this.fields(dto.fields ?? []) } } })
      .catch((e) => friendlyWriteError(e, { unique: 'Mã mẫu đã có.' }));
  }

  @Patch('templates/:id')
  @Need('pm.contracts')
  async updateTemplate(@Param('id', ParseUUIDPipe) id: string, @Body(body(TemplateFields)) dto: TemplateFields) {
    assertEditable(await this.findTemplate(id));
    this.checkTemplate(dto);
    return this.prisma.$transaction(async (tx) => {
      if (dto.criteria) await tx.rfpCriterion.deleteMany({ where: { templateId: id } });
      if (dto.fields) await tx.rfpField.deleteMany({ where: { templateId: id } });
      return tx.rfpTemplate.update({ where: { id }, data: { ...this.templateData(dto), ...(dto.code && { code: dto.code }), ...(dto.name && { name: dto.name }), ...(dto.packageType && { packageType: dto.packageType }), ...(dto.selectionMethod && { selectionMethod: dto.selectionMethod }), ...(dto.criteria && { criteria: { create: this.criteria(dto.criteria) } }), ...(dto.fields && { fields: { create: this.fields(dto.fields) } }) } });
    }).catch((e) => friendlyWriteError(e, { unique: 'Mã mẫu đã có.' }));
  }

  @Delete('templates/:id')
  @Need('pm.contracts')
  async removeTemplate(@Param('id', ParseUUIDPipe) id: string) {
    assertEditable(await this.findTemplate(id));
    if (await this.prisma.rfp.count({ where: { templateId: id } })) throw new ConflictException('Mẫu đã dùng cho hồ sơ yêu cầu; đặt «Hiệu lực đến» thay vì xoá.');
    await this.prisma.rfpTemplate.delete({ where: { id } });
    return { ok: true };
  }

  @Post('templates/:id/submit')
  @Need('pm.contracts')
  async submitTemplate(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const t = await this.prisma.rfpTemplate.findUniqueOrThrow({ where: { id }, include: { criteria: true } });
    const missing = GROUPS.filter((g) => !t.criteria.some((c) => c.group === g));
    if (missing.length) throw new BadRequestException('Mẫu cần ít nhất một tiêu chí mỗi nhóm: tư cách, năng lực, giá.');
    return sendRecord(this.approvals, this.prisma.rfpTemplate as never, await this.findTemplate(id), {
      ruleCode: TEMPLATE_RULE, docRef: `MAU-HSYC-${t.code}-${t.version}`, title: `Mẫu HSYC ${t.code} · ${t.name}`, amount: 0, link: `/mau-hsyc?id=${t.id}`, createdById: req.auth.sub, payload: { rfpTemplateId: t.id },
    });
  }

  @Post('templates/:id/withdraw')
  @Need('pm.contracts')
  async withdrawTemplate(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    return withdrawRecord(this.approvals, this.prisma.rfpTemplate as never, await this.findTemplate(id), req.auth.sub);
  }

  /** The composer: the template filled for one package, its documents and invitees. */
  @Get('packages/:packageId/rfp')
  @Need('pm.contracts.view')
  async rfp(@Param('packageId', ParseUUIDPipe) packageId: string, @Req() req: AuthedRequest) {
    const r = await this.prisma.rfp.findFirst({ where: { packageId }, orderBy: { createdAt: 'desc' }, include: { template: { include: { criteria: { orderBy: { sortOrder: 'asc' } }, fields: true } }, invitees: true } });
    if (!r) return null;
    const [row] = await catchUp(this.prisma, this.prisma.rfp as never, [r]);
    return { ...(await this.rfpView({ ...r, status: row!.status as never }, can(req.auth, 'pm.payments'))) };
  }

  @Post('packages/:packageId/rfp')
  @Need('pm.contracts')
  async createRfp(@Param('packageId', ParseUUIDPipe) packageId: string, @Body(body(RfpFields)) dto: RfpFields, @Req() req: AuthedRequest) {
    const p = await this.prisma.procPackage.findUnique({ where: { id: packageId } });
    if (!p) throw new NotFoundException('Không tìm thấy gói thầu.');
    if (!dto.templateId) throw new BadRequestException('Chọn mẫu HSYC.');
    const t = await this.prisma.rfpTemplate.findUnique({ where: { id: dto.templateId } });
    if (!t || t.status !== 'APPROVED') throw new BadRequestException('Chỉ dùng mẫu HSYC đã duyệt, còn hiệu lực.');
    if (await this.prisma.rfp.count({ where: { packageId, status: { not: 'REJECTED' } } })) throw new ConflictException('Gói đã có hồ sơ yêu cầu.');
    const r = await this.prisma.rfp.create({
      data: { packageId, templateId: t.id, selectionMethod: dto.selectionMethod ?? p.selectionMethod ?? t.selectionMethod, inviter: dto.inviter ?? '', values: dto.values ?? {}, documents: (dto.documents ?? []) as never, preparedById: req.auth.sub, invitees: { create: (dto.invitees ?? []).map((i) => ({ bidder: i.bidder, taxCode: i.taxCode ?? null, letterRef: i.letterRef ?? '' })) } },
    });
    if (p.status === 'PLANNED') await this.prisma.procPackage.update({ where: { id: packageId }, data: { status: 'SELECTING' } });
    return r;
  }

  @Patch('rfps/:id')
  @Need('pm.contracts')
  async updateRfp(@Param('id', ParseUUIDPipe) id: string, @Body(body(RfpFields)) dto: RfpFields) {
    const r = await this.findRfp(id);
    assertEditable(r);
    return this.prisma.$transaction(async (tx) => {
      if (dto.invitees) await tx.rfpInvitee.deleteMany({ where: { rfpId: id } });
      return tx.rfp.update({ where: { id }, data: {
        ...(dto.selectionMethod && { selectionMethod: dto.selectionMethod }), ...(dto.inviter !== undefined && { inviter: dto.inviter }), ...(dto.values && { values: dto.values }), ...(dto.documents && { documents: dto.documents as never }),
        ...(dto.invitees && { invitees: { create: dto.invitees.map((i) => ({ bidder: i.bidder, taxCode: i.taxCode ?? null, letterRef: i.letterRef ?? '' })) } }),
      } });
    });
  }

  @Post('rfps/:id/submit')
  @Need('pm.contracts')
  async submitRfp(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const r = await this.prisma.rfp.findUniqueOrThrow({ where: { id }, include: { package: true, template: { include: { fields: true } }, invitees: true } });
    const missing = r.template.fields.filter((f) => f.required && !AUTO[f.key] && !(r.values as Record<string, string>)[f.key]?.trim()).map((f) => f.label);
    if (missing.length) throw new BadRequestException(`Còn trường bắt buộc chưa điền: ${missing.join(', ')}.`);
    if (!r.invitees.length) throw new BadRequestException('Thêm nhà thầu được mời.');
    return sendRecord(this.approvals, this.prisma.rfp as never, await this.findRfp(id), {
      ruleCode: RFP_RULE, docRef: `HSYC-${r.package.code}`, title: `Hồ sơ yêu cầu gói ${r.package.code} · ${r.package.name}`, amount: 0, link: `/goi-dang-lua-chon?project=${r.package.projectCode}&goi=${r.packageId}`,
      projectCode: r.package.projectCode, createdById: req.auth.sub, payload: { rfpId: r.id },
    });
  }

  @Post('rfps/:id/withdraw')
  @Need('pm.contracts')
  async withdrawRfp(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    return withdrawRecord(this.approvals, this.prisma.rfp as never, await this.findRfp(id), req.auth.sub);
  }

  /** «Phát hành»: only an approved HSYC, with its deadline after the issue day. */
  @Post('rfps/:id/issue')
  @Need('pm.contracts')
  async issue(@Param('id', ParseUUIDPipe) id: string, @Body(body(IssueDto)) dto: IssueDto) {
    const r = await this.findRfp(id);
    if (r.status !== 'APPROVED') throw new ConflictException('Hồ sơ yêu cầu cần được duyệt trước khi phát hành.');
    if (new Date(dto.deadline) <= new Date(dto.issuedOn)) throw new BadRequestException('Hạn nộp HSĐX phải sau ngày phát hành.');
    await this.prisma.$transaction([
      this.prisma.rfp.update({ where: { id }, data: { status: 'ISSUED', issuedOn: new Date(dto.issuedOn), deadline: new Date(dto.deadline) } }),
      this.prisma.rfpInvitee.updateMany({ where: { rfpId: id, sentOn: null }, data: { sentOn: new Date(dto.issuedOn) } }),
    ]);
    return { ok: true };
  }

  private async findTemplate(id: string) {
    const t = await this.prisma.rfpTemplate.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Không tìm thấy mẫu HSYC.');
    return (await catchUp(this.prisma, this.prisma.rfpTemplate as never, [t]))[0]!;
  }

  private async findRfp(id: string) {
    const r = await this.prisma.rfp.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Không tìm thấy hồ sơ yêu cầu.');
    return (await catchUp(this.prisma, this.prisma.rfp as never, [r]))[0]!;
  }

  private checkTemplate(dto: TemplateFields) {
    if (dto.validFrom && dto.validTo && dto.validTo < dto.validFrom) throw new BadRequestException('«Hiệu lực đến» không được trước «Hiệu lực từ».');
    const codes = (dto.criteria ?? []).map((c) => c.code);
    if (new Set(codes).size !== codes.length) throw new BadRequestException('Mã tiêu chí bị trùng.');
  }

  private templateData(d: TemplateFields) {
    return {
      ...(d.form !== undefined && { form: d.form }), ...(d.version && { version: d.version }), ...(d.body !== undefined && { body: d.body }),
      ...(d.validFrom !== undefined && { validFrom: d.validFrom ? new Date(d.validFrom) : null }), ...(d.validTo !== undefined && { validTo: d.validTo ? new Date(d.validTo) : null }),
    };
  }

  private criteria = (l: CriterionDto[]) => l.map((c, sortOrder) => ({ code: c.code, group: c.group, content: c.content, method: c.method ?? '', threshold: c.threshold ?? '', defaultSource: c.defaultSource ?? '', sortOrder }));
  private fields = (l: FieldDto[]) => l.map((f) => ({ key: f.key, label: f.label, source: f.source ?? '', required: f.required ?? true }));

  private templateView(t: { id: string; code: string; name: string; packageType: string; selectionMethod: string; form: string; version: number; validFrom: Date | null; validTo: Date | null; status: string; requestId: string | null }) {
    return {
      id: t.id, code: t.code, name: t.name, packageType: t.packageType, typeLabel: PACKAGE_TYPES[t.packageType]?.name ?? t.packageType, selectionMethod: t.selectionMethod, methodLabel: SELECTION_METHODS[t.selectionMethod] ?? t.selectionMethod,
      form: t.form, version: t.version, validFrom: day(t.validFrom), validTo: day(t.validTo), status: t.status, requestId: t.requestId,
    };
  }

  /** Placeholders come back as segments, so the screen can make each one a button; masked ones never carry the number. */
  private async rfpView(r: Prisma.RfpGetPayload<{ include: { template: { include: { criteria: true; fields: true } }; invitees: true } }>, seesPrice: boolean) {
    const p = await this.prisma.procPackage.findUniqueOrThrow({ where: { id: r.packageId } });
    const price = (await packagePrices(this.prisma, p.projectCode)).find((x) => x.id === p.id)?.control ?? null;
    const auto: Record<string, string> = { ten_goi: p.name, ma_goi: p.code, gia_goi: price === null ? '' : price.toLocaleString('vi-VN'), hinh_thuc: SELECTION_METHODS[r.selectionMethod] ?? r.selectionMethod, ben_moi_thau: r.inviter, han_nop: r.deadline ? r.deadline.toISOString() : '' };
    const values = r.values as Record<string, string>;
    const segments = r.template.body.split(/(\{\{[a-z0-9_]+\}\})/i).filter(Boolean).map((part) => {
      const key = /^\{\{([a-z0-9_]+)\}\}$/i.exec(part)?.[1];
      if (!key) return { text: part };
      const masked = PRICE_FIELDS.has(key) && !seesPrice;
      return { key, label: r.template.fields.find((f) => f.key === key)?.label ?? AUTO[key] ?? key, value: masked ? null : (values[key] ?? auto[key] ?? ''), masked, auto: !!AUTO[key] };
    });
    return {
      id: r.id, packageId: r.packageId, template: { id: r.template.id, code: r.template.code, name: r.template.name }, selectionMethod: r.selectionMethod, inviter: r.inviter, values, documents: r.documents,
      issuedOn: day(r.issuedOn), deadline: r.deadline, status: r.status, requestId: r.requestId, criteria: r.template.criteria, fields: r.template.fields, invitees: r.invitees.map((i) => ({ ...i, sentOn: day(i.sentOn) })), segments,
    };
  }
}
