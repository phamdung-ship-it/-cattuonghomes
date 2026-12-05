import { Body, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, Length, Matches } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard } from '../auth/auth.guard';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { day } from './schedule.service';

/** A fixed list so the papers can be filtered and counted; «Đã có» is a paper on file that no procedure step waits for. */
export const LEGAL_DOC_STATUS = ['Chưa làm', 'Đang làm', 'Đã xong', 'Đã có'] as const;

class LegalDocFields {
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Ngày theo dạng năm-tháng-ngày.' }) issuedOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) dateText?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) number?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 500) title?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) issuer?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
  @IsOptional() @IsIn(LEGAL_DOC_STATUS, { message: `Tình trạng là một trong: ${LEGAL_DOC_STATUS.join(', ')}.` }) status?: string;
}
class CreateLegalDoc extends LegalDocFields {
  @Transform(trim) @IsString() @Length(1, 500) declare title: string;
}

// The note lives in extra under the Excel template's header, so a re-download gives it back.
const NOTE = 'Ghi chú';
const noteOf = (extra: unknown) => String((extra as Record<string, unknown> | null)?.[NOTE] ?? '');

const date = (v: string | null | undefined) => (v === undefined ? undefined : v ? new Date(v) : null);

/** PL-09: the project's legal papers in date order; papers read from the inbox land here on their own. */
@Controller('projects/:project/legal-documents')
export class LegalDocumentsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @UseGuards(AccessTokenGuard)
  async list(@Param('project') project: string) {
    const rows = await this.prisma.legalDocument.findMany({ where: { projectCode: project }, orderBy: [{ issuedOn: { sort: 'asc', nulls: 'last' } }, { sortOrder: 'asc' }] });
    const files = new Map((await this.prisma.storedFile.findMany({ where: { documentId: { in: rows.flatMap((r) => (r.documentId ? [r.documentId] : [])) }, latest: true, deletedAt: null }, select: { documentId: true, id: true, name: true } })).map((f) => [f.documentId, f]));
    return rows.map((r) => ({ id: r.id, issuedOn: day(r.issuedOn), dateText: r.dateText, number: r.number, title: r.title, issuer: r.issuer, status: r.status, note: noteOf(r.extra), file: r.documentId ? files.get(r.documentId) ?? null : null }));
  }

  /** Issuers already written on any project, most used first, offered while typing so one body is spelled one way. */
  @Get('issuers')
  @UseGuards(AccessTokenGuard)
  async issuers() {
    const rows = await this.prisma.legalDocument.groupBy({ by: ['issuer'], where: { issuer: { not: '' } }, _count: { _all: true } });
    return rows.sort((a, b) => b._count._all - a._count._all).map((r) => r.issuer);
  }

  /**
   * The head of «Pháp lý, văn bản»: the project contract's term, the performance bond, the 1/500 plan and land
   * allocation, read from the papers on file; then the investment total by cost item and the site clearance figures.
   */
  @Get('summary')
  @UseGuards(AccessTokenGuard)
  async summary(@Param('project') project: string) {
    const p = await this.prisma.project.findUnique({ where: { code: project }, select: { endsOn: true, t1On: true, months: true, costBreakdown: true, clearance: true } });
    if (!p) throw new NotFoundException('Không tìm thấy dự án.');
    const [docs, area] = await Promise.all([
      this.prisma.legalDocument.findMany({ where: { projectCode: project }, orderBy: [{ issuedOn: { sort: 'desc', nulls: 'last' } }, { sortOrder: 'desc' }] }),
      this.prisma.landUse.aggregate({ where: { projectCode: project }, _sum: { landArea: true } }),
    ]);
    const find = (re: RegExp) => {
      const d = docs.find((x) => re.test(x.title));
      return d ? { title: d.title, number: d.number, issuedOn: day(d.issuedOn), dateText: d.dateText, status: d.status } : null;
    };
    // Without the contract's own end date, the plan's last month stands for it.
    const planEnd = p.t1On && p.months ? new Date(Date.UTC(p.t1On.getUTCFullYear(), p.t1On.getUTCMonth() + p.months, 0)) : null;
    return {
      contractEnd: day(p.endsOn ?? planEnd), months: p.months,
      bond: find(/bảo lãnh/i),
      plan: { area: area._sum.landArea ? Number(area._sum.landArea) : null, doc: find(/1\/500/) },
      land: find(/giao đất/i),
      costBreakdown: p.costBreakdown, clearance: p.clearance,
    };
  }

  @Post()
  @Need('pm.legal')
  async create(@Param('project') project: string, @Body(body(CreateLegalDoc)) dto: CreateLegalDoc) {
    const { issuedOn, note, ...rest } = dto;
    const row = await this.prisma.legalDocument.create({ data: { ...rest, projectCode: project, issuedOn: date(issuedOn) ?? null, extra: note ? { [NOTE]: note } : {} } });
    return { id: row.id };
  }

  @Patch(':id')
  @Need('pm.legal')
  async update(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Body(body(LegalDocFields)) dto: LegalDocFields) {
    const cur = await this.one(project, id);
    const { issuedOn, note, ...rest } = dto;
    const extra = note === undefined ? undefined : { ...((cur.extra ?? {}) as Record<string, unknown>), [NOTE]: note };
    await this.prisma.legalDocument.update({ where: { id }, data: { ...rest, issuedOn: date(issuedOn), ...(extra && { extra: extra as Prisma.InputJsonValue }) } });
    return { ok: true };
  }

  @Delete(':id')
  @Need('pm.legal')
  async remove(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string) {
    await this.one(project, id);
    await this.prisma.legalDocument.delete({ where: { id } });
    return { ok: true };
  }

  private async one(project: string, id: string) {
    const row = await this.prisma.legalDocument.findUnique({ where: { id } });
    if (!row || row.projectCode !== project) throw new NotFoundException('Không tìm thấy văn bản.');
    return row;
  }
}
