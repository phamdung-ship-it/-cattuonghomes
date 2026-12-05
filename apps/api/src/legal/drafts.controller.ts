import { Body, ConflictException, Controller, Delete, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { sendDocx, textBlocks, writeDocx } from '../common/docx';
import { can } from '@home/auth';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsObject, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import type { ContractDraft, ContractTemplate, Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { nextCode } from '../sale/common';
import { PLACEHOLDERS, render } from '../sale/deal';
import { CONTRACT_PLACEHOLDERS, GROUPS, KINDS, type Group } from './common';
import { assertCanDraw, TEMPLATE_FORMS } from './templates.controller';

class DraftDto {
  @IsUUID() templateId!: string;
  @Transform(trim) @IsString() @Length(3, 300) title!: string;
  @IsObject() values!: Record<string, string>;
}

class EditDto {
  @IsOptional() @Transform(trim) @IsString() @Length(3, 300) title?: string;
  @IsOptional() @IsObject() values?: Record<string, string>;
}

class SentDto {
  @IsUUID() reviewId!: string;
}

const LABELS = new Map([...PLACEHOLDERS, ...CONTRACT_PLACEHOLDERS]);

/** The fields a template asks for, in the order they first appear. */
export function fieldsOf(templateBody: string): { key: string; label: string }[] {
  const keys = [...new Set([...templateBody.matchAll(/\{\{\s*([a-z_]+)\s*\}\}/g)].map((m) => m[1]))];
  return keys.map((key) => ({ key, label: LABELS.get(key) ?? key.replace(/_/g, ' ') }));
}

const clean = (values: Record<string, unknown>) => Object.fromEntries(Object.entries(values).filter(([k, v]) => /^[a-z_]{1,40}$/.test(k) && typeof v === 'string').map(([k, v]) => [k, (v as string).slice(0, 5000)]));

/**
 * Legal spec v3 §3 «Soạn hợp đồng từ mẫu»: pick a template in force, fill its fields, read the contract as it will print,
 * keep it, and send it to Pháp chế for review. Each person sees their own drafts; Pháp chế sees all.
 */
@Controller('legal')
@UseGuards(AccessTokenGuard)
export class LegalDraftsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get('contract-drafts')
  async list(@Req() req: AuthedRequest) {
    const all = can(req.auth, 'legal.view');
    // Pháp chế also sees the templates not yet issued («Cả mẫu chưa soạn được»), as the Khối's screen lists them.
    const states = all ? ['ACTIVE', 'DRAFT', 'IN_APPROVAL'] : ['ACTIVE'];
    const templates = (await this.prisma.contractTemplate.findMany({ where: { status: { in: states } }, orderBy: [{ group: 'asc' }, { kind: 'asc' }, { name: 'asc' }] }))
      .filter((t) => !t.seats.length || req.auth.admin || t.seats.some((s) => req.auth.positions.includes(s)));
    const drafts = await this.prisma.contractDraft.findMany({ where: all ? {} : { createdById: req.auth.sub }, orderBy: { updatedAt: 'desc' }, take: 500 });
    const tpl = await this.prisma.contractTemplate.findMany({ where: { id: { in: [...new Set(drafts.map((d) => d.templateId))] } }, select: { id: true, name: true, group: true } });
    const people = await this.prisma.user.findMany({ where: { id: { in: [...new Set(drafts.map((d) => d.createdById))] } }, select: { id: true, fullName: true } });
    const reviews = await this.prisma.legalReview.findMany({ where: { id: { in: drafts.map((d) => d.reviewId).filter((x): x is string => !!x) } }, select: { id: true, code: true, status: true } });
    return {
      all,
      templates: templates.map((t) => ({ id: t.id, code: t.code, name: t.name, version: t.version, group: t.group, groupLabel: GROUPS[t.group as Group] ?? t.group, kindLabel: KINDS[t.group as Group]?.[t.kind] ?? t.kind, fields: fieldsOf(t.body).length,
        formLabel: TEMPLATE_FORMS[t.form] ?? t.form, ready: t.status === 'ACTIVE', reason: t.status === 'ACTIVE' ? null : t.status === 'DRAFT' ? 'Chưa trình ban hành' : 'Đang chờ duyệt ban hành' })),
      items: drafts.map((d) => {
        const t = tpl.find((x) => x.id === d.templateId);
        const r = reviews.find((x) => x.id === d.reviewId);
        return {
          id: d.id, code: d.code, title: d.title, template: t ? `${t.name} · phiên bản ${d.templateVersion}` : '', updatedAt: d.updatedAt,
          by: people.find((p) => p.id === d.createdById)?.fullName ?? '', mine: d.createdById === req.auth.sub,
          review: r ? { id: r.id, code: r.code, status: r.status } : null,
        };
      }),
    };
  }

  @Get('contract-drafts/template/:id')
  async start(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const t = await this.template(id, req);
    return { template: this.brief(t), fields: fieldsOf(t.body) };
  }

  @Get('contract-drafts/:id')
  async one(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const d = await this.draft(id, req, false);
    const t = await this.prisma.contractTemplate.findUnique({ where: { id: d.templateId } });
    if (!t) throw new NotFoundException('Mẫu của bản soạn không còn.');
    const values = d.values as Record<string, string>;
    const review = d.reviewId ? await this.prisma.legalReview.findUnique({ where: { id: d.reviewId }, select: { id: true, code: true, status: true } }) : null;
    return {
      id: d.id, code: d.code, title: d.title, values, template: this.brief(t), fields: fieldsOf(t.body), text: render(t.body, values),
      review, canEdit: d.createdById === req.auth.sub && !d.reviewId,
    };
  }

  @Post('contract-drafts')
  async create(@Body(body(DraftDto)) dto: DraftDto, @Req() req: AuthedRequest) {
    const t = await this.template(dto.templateId, req);
    const d = await this.prisma.contractDraft.create({
      data: { code: await nextCode(this.prisma.contractDraft, 'SH'), title: dto.title, templateId: t.id, templateVersion: t.version, values: clean(dto.values) as Prisma.InputJsonValue, createdById: req.auth.sub },
    });
    return { id: d.id };
  }

  @Patch('contract-drafts/:id')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(EditDto)) dto: EditDto, @Req() req: AuthedRequest) {
    await this.draft(id, req, true);
    await this.prisma.contractDraft.update({ where: { id }, data: { ...(dto.title && { title: dto.title }), ...(dto.values && { values: clean(dto.values) as Prisma.InputJsonValue }) } });
    return { id };
  }

  @Delete('contract-drafts/:id')
  async remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await this.draft(id, req, true);
    await this.prisma.contractDraft.delete({ where: { id } });
    return { ok: true };
  }

  /** The review itself is opened through POST /legal/reviews (its code, time limit and notice); this only links it. */
  @Post('contract-drafts/:id/review')
  async sent(@Param('id', ParseUUIDPipe) id: string, @Body(body(SentDto)) dto: SentDto, @Req() req: AuthedRequest) {
    await this.draft(id, req, true);
    const r = await this.prisma.legalReview.findUnique({ where: { id: dto.reviewId }, select: { requestedById: true } });
    if (!r || r.requestedById !== req.auth.sub) throw new NotFoundException('Không tìm thấy yêu cầu thẩm định.');
    await this.prisma.contractDraft.update({ where: { id }, data: { reviewId: dto.reviewId } });
    return { ok: true };
  }

  private brief(t: ContractTemplate) {
    return { id: t.id, code: t.code, name: t.name, version: t.version, group: t.group, kind: t.kind, groupLabel: GROUPS[t.group as Group] ?? t.group, kindLabel: KINDS[t.group as Group]?.[t.kind] ?? t.kind };
  }

  private async template(id: string, req: AuthedRequest) {
    const t = await this.prisma.contractTemplate.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Không tìm thấy mẫu.');
    assertCanDraw(t, req.auth.positions, req.auth.admin);
    return t;
  }

  /** `write`: only the author changes a draft, and not once Pháp chế has it. */
  /** «Tải Word»: the filled contract in the HD.01 layout, to keep editing in Word or print. */
  @Get('contract-drafts/:id/docx')
  async docx(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Res() res: Response) {
    const d = await this.draft(id, req, false);
    const t = await this.prisma.contractTemplate.findUnique({ where: { id: d.templateId } });
    if (!t) throw new NotFoundException('Mẫu của bản soạn không còn.');
    sendDocx(res, `${d.code}-${d.title}`, writeDocx({ blocks: textBlocks(render(t.body, d.values as Record<string, string>)) }));
  }

  private async draft(id: string, req: AuthedRequest, write: boolean): Promise<ContractDraft> {
    const d = await this.prisma.contractDraft.findUnique({ where: { id } });
    if (!d || (d.createdById !== req.auth.sub && !can(req.auth, 'legal.view'))) throw new NotFoundException('Không tìm thấy bản soạn.');
    if (write && d.createdById !== req.auth.sub) throw new ForbiddenException('Chỉ người soạn sửa được bản này.');
    if (write && d.reviewId) throw new ConflictException('Bản này đã gửi Pháp chế thẩm định, không sửa được nữa.');
    return d;
  }
}
