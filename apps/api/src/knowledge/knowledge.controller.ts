import { BadRequestException, Body, Controller, Get, Inject, NotFoundException, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, fold, searchText, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { listParam, paged, pageArgs, searchWhere, type ListQuery } from '../common/list';
import type { Prisma } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';

export const FORM_KINDS: Record<string, string> = {
  BAO_CAO_THAM_DINH: 'Báo cáo, văn bản kết quả thẩm định', BAO_CAO_THAM_TRA: 'Báo cáo kết quả thẩm tra', TO_TRINH: 'Tờ trình', QUYET_DINH_PHE_DUYET: 'Quyết định phê duyệt',
  DON_DE_NGHI: 'Đơn, hồ sơ đề nghị', THONG_BAO: 'Thông báo', HOP_DONG_MAU: 'Hợp đồng mẫu', QUYET_TOAN: 'Mẫu quyết toán', KHAC: 'Khác',
};
const SOURCES = ['RFP', 'LEGAL', 'HANDBOOK'] as const;
type Source = (typeof SOURCES)[number];
export const SOURCE_LABEL: Record<Source, string> = { RFP: 'Mẫu hồ sơ yêu cầu', LEGAL: 'Mẫu theo văn bản pháp luật', HANDBOOK: 'Biểu mẫu Sổ tay Cát Tường' };
const LEVELS = ['BAT_BUOC', 'KHUYEN_NGHI', 'AN_TOAN', 'TOI_UU_CHI_PHI', 'TUY_CHON'];
const ENTRY_KINDS = ['SUPPLIER', 'PACKAGE', 'REFERENCE', 'MATERIAL'] as const;
export const FORM_RULE = 'FORM_TEMPLATE';

class ProposalDto {
  @Transform(trim) @IsString() @Length(3, 300) name!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) shortName?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) formNumber?: string;
  @IsUUID() lawId!: string;
  @IsIn(Object.keys(FORM_KINDS)) kind!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) usageNote?: string;
  @Transform(trim) @IsString() @Length(5, 2000) reason!: string;
}

const validity = (from: string | null, to: string | null, today: string) => (to && to < today ? 'EXPIRED' : from && from > today ? 'NOT_YET' : 'VALID');

