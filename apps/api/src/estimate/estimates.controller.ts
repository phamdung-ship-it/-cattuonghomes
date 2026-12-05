import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsNumber, IsOptional, IsString, IsUUID, Length, Min, ValidateNested } from 'class-validator';
import ExcelJS from 'exceljs';
import type { Response } from 'express';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { PrismaService } from '../prisma.service';
import { ESTIMATE_RULE as DETAIL_ESTIMATE_RULE, IN_MATRIX, lastSigner, settle } from './matrix';
import { calculate } from './calculator';
import { compare } from './compare';
import { doneRead, tryOnModel, waitingGroups } from './from-model';
import { loadLibrary, type BookChoice } from './library';

const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

class BooksDto {
  @IsOptional() @IsUUID() norm?: string | null;
  @IsOptional() @IsUUID() vl?: string | null;
  @IsOptional() @IsUUID() nc?: string | null;
  @IsOptional() @IsUUID() m?: string | null;
  @IsOptional() @IsUUID() rate?: string | null;
  @IsOptional() @IsUUID() fallback?: string | null;
}
class LineDto {
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) section?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 40) code?: string;
  @Transform(trim) @IsString() @Length(1, 1000) name!: string;
  // free text: G8 units are many (m3, 100m2, tấn, công…) and come from the norm books.
  @IsOptional() @Transform(trim) @IsString() @Length(0, 20) unit?: string;
  @IsNumber() @Min(0) quantity!: number;
  @IsOptional() @IsNumber() @Min(0) manualVl?: number | null;
  @IsOptional() @IsNumber() @Min(0) manualNc?: number | null;
  @IsOptional() @IsNumber() @Min(0) manualM?: number | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) sourceNote?: string;
  @IsOptional() @IsUUID() baseLineId?: string | null;
  @IsOptional() @IsNumber() coef?: number | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) coefBasis?: string;
}
class NewEstimate {
  @Transform(trim) @IsString() @Length(1, 300) name!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) sourceLabel?: string;
  @IsOptional() @IsUUID() dossierId?: string | null;
  @IsOptional() @IsUUID() ruleSetId?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 20) pricePeriod?: string;
  @IsOptional() @IsString() @Length(0, 20) region?: string;
  // free text: a code of the work_type catalogue, which the loader keeps in step with the Khối.
  @IsOptional() @IsString() @Length(0, 40) workType?: string;
  @IsOptional() @ValidateNested() @Type(() => BooksDto) books?: BooksDto;
  @IsArray() @ArrayMaxSize(5000) @ValidateNested({ each: true }) @Type(() => LineDto) lines!: LineDto[];
}
class FromModelDto {
  @Transform(trim) @IsString() @Length(1, 300) name!: string;
  @IsUUID() readId!: string;
  @IsUUID() ruleSetId!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 20) pricePeriod?: string;
  @IsOptional() @IsString() @Length(0, 20) region?: string;
  // free text: a code of the work_type catalogue, which the loader keeps in step with the Khối.
  @IsOptional() @IsString() @Length(0, 40) workType?: string;
  @IsOptional() @ValidateNested() @Type(() => BooksDto) books?: BooksDto;
}
class FromDwgDto {
  @Transform(trim) @IsString() @Length(1, 300) name!: string;
  @IsUUID() takeoffId!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 20) pricePeriod?: string;
  @IsOptional() @IsString() @Length(0, 20) region?: string;
  // free text: a code of the work_type catalogue, which the loader keeps in step with the Khối.
  @IsOptional() @IsString() @Length(0, 40) workType?: string;
  @IsOptional() @ValidateNested() @Type(() => BooksDto) books?: BooksDto;
}
class EstimateFields {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 300) name?: string;
  @IsOptional() @ValidateNested() @Type(() => BooksDto) books?: BooksDto;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 20) pricePeriod?: string;
  // free text: a code of the work_type catalogue, which the loader keeps in step with the Khối.
  @IsOptional() @IsString() @Length(0, 40) workType?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 2000) note?: string;
}
class NoteDto {
  @IsOptional() @Transform(trim) @IsString() @Length(0, 2000) note?: string;
}

/** SCR-T3-18/19 «Danh sách dự toán», «Chi tiết dự toán» and SCR-T3 «So sánh dự toán». */
@Controller()
export class EstimatesController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService, @Inject(ApprovalsService) private readonly approvals: ApprovalsService) {
    approvals.onApproved(DETAIL_ESTIMATE_RULE, async (r) => {
      await this.prisma.estimate.updateMany({ where: { requestId: r.id, status: 'PENDING' }, data: { status: 'APPROVED', decidedById: await lastSigner(this.prisma, r.id), decidedAt: new Date() } });
    });
  }

  @Get('projects/:project/estimates')
  @UseGuards(AccessTokenGuard)
  async list(@Param('project') project: string, @Req() req: AuthedRequest) {
    await settle(this.prisma, 'estimate', { rejected: 'RETURNED', cancelled: 'DRAFT' });
    const rows = await this.prisma.estimate.findMany({ where: { projectCode: project }, orderBy: [{ code: 'asc' }, { version: 'desc' }], include: { _count: { select: { lines: true } } } });
    const people = await this.names(rows.map((r) => r.createdById));
    const dossierIds = [...new Set(rows.map((r) => r.dossierId).filter((x): x is string => !!x))];
    const dossiers = new Map((await this.prisma.designDossier.findMany({ where: { id: { in: dossierIds } }, select: { id: true, name: true, revs: { orderBy: { seq: 'desc' }, take: 1, select: { label: true } } } })).map((d) => [d.id, { name: d.name, rev: d.revs[0]?.label ?? null }]));
    const prices = can(req.auth, 'pm.estimate', 'pm.estimate.approve', 'pm.estimate.view', 'pm.contracts.view', 'fin.view');
    return {
      items: rows.map((e) => ({ id: e.id, code: e.code, version: e.version, name: e.name, sourceKind: e.sourceKind, sourceLabel: e.sourceLabel, dossier: e.dossierId ? dossiers.get(e.dossierId) ?? null : null, pricePeriod: e.pricePeriod, coveragePct: n(e.coveragePct), waiting: e.waiting, lines: e._count.lines, calcStatus: e.calcStatus, missing: (e.missingPrices as unknown[]).length, totalBeforeTax: prices ? n(e.totalBeforeTax) : undefined, totalAfterTax: prices ? n(e.totalAfterTax) : undefined, status: e.status, by: e.createdById ? people.get(e.createdById) ?? null : null, createdAt: e.createdAt })),
      canCreate: can(req.auth, 'pm.estimate'),
    };
  }

  /** «Lập dự toán mới» from a takeoff file: its lines become the estimate's, grouped by section, then priced on the chosen books. */
  @Post('projects/:project/estimates')
  @Need('pm.estimate')
  async create(@Param('project') project: string, @Body(body(NewEstimate)) dto: NewEstimate, @Req() req: AuthedRequest) {
    if (!dto.lines.length) throw new BadRequestException('Tệp chưa có dòng khối lượng nào.');
    const count = await this.prisma.estimate.count({ where: { projectCode: project } });
    const code = `DTCT-${project}-${String(count + 1).padStart(4, '0')}`;
    const sections = [...new Set(dto.lines.map((l) => l.section || 'Hạng mục chung'))];
    const e = await this.prisma.estimate.create({ data: { projectCode: project, code, name: dto.name, sourceKind: 'FILE', sourceLabel: dto.sourceLabel ?? '', dossierId: dto.dossierId ?? null, ruleSetId: dto.ruleSetId ?? null, pricePeriod: dto.pricePeriod ?? '', region: dto.region ?? '', workType: dto.workType ?? '', books: (dto.books ?? {}) as never, createdById: req.auth.sub, sections: { create: sections.map((name, i) => ({ name, sortOrder: i })) } }, include: { sections: true } });
    const sec = new Map(e.sections.map((s) => [s.name, s.id]));
    await this.prisma.estimateLine.createMany({ data: dto.lines.map((l, i) => ({ estimateId: e.id, sectionId: sec.get(l.section || 'Hạng mục chung')!, lineNo: i + 1, code: l.code ?? '', name: l.name, unit: l.unit ?? '', quantity: l.quantity, origin: 'MANUAL', manualVl: l.manualVl ?? null, manualNc: l.manualNc ?? null, manualM: l.manualM ?? null, sourceNote: l.sourceNote ?? '' })) });
    await this.recalc(e.id);
    return { id: e.id, code };
  }

  /** «Lập dự toán» from a BIM read (C5 «từ mô hình»): the rule set turns its elements into lines, each element's state is kept. */
  @Post('projects/:project/estimates/from-model')
  @Need('pm.estimate')
  async fromModel(@Param('project') project: string, @Body(body(FromModelDto)) dto: FromModelDto, @Req() req: AuthedRequest) {
    // Checked before the estimate row exists: a refusal from applyModel would leave an empty estimate behind.
    const read = await doneRead(this.prisma, dto.readId);
    if (read.model.projectCode !== project) throw new NotFoundException('Không tìm thấy lần đọc của dự án.');
    const set = await this.prisma.mappingRuleSet.findUnique({ where: { id: dto.ruleSetId } });
    if (!set) throw new NotFoundException('Không tìm thấy bộ quy tắc ghép.');
    const count = await this.prisma.estimate.count({ where: { projectCode: project } });
    const code = `DTCT-${project}-${String(count + 1).padStart(4, '0')}`;
    const e = await this.prisma.estimate.create({ data: { projectCode: project, code, name: dto.name, sourceKind: 'MODEL', sourceLabel: `${read.model.name} · ${read.code}`, dossierId: read.model.dossierId, readId: read.id, ruleSetId: set.id, pricePeriod: dto.pricePeriod ?? '', region: dto.region ?? '', workType: dto.workType ?? '', books: (dto.books ?? {}) as never, createdById: req.auth.sub } });
    await this.applyModel(e.id);
    return { id: e.id, code };
  }

  /** «Lập dự toán» from a DWG takeoff (D5): its current calculation's work items, labelled as estimated from 2D. */
  @Post('projects/:project/estimates/from-dwg')
  @Need('pm.estimate')
  async fromDwg(@Param('project') project: string, @Body(body(FromDwgDto)) dto: FromDwgDto, @Req() req: AuthedRequest) {
    const t = await this.prisma.dwgTakeoff.findUnique({ where: { id: dto.takeoffId }, include: { calcs: { where: { current: true }, include: { works: { orderBy: { workNo: 'asc' } } } } } });
    if (!t || t.projectCode !== project) throw new NotFoundException('Không tìm thấy lần bóc DWG của dự án.');
    const works = t.calcs[0]?.works ?? [];
    if (!works.length) throw new ConflictException('Lần bóc DWG chưa tính khối lượng — xác nhận chiều cao rồi bấm «Tính».');
    const count = await this.prisma.estimate.count({ where: { projectCode: project } });
    const code = `DTCT-${project}-${String(count + 1).padStart(4, '0')}`;
    const names = [...new Set(works.map((w) => w.sectionName || 'Hạng mục chung'))];
    const e = await this.prisma.estimate.create({ data: { projectCode: project, code, name: dto.name, sourceKind: 'DWG', sourceLabel: `${t.name} · khối lượng ước tính từ bản vẽ 2D`, dwgTakeoffId: t.id, pricePeriod: dto.pricePeriod ?? '', region: dto.region ?? '', workType: dto.workType ?? '', books: (dto.books ?? {}) as never, createdById: req.auth.sub, sections: { create: names.map((name, i) => ({ name, sortOrder: i })) } }, include: { sections: true } });
    const sec = new Map(e.sections.map((s) => [s.name, s.id]));
    await this.prisma.estimateLine.createMany({ data: works.map((w, i) => ({ estimateId: e.id, sectionId: sec.get(w.sectionName || 'Hạng mục chung')!, lineNo: i + 1, code: w.workCode, name: w.workName, unit: w.unit, quantity: Math.round(w.quantity * 1e4) / 1e4, origin: 'RULE', ruleCodes: w.lineKey ? [w.lineKey] : [], sourceNote: 'Ước tính từ bản vẽ 2D' })) });
    await this.recalc(e.id);
    return { id: e.id, code };
  }

  /** «Áp lại quy tắc»: lines made by rules are made again from the read; lines added by hand stay. */
  @Post('estimates/:id/reapply')
  @Need('pm.estimate')
  async reapply(@Param('id', ParseUUIDPipe) id: string) {
    const e = await this.editable(id);
    if (!e.readId || !e.ruleSetId) throw new ConflictException('Dự toán không lập từ mô hình.');
    return this.applyModel(id);
  }

  /** C6 «Danh sách chờ»: elements not turned into a line, by state × type × storey. */
  @Get('estimates/:id/waiting')
  @UseGuards(AccessTokenGuard)
  async waiting(@Param('id', ParseUUIDPipe) id: string) {
    const e = await this.prisma.estimate.findUnique({ where: { id } });
    if (!e?.readId) return { groups: [], counts: null };
    const out = await tryOnModel(this.prisma, e.readId, e.ruleSetId!);
    return { groups: waitingGroups(out.elements, out.state), counts: out.counts };
  }

  async applyModel(id: string) {
    const e = await this.prisma.estimate.findUniqueOrThrow({ where: { id }, include: { sections: true, lines: true } });
    const out = await tryOnModel(this.prisma, e.readId!, e.ruleSetId!);
    const names = [...new Set(out.lines.map((l) => l.section || 'Hạng mục chung'))];
    const sec = new Map(e.sections.map((s) => [s.name, s.id]));
    for (const [i, name] of names.entries()) if (!sec.has(name)) sec.set(name, (await this.prisma.estimateSection.create({ data: { estimateId: id, name, sortOrder: e.sections.length + i } })).id);
    const kept = e.lines.filter((l) => l.origin !== 'RULE');
    const ruleId = new Map((await this.prisma.mappingRule.findMany({ where: { setId: e.ruleSetId! }, select: { id: true, code: true } })).map((r) => [r.code, r.id]));
    const matched = out.elements.filter((x) => out.state.get(x.stepId) === 'MATCHED').length;
    await this.prisma.$transaction([
      this.prisma.estimateLine.deleteMany({ where: { estimateId: id, origin: 'RULE' } }),
      this.prisma.estimateLine.createMany({ data: out.lines.map((l, i) => ({ estimateId: id, sectionId: sec.get(l.section || 'Hạng mục chung')!, lineNo: i + 1, storey: l.storey ?? '', group: l.group ?? '', code: l.workCode ?? '', name: l.workName, unit: l.unit, origin: 'RULE', ruleCodes: l.ruleCodes, quantity: Math.round(l.qty * 1e4) / 1e4, sourceNote: `Mô hình · ${l.ruleCodes.join(', ')}` })) }),
      ...kept.map((l, i) => this.prisma.estimateLine.update({ where: { id: l.id }, data: { lineNo: out.lines.length + i + 1 } })),
      this.prisma.elementMatch.deleteMany({ where: { estimateId: id } }),
      this.prisma.elementMatch.createMany({ data: out.elements.map((x) => ({ estimateId: id, readId: e.readId!, stepId: x.stepId, globalId: x.globalId, status: out.state.get(x.stepId) ?? 'WAITING', ruleId: ruleId.get(out.hits.get(x.stepId)?.[0]?.code ?? '') ?? null, rawValue: out.hits.get(x.stepId)?.[0]?.value ?? null })) }),
      this.prisma.estimate.update({ where: { id }, data: { coveragePct: out.elements.length ? Math.round((matched * 10000) / out.elements.length) / 100 : null, waiting: out.elements.length - matched, issues: out.warnings.map((w) => ({ code: 'RULE', message: w })) as never } }),
    ]);
    const calc = await this.recalc(id);
    return { lines: out.lines.length, counts: out.counts, warnings: out.warnings, calc };
  }

  @Get('estimates/compare')
  @UseGuards(AccessTokenGuard)
  async compareMany(@Query('ids') ids: string, @Req() req: AuthedRequest) {
    const list = (ids ?? '').split(',').filter((x) => /^[0-9a-f-]{36}$/i.test(x));
    if (list.length < 2 || list.length > 4) throw new BadRequestException('Chọn 2 đến 4 dự toán để so sánh.');
    const es = await Promise.all(list.map((id) => this.prisma.estimate.findUnique({ where: { id }, include: { lines: { orderBy: { lineNo: 'asc' } } } })));
    if (es.some((e) => !e)) throw new NotFoundException('Không tìm thấy dự toán.');
    const prices = can(req.auth, 'pm.estimate', 'pm.estimate.approve', 'pm.estimate.view', 'pm.contracts.view', 'fin.view');
    const toLines = (e: NonNullable<(typeof es)[number]>) => e.lines.map((l) => ({ code: l.code, name: l.name, unit: l.unit, quantity: Number(l.qtyAdjust ?? l.quantity), unitPrice: prices && l.unitVl !== null ? Number(l.unitVl) + Number(l.unitNc ?? 0) + Number(l.unitM ?? 0) : null, amount: prices ? n(l.amount) : null }));
    const [base, ...others] = es as NonNullable<(typeof es)[number]>[];
    const c = compare(toLines(base!), others.map(toLines));
    const head = (e: typeof base) => ({ id: e!.id, code: e!.code, name: e!.name, sourceLabel: e!.sourceLabel, pricePeriod: e!.pricePeriod, beforeTax: prices ? n(e!.totalBeforeTax) : null, afterTax: prices ? n(e!.totalAfterTax) : null });
    const summary = others.map((o, i) => {
      const t = c.totals[i]!;
      const d = (n(o.totalBeforeTax) ?? 0) - (n(base!.totalBeforeTax) ?? 0);
      return prices ? `${o.code} ${d >= 0 ? 'cao hơn' : 'thấp hơn'} ${base!.code} ${Math.abs(Math.round(d)).toLocaleString('vi-VN')} đ trước thuế: do khối lượng ${Math.round(t.fromQuantity).toLocaleString('vi-VN')} đ, do đơn giá ${Math.round(t.fromPrice).toLocaleString('vi-VN')} đ, phần còn lại do chi phí theo tỷ lệ.` : `${o.code} so với ${base!.code}: ${c.rows.filter((r) => r.others[i]!.dQuantity !== 0).length} dòng khác khối lượng.`;
    });
    return { estimates: es.map((e) => head(e!)), rows: c.rows, totals: prices ? c.totals : null, top: c.top, summary, prices };
  }

  @Get('estimates/:id')
  @UseGuards(AccessTokenGuard)
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await settle(this.prisma, 'estimate', { rejected: 'RETURNED', cancelled: 'DRAFT' });
    const e = await this.prisma.estimate.findUnique({ where: { id }, include: { sections: { orderBy: { sortOrder: 'asc' } }, lines: { orderBy: { lineNo: 'asc' } } } });
    if (!e) throw new NotFoundException('Không tìm thấy dự toán.');
    const prices = can(req.auth, 'pm.estimate', 'pm.estimate.approve', 'pm.estimate.view', 'pm.contracts.view', 'fin.view');
    const books = e.books as BookChoice;
    const bookRows = await this.prisma.priceBook.findMany({ where: { id: { in: Object.values(books).filter((x): x is string => !!x) } }, select: { id: true, name: true, period: true, testOnly: true, contentSha: true, status: true } });
    const snapshot = e.snapshot as Record<string, string>;
    const people = await this.names([e.createdById, e.decidedById]);
    const edit = (e.status === 'DRAFT' || e.status === 'RETURNED') && can(req.auth, 'pm.estimate');
    return {
      ...e, coveragePct: n(e.coveragePct), totalBeforeTax: prices ? n(e.totalBeforeTax) : null, vat: prices ? n(e.vat) : null, totalAfterTax: prices ? n(e.totalAfterTax) : null, totalRounded: prices ? n(e.totalRounded) : null,
      sections: e.sections.map((s) => ({ ...s, totals: prices ? s.totals : {} })),
      lines: e.lines.map((l) => ({ ...l, quantity: Number(l.quantity), qtyAdjust: n(l.qtyAdjust), coef: n(l.coef), manualVl: n(l.manualVl), manualNc: n(l.manualNc), manualM: n(l.manualM), unitVl: prices ? n(l.unitVl) : null, unitNc: prices ? n(l.unitNc) : null, unitM: prices ? n(l.unitM) : null, amount: prices ? n(l.amount) : null })),
      bookInfo: Object.fromEntries(Object.entries(books).map(([k, v]) => { const b = bookRows.find((x) => x.id === v); return [k, b ? { ...b, changed: !!snapshot[b.id] && snapshot[b.id] !== b.contentSha } : null]; })),
      testOnly: bookRows.some((b) => b.testOnly), by: e.createdById ? people.get(e.createdById) ?? null : null, decidedBy: e.decidedById ? people.get(e.decidedById) ?? null : null,
      prices, canEdit: edit, canSubmit: edit, canDecide: e.status === 'PENDING' && !e.requestId && can(req.auth, 'pm.estimate.approve') && e.createdById !== req.auth.sub && e.submittedById !== req.auth.sub,
    };
  }

  @Patch('estimates/:id')
  @Need('pm.estimate')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(EstimateFields)) dto: EstimateFields) {
    await this.editable(id);
    await this.prisma.estimate.update({ where: { id }, data: { ...dto, books: dto.books as never } });
    if (dto.books || dto.workType !== undefined) await this.recalc(id);
    return { ok: true };
  }

  @Post('estimates/:id/lines')
  @Need('pm.estimate')
  async addLine(@Param('id', ParseUUIDPipe) id: string, @Body(body(LineDto)) dto: LineDto) {
    await this.editable(id);
    const sectionName = dto.section || 'Dòng bổ sung';
    const sec = (await this.prisma.estimateSection.findFirst({ where: { estimateId: id, name: sectionName } })) ?? (await this.prisma.estimateSection.create({ data: { estimateId: id, name: sectionName, sortOrder: 999 } }));
    const last = await this.prisma.estimateLine.aggregate({ where: { estimateId: id }, _max: { lineNo: true } });
    let quantity = dto.quantity;
    if (dto.baseLineId) {
      const baseLine = await this.prisma.estimateLine.findFirst({ where: { id: dto.baseLineId, estimateId: id } });
      if (!baseLine) throw new BadRequestException('Dòng gốc không thuộc dự toán.');
      if (dto.coef === undefined || dto.coef === null || !dto.coefBasis?.trim()) throw new BadRequestException('Dòng theo hệ số cần hệ số và căn cứ hệ số.');
      quantity = Number(baseLine.qtyAdjust ?? baseLine.quantity) * dto.coef;
    }
    const l = await this.prisma.estimateLine.create({ data: { estimateId: id, sectionId: sec.id, lineNo: (last._max.lineNo ?? 0) + 1, code: dto.code ?? '', name: dto.name, unit: dto.unit ?? '', quantity, origin: dto.baseLineId ? 'COEF' : 'MANUAL', baseLineId: dto.baseLineId ?? null, coef: dto.coef ?? null, coefBasis: dto.coefBasis ?? '', manualVl: dto.manualVl ?? null, manualNc: dto.manualNc ?? null, manualM: dto.manualM ?? null, sourceNote: dto.sourceNote ?? '' } });
    await this.recalc(id);
    return { id: l.id };
  }

  @Patch('estimates/:id/lines/:lineId')
  @Need('pm.estimate')
  async editLine(@Param('id', ParseUUIDPipe) id: string, @Param('lineId', ParseUUIDPipe) lineId: string, @Body(body(LineDto)) dto: LineDto) {
    await this.editable(id);
    const { section: _s, baseLineId: _b, ...data } = dto;
    await this.prisma.estimateLine.updateMany({ where: { id: lineId, estimateId: id }, data });
    await this.recalc(id);
    return { ok: true };
  }

  @Delete('estimates/:id/lines/:lineId')
  @Need('pm.estimate')
  async removeLine(@Param('id', ParseUUIDPipe) id: string, @Param('lineId', ParseUUIDPipe) lineId: string) {
    await this.editable(id);
    if (await this.prisma.estimateLine.count({ where: { baseLineId: lineId } })) throw new ConflictException('Dòng đang là dòng gốc của dòng theo hệ số.');
    await this.prisma.estimateLine.deleteMany({ where: { id: lineId, estimateId: id } });
    await this.recalc(id);
    return { ok: true };
  }

  /** «Tính»: price every line on the chosen books with the G8 chain; a missing price or rate blocks the total (BR-367, BR-370). */
  @Post('estimates/:id/calculate')
  @Need('pm.estimate')
  async calc(@Param('id', ParseUUIDPipe) id: string) {
    await this.editable(id);
    return this.recalc(id);
  }

  @Post('estimates/:id/submit')
  @Need('pm.estimate')
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await this.editable(id);
    const r = await this.recalc(id);
    if (r.status !== 'OK') throw new ConflictException(`Dự toán còn ${r.missing} tài nguyên thiếu giá hoặc thiếu định mức, hệ số; chưa gửi được.`);
    const e = (await this.prisma.estimate.findUnique({ where: { id }, select: { code: true, version: true, name: true, projectCode: true, totalAfterTax: true } }))!;
    const req2 = await this.approvals.submit({ ruleCode: DETAIL_ESTIMATE_RULE, docRef: `${e.code}-v${e.version}`, title: `Dự toán chi tiết ${e.code} · ${e.name}`, amount: Number(e.totalAfterTax ?? 0), link: `/du-toan/chi-tiet/${id}`, projectCode: e.projectCode, createdById: req.auth.sub });
    await this.prisma.estimate.update({ where: { id }, data: { status: 'PENDING', submittedById: req.auth.sub, requestId: req2.id } });
    return { status: 'PENDING', requestId: req2.id };
  }

  @Post('estimates/:id/approve')
  @Need('pm.estimate.approve')
  async approve(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const e = await this.prisma.estimate.findUnique({ where: { id } });
    if (!e || e.status !== 'PENDING') throw new ConflictException('Dự toán không chờ duyệt.');
    if (e.requestId) throw new ConflictException(IN_MATRIX);
    if (e.createdById === req.auth.sub || e.submittedById === req.auth.sub) throw new ForbiddenException('Người lập không tự duyệt dự toán.');
    await this.prisma.estimate.update({ where: { id }, data: { status: 'APPROVED', decidedById: req.auth.sub, decidedAt: new Date() } });
    return { status: 'APPROVED' };
  }

  @Post('estimates/:id/return')
  @Need('pm.estimate.approve')
  async giveBack(@Param('id', ParseUUIDPipe) id: string, @Body(body(NoteDto)) dto: NoteDto, @Req() req: AuthedRequest) {
    if (!dto.note?.trim()) throw new BadRequestException('Ghi lý do trả lại.');
    if ((await this.prisma.estimate.findUnique({ where: { id }, select: { requestId: true } }))?.requestId) throw new ConflictException(IN_MATRIX);
    const r = await this.prisma.estimate.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'RETURNED', note: dto.note, decidedById: req.auth.sub, decidedAt: new Date() } });
    if (!r.count) throw new ConflictException('Dự toán không chờ duyệt.');
    return { status: 'RETURNED' };
  }

  @Delete('estimates/:id')
  @Need('pm.estimate')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const e = await this.editable(id);
    if (e.status !== 'DRAFT') throw new ConflictException('Chỉ xoá được dự toán nháp.');
    await this.prisma.estimate.delete({ where: { id } });
    return { ok: true };
  }

  /** «Xuất Excel G8»: the sheets of the G8 workbook with live formulas, so the figures can be checked in Excel. */
  @Get('estimates/:id/export')
  @Need('pm.estimate', 'pm.estimate.approve', 'pm.contracts.view', 'fin.view', 'pm.estimate.view')
  async export(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const e = await this.prisma.estimate.findUnique({ where: { id }, include: { sections: { orderBy: { sortOrder: 'asc' } }, lines: { orderBy: { lineNo: 'asc' } } } });
    if (!e) throw new NotFoundException('Không tìm thấy dự toán.');
    const wb = new ExcelJS.Workbook();
    const info = wb.addWorksheet('Thông tin');
    info.addRows([['Dự toán', `${e.code} · ${e.name}`], ['Nguồn', e.sourceLabel], ['Thời điểm giá', e.pricePeriod], ['Tình trạng tính', e.calcStatus], ['Trước thuế', n(e.totalBeforeTax)], ['Sau thuế', n(e.totalAfterTax)]]);
    const ws = wb.addWorksheet('Giá tổng hợp');
    ws.addRow(['STT', 'Hạng mục', 'Mã hiệu', 'Tên công tác', 'Đơn vị', 'Khối lượng', 'Đơn giá VL', 'Đơn giá NC', 'Đơn giá M', 'Thành tiền VL', 'Thành tiền NC', 'Thành tiền M', 'Cộng']);
    const secName = new Map(e.sections.map((s) => [s.id, s.name]));
    e.lines.forEach((l, i) => {
      const r = i + 2;
      ws.addRow([l.lineNo, secName.get(l.sectionId ?? '') ?? '', l.code, l.name, l.unit, Number(l.qtyAdjust ?? l.quantity), n(l.unitVl), n(l.unitNc), n(l.unitM),
        { formula: `ROUND(ROUND(F${r},4)*G${r},0)` }, { formula: `ROUND(ROUND(F${r},4)*H${r},0)` }, { formula: `ROUND(ROUND(F${r},4)*I${r},0)` }, { formula: `J${r}+K${r}+L${r}` }]);
    });
    ws.getRow(1).font = { bold: true };
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    const th = wb.addWorksheet('THKP hạng mục');
    th.addRow(['Hạng mục', 'Mã', 'Khoản mục chi phí', 'Cách tính', 'Giá trị']);
    for (const s of e.sections) for (const row of ((s.totals as { rows?: { code: string; label: string; formula: string; value: number }[] }).rows ?? [])) th.addRow([s.name, row.code, row.label, row.formula, row.value]);
    const sum = wb.addWorksheet('TH chi phí XD');
    sum.addRow(['Hạng mục', 'Trước thuế', 'Thuế GTGT', 'Sau thuế']);
    e.sections.forEach((s) => { const t = s.totals as { g?: number; vat?: number; gxd?: number }; sum.addRow([s.name, t.g ?? null, t.vat ?? null, t.gxd ?? null]); });
    const last = e.sections.length + 1;
    sum.addRow(['Tổng cộng', { formula: `SUM(B2:B${last})` }, { formula: `SUM(C2:C${last})` }, { formula: `SUM(D2:D${last})` }]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`${e.code} G8.xlsx`)}`);
    res.send(Buffer.from(await wb.xlsx.writeBuffer()));
  }

  /** Prices the lines, stores unit prices, amounts and THKP per section, and the books' hashes (BR-366). */
  async recalc(id: string) {
    const e = await this.prisma.estimate.findUniqueOrThrow({ where: { id }, include: { sections: { orderBy: { sortOrder: 'asc' } }, lines: { orderBy: { lineNo: 'asc' } } } });
    const books = e.books as BookChoice;
    if (!books.rate && !books.norm) {
      await this.prisma.estimate.update({ where: { id }, data: { calcStatus: 'NOT_RUN' } });
      return { status: 'NOT_RUN', missing: 0 };
    }
    const lib = await loadLibrary(this.prisma, books);
    const secs = e.sections.filter((s) => e.lines.some((l) => l.sectionId === s.id));
    const out = calculate({
      lib, work_type_code: e.workType || null,
      sections: secs.map((s) => ({ ref: s.id, name: s.name, lines: e.lines.filter((l) => l.sectionId === s.id).map((l) => ({ ref: l.id, code: l.manualVl !== null || l.manualNc !== null || l.manualM !== null ? null : l.code || null, name: l.name, unit: l.unit, quantity: Number(l.qtyAdjust ?? l.quantity), direct_prices: l.manualVl !== null || l.manualNc !== null || l.manualM !== null ? { vl: n(l.manualVl), nc: n(l.manualNc), m: n(l.manualM) } : null })) })),
    });
    const ops = [];
    for (const s of out.sections) {
      for (const l of s.lines) ops.push(this.prisma.estimateLine.update({ where: { id: l.ref! }, data: { unitVl: l.source === 'ERROR' ? null : l.unit_price.vl, unitNc: l.source === 'ERROR' ? null : l.unit_price.nc, unitM: l.source === 'ERROR' ? null : l.unit_price.m, amount: l.source === 'ERROR' ? null : l.amount.total, priceSource: l.source === 'ERROR' ? 'MISSING' : l.source } }));
      ops.push(this.prisma.estimateSection.update({ where: { id: s.ref! }, data: { totals: out.status === 'OK' ? { vl: s.vl, nc: s.nc, m: s.m, t: s.t, c: s.overhead, lt: s.temp_site, tt: s.unmeasured, gt: s.indirect, tl: s.taxable_income, g: s.before_tax, vat: s.vat, gxd: s.after_tax, rounded: s.rounded_after_tax, rows: s.thkp } as never : { vl: s.vl, nc: s.nc, m: s.m, t: s.t } as never } }));
    }
    ops.push(this.prisma.estimate.update({ where: { id }, data: {
      calcStatus: out.status, calculatedAt: new Date(), missingPrices: out.missing_prices as never, issues: out.issues.map((i) => ({ code: i.code, message: i.message })) as never,
      totalBeforeTax: out.total?.before_tax ?? null, vat: out.total?.vat ?? null, totalAfterTax: out.total?.after_tax ?? null, totalRounded: out.total?.rounded_after_tax ?? null,
      snapshot: { ...lib.hashes, fallback: lib.fallbackCodes } as never,
    } }));
    await this.prisma.$transaction(ops);
    return { status: out.status, missing: out.missing_prices.length + out.issues.filter((i) => i.code !== 'MISSING_PRICE').length, total: out.total };
  }

  private async editable(id: string) {
    const e = await this.prisma.estimate.findUnique({ where: { id } });
    if (!e) throw new NotFoundException('Không tìm thấy dự toán.');
    if (e.status !== 'DRAFT' && e.status !== 'RETURNED') throw new ConflictException('Dự toán đã gửi hoặc đã duyệt.');
    return e;
  }
  private async names(ids: (string | null)[]) {
    const list = [...new Set(ids.filter((i): i is string => !!i))];
    const users = list.length ? await this.prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, fullName: true } }) : [];
    return new Map(users.map((u) => [u.id, u.fullName]));
  }
}