/** SCR-CM-23 «Kho mẫu biểu» and SCR-T2-12 «Sổ tay Tiêu chuẩn Cát Tường». */
@Controller()
@UseGuards(AccessTokenGuard)
export class KnowledgeController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService, @Inject(ApprovalsService) private readonly approvals: ApprovalsService) {
    approvals.onApproved(FORM_RULE, async (r) => {
      await this.prisma.formTemplate.updateMany({ where: { requestId: r.id, status: 'PENDING' }, data: { status: 'APPROVED', validFrom: new Date(vnDay(new Date())) } });
    });
  }

  /** The three sources in one list: forms set by law, the handbook's forms and our approved RFP templates. */
  @Get('form-library')
  async forms(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const today = vnDay(new Date());
    const [forms, rfp, pending] = await Promise.all([
      this.prisma.formTemplate.findMany({ where: { status: 'APPROVED' }, orderBy: [{ source: 'asc' }, { code: 'asc' }] }),
      this.prisma.rfpTemplate.findMany({ where: { status: 'APPROVED' }, orderBy: { code: 'asc' } }),
      this.prisma.formTemplate.findMany({ where: { status: 'PENDING' }, select: { code: true, name: true, requestId: true, createdAt: true }, orderBy: { createdAt: 'desc' } }),
    ]);
    const all = [
      ...forms.map((f) => ({
        code: f.code, source: f.source as Source, name: f.name, shortName: f.shortName, formNumber: f.formNumber, kind: f.kind, kindLabel: FORM_KINDS[f.kind] ?? f.kind,
        issuingCode: f.issuingCode, issuingTitle: f.issuingTitle, validFrom: day(f.validFrom), validTo: day(f.validTo), version: null as string | null,
        tasks: f.tasks as { code: string; name: string }[], usable: f.usable, usageNote: f.usageNote, pages: f.pages, link: f.source === 'HANDBOOK' ? `/tieu-chuan-cat-tuong?bieu-mau=${f.formNumber}` : null,
      })),
      ...rfp.map((t) => ({
        code: t.code, source: 'RFP' as Source, name: t.name, shortName: '', formNumber: t.form, kind: 'KHAC', kindLabel: 'Hồ sơ yêu cầu', issuingCode: '', issuingTitle: '',
        validFrom: day(t.validFrom), validTo: day(t.validTo), version: `Phiên bản ${t.version}`, tasks: [], usable: true, usageNote: '', pages: '', link: `/mau-hsyc?id=${t.id}`,
      })),
    ].map((x) => ({ ...x, validity: !x.usable ? 'EXPIRED' : validity(x.validFrom, x.validTo, today) }));
    const sources = listParam(q.source, SOURCES);
    const withExpired = q.expired === 'true';
    const needle = q.q?.trim() ? fold(q.q.trim()) : null;
    const rows = all.filter((x) => (!sources || sources.includes(x.source)) && (withExpired || x.validity !== 'EXPIRED')
      && (!q.task || x.tasks.some((t) => t.code === q.task)) && (!q.kind || x.kind === q.kind)
      && (!needle || fold([x.code, x.name, x.shortName, x.formNumber, x.issuingCode, x.issuingTitle].join(' ')).includes(needle)));
    const page = Math.max(0, Number(q.page) || 0), size = Math.min(100, Math.max(1, Number(q.size) || 20));
    return {
      total: rows.length, items: rows.slice(page * size, page * size + size),
      sources: SOURCES.map((s) => ({ value: s, label: SOURCE_LABEL[s], count: all.filter((x) => x.source === s && (withExpired || x.validity !== 'EXPIRED')).length })),
      hiddenExpired: withExpired ? 0 : all.filter((x) => x.validity === 'EXPIRED').length,
      tasks: [...new Map(all.flatMap((x) => x.tasks).map((t) => [t.code, t])).values()].sort((a, b) => a.code.localeCompare(b.code)),
      kinds: FORM_KINDS, pending: can(req.auth, 'pm.legal') ? pending : [], canPropose: can(req.auth, 'pm.legal'),
    };
  }

  @Get('form-library/:code')
  async form(@Param('code') code: string) {
    const f = await this.prisma.formTemplate.findUnique({ where: { code } });
    if (!f) throw new NotFoundException('Không tìm thấy mẫu.');
    return { ...f, validFrom: day(f.validFrom), validTo: day(f.validTo), kindLabel: FORM_KINDS[f.kind] ?? f.kind, sourceLabel: SOURCE_LABEL[f.source as Source] };
  }

  /** «Đề nghị thêm mẫu pháp lý»: a draft that reaches the library only once FORM_TEMPLATE is approved. */
  @Post('form-library/proposals')
  @Need('pm.legal')
  async propose(@Body(body(ProposalDto)) dto: ProposalDto, @Req() req: AuthedRequest) {
    const law = await this.prisma.lawDocument.findUnique({ where: { id: dto.lawId }, select: { number: true, title: true, verifiedAt: true } });
    if (!law?.verifiedAt) throw new BadRequestException('Chọn văn bản pháp luật đã kiểm tra trong danh mục.');
    const n = (await this.prisma.formTemplate.count({ where: { code: { startsWith: 'BMAU-DN-' } } })) + 1;
    const code = `BMAU-DN-${String(n).padStart(4, '0')}`;
    const f = await this.prisma.formTemplate.create({
      data: { code, source: 'LEGAL', name: dto.name, shortName: dto.shortName ?? '', formNumber: dto.formNumber ?? '', kind: dto.kind, issuingCode: law.number, issuingTitle: law.title,
        usageNote: dto.usageNote ?? '', reason: dto.reason, status: 'PENDING', createdById: req.auth.sub, search: searchText(code, dto.name, dto.formNumber, law.number) },
    });
    const r = await this.approvals.submit({ ruleCode: FORM_RULE, docRef: code, title: `Đề nghị thêm mẫu pháp lý: ${dto.name}`, amount: 0, link: '/mau-bieu', createdById: req.auth.sub });
    await this.prisma.formTemplate.update({ where: { id: f.id }, data: { requestId: r.id } });
    return { code, requestId: r.id };
  }

  /** The handbook's cover facts and its table of contents. */
  @Get('handbook')
  async handbook() {
    const doc = await this.prisma.stdDocument.findFirst({ orderBy: { issuedOn: 'desc' } });
    if (!doc) return { document: null, sections: [], counts: null };
    const [sections, counts] = await Promise.all([
      this.prisma.stdSection.findMany({ where: { documentCode: doc.code }, orderBy: { sortOrder: 'asc' }, select: { id: true, code: true, kind: true, parentId: true, title: true, pageFrom: true, _count: { select: { requirements: true } } } }),
      Promise.all([this.prisma.stdRequirement.count(), this.prisma.stdChecklistItem.count(), this.prisma.stdFigure.count(), this.prisma.stdEntry.groupBy({ by: ['kind'], _count: true })]),
    ]);
    const [requirements, checklist, figures, entries] = counts;
    return {
      document: { ...doc, issuedOn: day(doc.issuedOn), validFrom: day(doc.validFrom) },
      sections: sections.map(({ _count, ...s }) => ({ ...s, requirements: _count.requirements })),
      counts: { sections: sections.length, requirements, checklist, figures, entries: Object.fromEntries(entries.map((e) => [e.kind, e._count])) },
    };
  }

  @Get('handbook/sections/:code')
  async section(@Param('code') code: string) {
    const s = await this.prisma.stdSection.findFirst({ where: { code }, include: { requirements: { orderBy: [{ pageFrom: 'asc' }, { lineNo: 'asc' }] }, checklist: { orderBy: { itemNo: 'asc' } }, figures: { orderBy: { sortOrder: 'asc' } }, entries: { orderBy: [{ kind: 'asc' }, { itemNo: 'asc' }] } } });
    if (!s) throw new NotFoundException('Mục này không có trong Sổ tay đang hiệu lực.');
    const [children, parent] = await Promise.all([
      this.prisma.stdSection.findMany({ where: { parentId: s.id }, orderBy: { sortOrder: 'asc' }, select: { code: true, title: true } }),
      s.parentId ? this.prisma.stdSection.findUnique({ where: { id: s.parentId }, select: { code: true, title: true } }) : null,
    ]);
    return { ...s, requirements: s.requirements.map(({ search: _, ...r }) => r), entries: s.entries.map(({ search: _, ...e }) => e), children, parent, citation: `CT-DS-2026-V01, mục ${s.code}, trang ${s.pageFrom === s.pageTo ? s.pageFrom : `${s.pageFrom}–${s.pageTo}`}` };
  }

  /** «Tìm chỉ tiêu»: requirements across the handbook, accents forgiven, with their section. */
  @Get('handbook/requirements')
  async requirements(@Query() q: ListQuery) {
    const levels = listParam(q.level, LEVELS);
    const where: Prisma.StdRequirementWhereInput = { ...searchWhere(q.q), ...(levels && { level: { in: levels } }), ...(q.ref && { refCodes: { has: q.ref } }) };
    return paged(
      this.prisma.stdRequirement.findMany({ where, include: { section: { select: { code: true, title: true } } }, omit: { search: true }, ...pageArgs(q, ['pageFrom', 'code'], 'pageFrom:asc', 'lineNo') }),
      this.prisma.stdRequirement.count({ where }),
    );
  }

  /** Bảng kiểm tra tuân thủ Sổ tay (BM-02): every checklist line by chapter. */
  @Get('handbook/checklist')
  async checklist(@Query() q: ListQuery) {
    const where: Prisma.StdChecklistItemWhereInput = { ...(q.chapter && { chapter: { in: q.chapter.split(',') } }), ...(q.q?.trim() && { content: { contains: q.q.trim(), mode: 'insensitive' } }) };
    const [page, chapters] = await Promise.all([
      paged(this.prisma.stdChecklistItem.findMany({ where, include: { section: { select: { code: true, title: true } } }, ...pageArgs(q, ['chapter', 'itemNo'], 'chapter:asc', 'itemNo') }), this.prisma.stdChecklistItem.count({ where })),
      this.prisma.stdChecklistItem.groupBy({ by: ['chapter'], _count: true, orderBy: { chapter: 'asc' } }),
    ]);
    return { ...page, chapters: chapters.map((c) => ({ value: c.chapter, count: c._count })) };
  }

  @Get('handbook/entries')
  async entries(@Query() q: ListQuery) {
    const kinds = listParam(q.kind, ENTRY_KINDS);
    const where: Prisma.StdEntryWhereInput = { ...searchWhere(q.q), ...(kinds && { kind: { in: kinds } }) };
    return paged(this.prisma.stdEntry.findMany({ where, omit: { search: true }, include: { section: { select: { code: true } } }, ...pageArgs(q, ['code', 'name'], 'code:asc') }), this.prisma.stdEntry.count({ where }));
  }

}
