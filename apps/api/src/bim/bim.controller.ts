import { BadRequestException, Body, ConflictException, Controller, Get, Inject, NotFoundException, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import ExcelJS from 'exceljs';
import type { Request, Response } from 'express';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { DISCIPLINES } from '../design/design';
import { openFile } from '../files/storage';
import { PrismaService } from '../prisma.service';
import { tryOnModel, waitingGroups } from '../estimate/from-model';
import { cadConfigured, cadHealth } from './cad';
import { explain } from './explain';
import { BimWorker, readSettings } from './worker';

const REV_OWNER = 'designrev';
const IFC = /\.ifc$/i;
const CAD = /\.(dwg|dxf)$/i;
const n = (v: unknown) => (v == null ? null : Number(v));
const GROUPS = ['type_storey_material', 'type_storey', 'type', 'storey'] as const;
type Group = (typeof GROUPS)[number];

class NewModelDto {
  @IsUUID() fileId!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 300) name?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(8) @IsIn(Object.keys(DISCIPLINES), { each: true }) disciplines?: string[];
}
class ModelDto {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 300) name?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(8) @IsIn(Object.keys(DISCIPLINES), { each: true }) disciplines?: string[];
}
class ReasonDto {
  @Transform(trim) @IsString() @Length(10, 500) reason!: string;
}
class FileDto {
  @IsUUID() fileId!: string;
}

/** SCR-T2-13/14 «Bóc tách khối lượng», D11 «Xem mô hình 3D» and D12 «Xem bản vẽ». Reads are analysis data: no approval flow. */
@Controller()
@UseGuards(AccessTokenGuard)
export class BimController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService, @Inject(BimWorker) private readonly worker: BimWorker) {}

  @Get('projects/:project/bim-models')
  async list(@Param('project') project: string, @Req() req: AuthedRequest) {
    const models = await this.prisma.bimModel.findMany({ where: { projectCode: project }, orderBy: { code: 'asc' }, include: { reads: { orderBy: { seq: 'desc' }, omit: { grids: true } } } });
    const revIds = [...new Set(models.map((m) => m.revId).filter((x): x is string => !!x))];
    const revs = await this.prisma.designRev.findMany({ where: { id: { in: revIds } }, include: { dossier: { select: { id: true, name: true, code: true } } } });
    const rev = new Map(revs.map((r) => [r.id, r]));
    const eligible = await this.eligible(project);
    return {
      items: models.map((m) => ({ ...this.model(m), rev: m.revId ? { id: m.revId, label: rev.get(m.revId)?.label ?? '', dossier: rev.get(m.revId)?.dossier ?? null } : null, reads: m.reads.map((r) => this.read(r)) })),
      unread: eligible.filter((f) => !f.modelId).length,
      canCreate: can(req.auth, 'pm.design'), reader: cadConfigured(),
    };
  }

  /** «Bóc khối lượng mới»: only an IFC already in a dossier Rev, never a direct upload. */
  @Get('projects/:project/bim-eligible-files')
  async eligibleFiles(@Param('project') project: string) {
    return this.eligible(project);
  }

  @Post('projects/:project/bim-models')
  @Need('pm.design')
  async create(@Param('project') project: string, @Body(body(NewModelDto)) dto: NewModelDto, @Req() req: AuthedRequest) {
    const f = (await this.eligible(project)).find((x) => x.fileId === dto.fileId);
    if (!f) throw new BadRequestException('Chỉ bóc được tệp IFC đã tải vào một Rev hồ sơ thiết kế của dự án.');
    let model = f.modelId ? await this.prisma.bimModel.findUnique({ where: { id: f.modelId } }) : null;
    if (!model) {
      const count = await this.prisma.bimModel.count({ where: { projectCode: project } });
      model = await this.prisma.bimModel.create({ data: {
        projectCode: project, code: `MH-${project}-${String(count + 1).padStart(4, '0')}`, name: dto.name ?? f.name.replace(IFC, ''), disciplines: dto.disciplines ?? (f.discipline ? [f.discipline] : []),
        dossierId: f.dossierId, revId: f.revId, fileId: f.fileId, fileName: f.name, sha256: f.sha256, createdById: req.auth.sub,
      } });
    }
    const read = await this.queueRead(model.id, req.auth.sub);
    return { id: model.id, readId: read.id };
  }

  @Post('bim-models/:id/reads')
  @Need('pm.design')
  async reread(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const m = await this.prisma.bimModel.findUnique({ where: { id } });
    if (!m) throw new NotFoundException('Không tìm thấy mô hình.');
    if (!m.active) throw new ConflictException('Mô hình đã ngừng dùng.');
    if (!m.fileId) throw new ConflictException('Mô hình nạp từ app của Khối chưa có tệp IFC — tải tệp vào hồ sơ rồi bóc mới.');
    return { id: (await this.queueRead(id, req.auth.sub)).id };
  }

  @Patch('bim-models/:id')
  @Need('pm.design')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(ModelDto)) dto: ModelDto) {
    await this.prisma.bimModel.update({ where: { id }, data: dto });
    return { ok: true };
  }

  @Post('bim-models/:id/deactivate')
  @Need('pm.design')
  async deactivate(@Param('id', ParseUUIDPipe) id: string, @Body(body(ReasonDto)) dto: ReasonDto) {
    await this.prisma.bimModel.update({ where: { id }, data: { active: false, inactiveReason: dto.reason } });
    return { ok: true };
  }

  @Post('bim-models/:id/reactivate')
  @Need('pm.design')
  async reactivate(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.bimModel.update({ where: { id }, data: { active: true, inactiveReason: '' } });
    return { ok: true };
  }

  /** The read page header: model, source file, progress, counts, and the estimates made from it. */
  @Get('bim-reads/:id')
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const r = await this.prisma.bimRead.findUnique({ where: { id }, include: { model: { include: { reads: { orderBy: { seq: 'desc' }, select: { id: true, code: true, seq: true, status: true, finishedAt: true } } } } } });
    if (!r) throw new NotFoundException('Không tìm thấy lần đọc.');
    const rev = r.model.revId ? await this.prisma.designRev.findUnique({ where: { id: r.model.revId }, include: { dossier: { select: { id: true, name: true } } } }) : null;
    const estimates = await this.prisma.estimate.findMany({ where: { readId: id }, select: { id: true, code: true, name: true, status: true, calcStatus: true, totalBeforeTax: true }, orderBy: { code: 'asc' } });
    const prices = can(req.auth, 'pm.estimate', 'pm.estimate.approve', 'pm.estimate.view', 'pm.contracts.view', 'fin.view');
    const queue = r.status === 'QUEUED' ? await this.prisma.bimRead.count({ where: { status: { in: ['QUEUED', 'RUNNING'] }, createdAt: { lt: r.createdAt } } }) : null;
    const elements = await this.prisma.bimElement.count({ where: { readId: id } });
    return {
      ...this.read(r), queuePosition: queue, hasElements: elements > 0,
      model: { ...this.model(r.model), reads: r.model.reads },
      source: { dossier: rev?.dossier ?? null, rev: rev ? { id: rev.id, label: rev.label } : null, fileName: r.model.fileName, fileId: r.model.fileId },
      estimates: estimates.map((e) => ({ ...e, totalBeforeTax: prices ? n(e.totalBeforeTax) : undefined })),
      canEdit: can(req.auth, 'pm.design'), canEstimate: can(req.auth, 'pm.estimate'),
    };
  }

  @Post('bim-reads/:id/cancel')
  @Need('pm.design')
  async cancel(@Param('id', ParseUUIDPipe) id: string) {
    const done = await this.prisma.bimRead.updateMany({ where: { id, status: { in: ['QUEUED', 'RUNNING'] } }, data: { status: 'CANCELLED', finishedAt: new Date(), stage: 'Đã hủy' } });
    if (!done.count) throw new ConflictException('Lần đọc đã kết thúc.');
    return { ok: true };
  }

  @Get('bim-reads/:id/quality')
  async quality(@Param('id', ParseUUIDPipe) id: string) {
    const [rules, items] = await Promise.all([this.prisma.bimQualityRule.findMany({ orderBy: { sortOrder: 'asc' } }), this.prisma.bimQualityItem.findMany({ where: { readId: id } })]);
    const by = new Map(items.map((i) => [i.code, i]));
    return rules.filter((r) => by.has(r.code)).map((r) => {
      const i = by.get(r.code)!;
      return { code: r.code, name: r.name, measure: r.measureText, threshold: thresholdText(r.operator, n(r.threshold)), result: i.result, info: i.info, severity: i.severity, numerator: n(i.numerator), denominator: n(i.denominator), pct: n(i.pct), description: i.description, recommendation: i.recommendation, examples: i.examples, exampleTotal: i.exampleTotal };
    });
  }

  @Get('bim-reads/:id/filters')
  async filters(@Param('id', ParseUUIDPipe) id: string) {
    const [types, storeys, materials] = await Promise.all([
      this.prisma.bimElementType.findMany({ where: { readId: id }, select: { ifcClass: true }, distinct: ['ifcClass'], orderBy: { ifcClass: 'asc' } }),
      this.prisma.bimStorey.findMany({ where: { readId: id }, orderBy: { no: 'asc' } }),
      this.prisma.bimQtySummary.findMany({ where: { readId: id }, select: { material: true }, distinct: ['material'], orderBy: { material: 'asc' } }),
    ]);
    const summaryStoreys = storeys.length ? [] : await this.prisma.bimQtySummary.findMany({ where: { readId: id }, select: { storey: true }, distinct: ['storey'] });
    const classes = types.length ? types.map((t) => t.ifcClass) : (await this.prisma.bimQtySummary.findMany({ where: { readId: id }, select: { ifcClass: true }, distinct: ['ifcClass'] })).map((x) => x.ifcClass);
    return { classes, storeys: storeys.length ? storeys.map((s) => s.name) : summaryStoreys.map((s) => s.storey).filter(Boolean), materials: materials.map((m) => m.material).filter(Boolean) };
  }

  /** «Khối lượng» tab: the summary regrouped; totals add the unrounded figures. */
  @Get('bim-reads/:id/quantities')
  async quantities(@Param('id', ParseUUIDPipe) id: string, @Query('group') group = 'type_storey_material', @Query('cls') cls?: string, @Query('storey') storey?: string, @Query('material') material?: string, @Query('q') q?: string) {
    if (!GROUPS.includes(group as Group)) throw new BadRequestException('Cách gộp không hợp lệ.');
    return quantityRows(await this.prisma.bimQtySummary.findMany({ where: { readId: id }, orderBy: { rowNo: 'asc' } }), group as Group, { cls, storey, material, q });
  }

  /** «Cấu kiện» tab: an exact GlobalId (22 characters) or Revit id, else text in the name; paged. */
  @Get('bim-reads/:id/elements')
  async elements(@Param('id', ParseUUIDPipe) id: string, @Query('q') q = '', @Query('cls') cls?: string, @Query('storey') storey?: string, @Query('typeNo') typeNo?: string, @Query('page') page = '1', @Query('size') size = '50') {
    const r = await this.prisma.bimRead.findUnique({ where: { id }, select: { status: true, purgedAt: true } });
    if (!r) throw new NotFoundException('Không tìm thấy lần đọc.');
    if (r.purgedAt) throw new ConflictException('Lần đọc cũ chỉ còn số tổng hợp — đọc lại để xem cấu kiện.');
    const [types, storeys] = await Promise.all([this.prisma.bimElementType.findMany({ where: { readId: id } }), this.prisma.bimStorey.findMany({ where: { readId: id } })]);
    const t = q.trim();
    const where = {
      readId: id,
      ...(t.length === 22 && /^[0-9A-Za-z_$]+$/.test(t) ? { globalId: t } : /^\d{1,12}$/.test(t) ? { revitId: t } : t ? { name: { contains: t, mode: 'insensitive' as const } } : {}),
      ...(cls ? { typeNo: { in: types.filter((x) => x.ifcClass === cls).map((x) => x.no) } } : {}),
      ...(typeNo ? { typeNo: Number(typeNo) } : {}),
      ...(storey ? { storeyNo: { in: storeys.filter((s) => s.name === storey).map((s) => s.no) } } : {}),
    };
    const take = Math.min(200, Math.max(1, Number(size) || 50));
    const skip = (Math.max(1, Number(page) || 1) - 1) * take;
    const [total, rows] = await Promise.all([this.prisma.bimElement.count({ where }), this.prisma.bimElement.findMany({ where, orderBy: { stepId: 'asc' }, skip, take, omit: { psets: true, qto: true, openings: true, axis: true } })]);
    const type = new Map(types.map((x) => [x.no, x]));
    const st = new Map(storeys.map((s) => [s.no, s.name]));
    return { total, items: rows.map((e) => ({ ...e, ifcClass: type.get(e.typeNo)?.ifcClass ?? '', family: type.get(e.typeNo)?.family ?? '', typeName: type.get(e.typeNo)?.typeName ?? '', storey: e.storeyNo == null ? null : st.get(e.storeyNo) ?? null })) };
  }

  @Get('bim-reads/:id/elements/:step')
  async element(@Param('id', ParseUUIDPipe) id: string, @Param('step', ParseIntPipe) step: number) {
    const e = await this.prisma.bimElement.findUnique({ where: { readId_stepId: { readId: id, stepId: step } } });
    if (!e) throw new NotFoundException('Không tìm thấy cấu kiện.');
    return this.elementDetail(id, e);
  }

  /** D4 «Khối lượng theo công tác» and C8 «Thử trên mô hình»: a rule set run over the read, nothing written. */
  @Get('bim-reads/:id/work-quantities')
  async workQuantities(@Param('id', ParseUUIDPipe) id: string, @Query('ruleSet', ParseUUIDPipe) ruleSet: string) {
    const out = await tryOnModel(this.prisma, id, ruleSet);
    return {
      lines: out.lines.map((l, i) => ({ no: i + 1, key: l.key, section: l.section, storey: l.storey, code: l.workCode, name: l.workName, unit: l.unit, quantity: l.qty, rules: l.ruleCodes, elements: l.parts.reduce((s, p) => s + (out.rules.get(p.ruleCode)?.n ?? 0), 0) })),
      rules: [...out.rules.values()].map((r) => ({ code: r.code, kind: r.kind, elements: r.n, skipped: r.skipped, raw: r.raw, quantity: r.qty })),
      counts: out.counts, coveragePct: out.elements.length ? Math.round((out.counts.MATCHED * 10000) / out.elements.length) / 100 : null,
      waiting: waitingGroups(out.elements, out.state), warnings: out.warnings,
    };
  }

  /** D4 «Diễn giải»: one work line explained storey by storey, axis by axis, as the settlement sheet DGKLHT. */
  @Get('bim-reads/:id/explanation')
  async explanation(@Param('id', ParseUUIDPipe) id: string, @Query('ruleSet', ParseUUIDPipe) ruleSet: string, @Query('line') line: string) {
    return explain(this.prisma, id, ruleSet, line);
  }

  @Get('bim-reads/:id/export')
  async export(@Param('id', ParseUUIDPipe) id: string, @Query('kind') kind: string, @Res() res: Response) {
    const r = await this.prisma.bimRead.findUnique({ where: { id }, include: { model: true } });
    if (!r) throw new NotFoundException('Không tìm thấy lần đọc.');
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Dữ liệu');
    if (kind === 'quality') {
      ws.columns = [{ header: 'STT', width: 6 }, { header: 'Mục kiểm', width: 32 }, { header: 'Kết quả', width: 14 }, { header: 'Số đo', width: 12 }, { header: 'Ngưỡng', width: 28 }, { header: 'Mô tả', width: 70 }, { header: 'Đề nghị cho tư vấn', width: 60 }];
      (await this.quality(id)).forEach((q, i) => ws.addRow([i + 1, q.name, q.info ? 'Thông tin' : q.result === 'PASS' ? 'Đạt' : q.result === 'FAIL' ? 'Không đạt' : 'Chưa đủ dữ liệu', q.pct ?? q.numerator, q.threshold ?? '', q.description, q.recommendation]));
    } else if (kind === 'elements') {
      ws.columns = ['GlobalId', 'Mã phần tử Revit', 'Tên', 'Lớp', 'Tầng', 'Vật liệu chính', 'Số lỗ mở', 'Diện tích lỗ mở m²', 'Thể tích m³', 'Diện tích đáy m²', 'Ván khuôn m²', 'Bề mặt m²', 'Chiều dài m', 'Nguồn số'].map((h) => ({ header: h, width: 18 }));
      for (let page = 1; ; page++) {
        const { items } = await this.elements(id, '', undefined, undefined, undefined, String(page), '200');
        for (const e of items) ws.addRow([e.globalId, e.revitId, e.name, e.ifcClass, e.storey, e.mainMaterial, e.nOpenings, e.openingsArea, e.volume, e.bottomArea, e.sideArea, e.surfaceArea, e.length, e.qtySource]);
        if (items.length < 200) break;
      }
    } else {
      ws.columns = ['Lớp cấu kiện', 'Họ', 'Loại', 'Tầng', 'Vật liệu chính', 'Số lượng', 'Thể tích m³', 'Diện tích mặt trên m²', 'Diện tích đáy m²', 'Mặt đứng (ván khuôn) m²', 'Diện tích mặt m²', 'Bề mặt m²', 'Chiều dài m'].map((h) => ({ header: h, width: 18 }));
      for (const q of (await this.quantities(id)).rows) ws.addRow([q.ifcClass, q.family, q.typeName, q.storey, q.material, q.elements, q.volume, q.topArea, q.bottomArea, q.sideArea, q.faceArea, q.surfaceArea, q.length]);
    }
    ws.getRow(1).font = { bold: true };
    const name = { quality: 'bim-chat-luong', elements: 'bim-cau-kien' }[kind] ?? 'bim-khoi-luong';
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${name}-${r.code}.xlsx"`);
    res.send(Buffer.from(await wb.xlsx.writeBuffer()));
  }

  @Get('bim-reader/status')
  async reader() {
    return { configured: cadConfigured(), health: await cadHealth(), settings: readSettings() };
  }

  // ---- D5 DWG takeoff (estimated from 2D)

  @Get('projects/:project/dwg-takeoffs')
  async takeoffs(@Param('project') project: string) {
    const rows = await this.prisma.dwgTakeoff.findMany({ where: { projectCode: project }, orderBy: { code: 'asc' }, include: { _count: { select: { sheets: true } } } });
    const revs = await this.prisma.designRev.findMany({ where: { id: { in: rows.map((r) => r.revId).filter((x): x is string => !!x) } }, include: { dossier: { select: { name: true } } } });
    const rev = new Map(revs.map((r) => [r.id, `${r.dossier.name} · ${r.label}`]));
    return rows.map((t) => ({ id: t.id, code: t.code, name: t.name, status: t.status, rev: t.revId ? rev.get(t.revId) ?? '' : '', sheets: t._count.sheets, readFinishedAt: t.readFinishedAt }));
  }

  /** The height assumptions per sheet, the current calculation's work items with their explanation rows, unmapped objects. */
  @Get('dwg-takeoffs/:id')
  async takeoff(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const t = await this.prisma.dwgTakeoff.findUnique({ where: { id }, include: { sheets: { orderBy: { sheetNo: 'asc' } }, calcs: { orderBy: { calcNo: 'desc' }, include: { works: { orderBy: { workNo: 'asc' }, include: { rows: { orderBy: { rowNo: 'asc' } } } } } } } });
    if (!t) throw new NotFoundException('Không tìm thấy lần bóc DWG.');
    const kinds = await this.prisma.dwgTakeoffItem.groupBy({ by: ['sheetNo', 'kind'], where: { takeoffId: id }, _count: { _all: true } });
    const estimates = await this.prisma.estimate.findMany({ where: { dwgTakeoffId: id }, select: { id: true, code: true, name: true, status: true } });
    const rev = t.revId ? await this.prisma.designRev.findUnique({ where: { id: t.revId }, include: { dossier: { select: { id: true, name: true } } } }) : null;
    const { calcs, ...head } = t;
    return { ...head, rev: rev ? { id: rev.id, label: rev.label, dossier: rev.dossier } : null, items: kinds.map((k) => ({ sheetNo: k.sheetNo, kind: k.kind, n: k._count._all })), calc: calcs.find((c) => c.current) ?? calcs[0] ?? null, calcs: calcs.map((c) => ({ id: c.id, calcNo: c.calcNo, current: c.current, createdAt: c.createdAt })), estimates, canEstimate: can(req.auth, 'pm.estimate') };
  }

  // ---- D11 3D view

  @Post('web-views')
  async requestView(@Body(body(FileDto)) dto: FileDto, @Req() req: AuthedRequest) {
    const f = await this.readableFile(dto.fileId, req);
    if (!IFC.test(f.name)) throw new BadRequestException('Chỉ xem 3D được tệp IFC.');
    return this.view(await this.worker.requestWebView(f.id));
  }

  @Get('web-views/:id')
  async getView(@Param('id', ParseUUIDPipe) id: string) {
    const v = await this.prisma.bimWebView.findUnique({ where: { id } });
    if (!v) throw new NotFoundException('Không tìm thấy bản xem 3D.');
    return this.view(v);
  }

  /** The .frag bytes; immutable for a given id, so the browser caches them by ETag. */
  @Get('web-views/:id/data')
  async viewData(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request, @Res() res: Response) {
    const v = await this.prisma.bimWebView.findUnique({ where: { id } });
    if (!v?.storageKey || v.status !== 'DONE') throw new NotFoundException('Bản xem 3D chưa dựng xong.');
    return this.stream(req, res, v.storageKey, v.outputSha256 ?? v.id, 'application/octet-stream', v.outputSize);
  }

  /** A picked element: properties and taken-off quantities from the newest finished read of the same file. */
  @Get('web-views/:id/elements/:guid')
  async viewElement(@Param('id', ParseUUIDPipe) id: string, @Param('guid') guid: string) {
    const v = await this.prisma.bimWebView.findUnique({ where: { id } });
    if (!v) throw new NotFoundException('Không tìm thấy bản xem 3D.');
    const read = await this.prisma.bimRead.findFirst({ where: { status: 'DONE', purgedAt: null, model: { sha256: v.sourceSha256 } }, orderBy: { finishedAt: 'desc' } });
    const e = read ? await this.prisma.bimElement.findFirst({ where: { readId: read.id, globalId: guid } }) : null;
    if (!read || !e) return { globalId: guid, read: null, element: null };
    return { globalId: guid, read: { id: read.id, code: read.code }, element: await this.elementDetail(read.id, e) };
  }

  /** The 3D view of the newest read of a model, for «Xem 3D» on the read page. */
  @Post('bim-models/:id/web-view')
  async modelView(@Param('id', ParseUUIDPipe) id: string) {
    const m = await this.prisma.bimModel.findUnique({ where: { id } });
    if (!m) throw new NotFoundException('Không tìm thấy mô hình.');
    if (m.fileId) return this.view(await this.worker.requestWebView(m.fileId));
    const v = m.sha256 ? await this.prisma.bimWebView.findFirst({ where: { sourceSha256: m.sha256, status: 'DONE' } }) : null;
    if (!v) throw new ConflictException('Mô hình chưa có tệp IFC trên app này để dựng bản xem 3D.');
    return this.view(v);
  }

  // ---- D12 2D view

  @Post('drawing-views')
  async requestDrawing(@Body(body(FileDto)) dto: FileDto, @Req() req: AuthedRequest) {
    const f = await this.readableFile(dto.fileId, req);
    if (!CAD.test(f.name)) throw new BadRequestException('Chỉ xem được bản vẽ DWG hoặc DXF.');
    return this.drawing(await this.worker.requestDrawingView(f.id));
  }

  @Get('drawing-views/:id')
  async getDrawing(@Param('id', ParseUUIDPipe) id: string) {
    const v = await this.prisma.drawingView.findUnique({ where: { id } });
    if (!v) throw new NotFoundException('Không tìm thấy bản xem bản vẽ.');
    return this.drawing(v);
  }

  @Get('drawing-views/:id/data')
  async drawingData(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request, @Res() res: Response) {
    const v = await this.prisma.drawingView.findUnique({ where: { id } });
    if (!v?.storageKey || v.status !== 'DONE') throw new NotFoundException('Bản vẽ chưa chuyển xong.');
    return this.stream(req, res, v.storageKey, v.sourceSha256, 'application/dxf; charset=utf-8', v.outputSize);
  }

  // ----

  private async queueRead(modelId: string, by: string) {
    const last = await this.prisma.bimRead.findFirst({ where: { modelId }, orderBy: { seq: 'desc' } });
    if (last && (last.status === 'QUEUED' || last.status === 'RUNNING')) throw new ConflictException('Mô hình đang được đọc — chờ lần đọc này xong.');
    const m = await this.prisma.bimModel.findUniqueOrThrow({ where: { id: modelId } });
    const seq = (last?.seq ?? 0) + 1;
    const read = await this.prisma.bimRead.create({ data: { modelId, seq, code: `${m.code}-D${String(seq).padStart(2, '0')}`, createdById: by, stage: 'Đang chờ' } });
    this.worker.kick();
    return read;
  }

  private async eligible(project: string) {
    const dossiers = await this.prisma.designDossier.findMany({ where: { projectCode: project }, select: { id: true, name: true, discipline: true, revs: { where: { voidedAt: null }, select: { id: true, label: true } } } });
    const revOf = new Map(dossiers.flatMap((d) => d.revs.map((r) => [r.id, { rev: r, dossier: d }] as const)));
    const files = revOf.size ? await this.prisma.storedFile.findMany({ where: { ownerType: REV_OWNER, ownerId: { in: [...revOf.keys()] }, latest: true, deletedAt: null }, orderBy: { createdAt: 'desc' } }) : [];
    const ifc = files.filter((f) => IFC.test(f.name));
    const models = await this.prisma.bimModel.findMany({ where: { projectCode: project, fileId: { in: ifc.map((f) => f.id) } }, select: { id: true, fileId: true } });
    const modelOf = new Map(models.map((m) => [m.fileId, m.id]));
    return ifc.map((f) => {
      const x = revOf.get(f.ownerId)!;
      return { fileId: f.id, name: f.name, size: f.size, sha256: f.sha256, uploadedAt: f.createdAt, revId: x.rev.id, revLabel: x.rev.label, dossierId: x.dossier.id, dossierName: x.dossier.name, discipline: x.dossier.discipline, modelId: modelOf.get(f.id) ?? null };
    });
  }

  private async readableFile(id: string, req: AuthedRequest) {
    const f = await this.prisma.storedFile.findUnique({ where: { id } });
    if (!f || f.deletedAt) throw new NotFoundException('Không tìm thấy tệp.');
    if (f.ownerType !== REV_OWNER && !can(req.auth, 'pm.dossier.view')) throw new BadRequestException('Chỉ xem được tệp của hồ sơ thiết kế.');
    return f;
  }

  private async elementDetail(readId: string, e: Awaited<ReturnType<PrismaService['bimElement']['findFirst']>> & object) {
    const [t, s] = await Promise.all([
      this.prisma.bimElementType.findUnique({ where: { readId_no: { readId, no: e.typeNo } } }),
      e.storeyNo == null ? null : this.prisma.bimStorey.findUnique({ where: { readId_no: { readId, no: e.storeyNo } } }),
    ]);
    return { ...e, ifcClass: t?.ifcClass ?? '', family: t?.family ?? '', typeName: t?.typeName ?? '', storey: s?.name ?? null };
  }

  private async stream(req: Request, res: Response, key: string, etag: string, type: string, size: number | null) {
    const tag = `"${etag}"`;
    res.setHeader('ETag', tag);
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    if (req.headers['if-none-match'] === tag) return res.status(304).end();
    res.setHeader('Content-Type', type);
    if (size) res.setHeader('Content-Length', String(size));
    (await openFile(key)).pipe(res);
  }

  private model(m: { id: string; projectCode: string; code: string; name: string; disciplines: string[]; active: boolean; inactiveReason: string; fileId: string | null; fileName: string; ifcSchema: string; currentReadId: string | null; dossierId: string | null; revId: string | null }) {
    return { id: m.id, projectCode: m.projectCode, code: m.code, name: m.name, disciplines: m.disciplines, active: m.active, inactiveReason: m.inactiveReason, fileId: m.fileId, fileName: m.fileName, ifcSchema: m.ifcSchema, currentReadId: m.currentReadId, dossierId: m.dossierId, revId: m.revId };
  }

  private read(r: Omit<Awaited<ReturnType<PrismaService['bimRead']['findFirstOrThrow']>>, 'grids'>) {
    const seconds = r.startedAt && r.finishedAt ? Math.round((r.finishedAt.getTime() - r.startedAt.getTime()) / 100) / 10 : null;
    return {
      id: r.id, code: r.code, seq: r.seq, status: r.status, stage: r.stage, percent: r.percent, progressDone: r.progressDone, progressTotal: r.progressTotal,
      startedAt: r.startedAt, finishedAt: r.finishedAt, seconds, elements: r.nElements, withQto: r.nWithQto, geom: r.nGeom, geomFail: r.nGeomFail, geomInvalid: r.nGeomInvalid,
      closed: r.nClosed, storeys: r.nStoreys, types: r.nTypes, errorCode: r.errorCode, errorMessage: r.errorMessage, purgedAt: r.purgedAt, note: r.note,
      tool: r.toolVersion, threads: r.threads, peakRamMb: r.peakRamMb, ramLimitMb: r.ramLimitMb, secOpen: r.secOpen, secRead: r.secRead, secGeom: r.secGeom, secWrite: r.secWrite, secQuality: r.secQuality,
      ifcSchema: r.ifcSchema, lengthUnit: r.lengthUnit, createdById: r.createdById,
    };
  }

  private view(v: { id: string; code: string; fileId: string | null; status: string; percent: number; message: string; fileName: string; items: number | null; categories: number | null; seconds: number | null; peakRamMb: number | null; converter: string; formatVersion: string; errorMessage: string | null; sourceSha256: string }) {
    return { id: v.id, code: v.code, fileId: v.fileId, status: v.status, percent: v.percent, message: v.message, fileName: v.fileName, items: v.items, categories: v.categories, seconds: v.seconds, peakRamMb: v.peakRamMb, converter: v.converter, formatVersion: v.formatVersion, error: v.errorMessage, dataPath: v.status === 'DONE' ? `/api/web-views/${v.id}/data` : null };
  }

  private drawing(v: { id: string; code: string; status: string; message: string; fileName: string; sourceFormat: string; layers: unknown; nLayers: number | null; nEntities: number | null; units: unknown; extents: unknown; warnings: unknown; errorMessage: string | null; seconds: number | null; converter: string }) {
    return { id: v.id, code: v.code, status: v.status, message: v.message, fileName: v.fileName, format: v.sourceFormat, layers: v.layers, nLayers: v.nLayers, nEntities: v.nEntities, units: v.units, extents: v.extents, warnings: v.warnings, error: v.errorMessage, seconds: v.seconds, converter: v.converter, dataPath: v.status === 'DONE' ? `/api/drawing-views/${v.id}/data` : null };
  }
}

export function thresholdText(op: string, t: number | null) {
  const f = (x: number) => x.toLocaleString('vi-VN');
  return { GE: `Đạt khi ≥ ${f(t ?? 0)}%`, LE: `Đạt khi ≤ ${f(t ?? 0)}%`, EQ0: 'Đạt khi không có lỗi', SCHEMA: 'Đạt khi lược đồ là IFC2X3, IFC4 hoặc IFC4X3', MM: 'Đạt khi đơn vị dài là mm' }[op] ?? null;
}

interface SumRow { ifcClass: string; family: string; typeName: string; storey: string; material: string; elements: number; volume: unknown; surfaceArea: unknown; topArea: unknown; faceArea: unknown; bottomArea: unknown; sideArea: unknown; length: unknown; nModel: number; nGeom: number; nCount: number; nNone: number; typeNo: number | null }
const FIELDS = ['volume', 'surfaceArea', 'topArea', 'faceArea', 'bottomArea', 'sideArea', 'length'] as const;

/** Regroups summary rows; a column stays empty when none of its rows has a number. Pure. */
export function quantityRows(rows: SumRow[], group: Group, f: { cls?: string; storey?: string; material?: string; q?: string }) {
  const q = f.q?.trim().toLowerCase();
  const kept = rows.filter((r) => (!f.cls || r.ifcClass === f.cls) && (!f.storey || r.storey === f.storey) && (!f.material || r.material === f.material) && (!q || `${r.family} ${r.typeName} ${r.material}`.toLowerCase().includes(q)));
  const key = (r: SumRow) => ({ type_storey_material: [r.ifcClass, r.family, r.typeName, r.storey, r.material], type_storey: [r.ifcClass, r.family, r.typeName, r.storey], type: [r.ifcClass, r.family, r.typeName], storey: [r.storey] })[group].join('\u0000');
  const out = new Map<string, Record<string, unknown> & { elements: number; nModel: number; nGeom: number; nCount: number; nNone: number }>();
  const totals: Record<string, number | null> = Object.fromEntries(FIELDS.map((k) => [k, null]));
  let elements = 0;
  for (const r of kept) {
    const k = key(r);
    let g = out.get(k);
    if (!g) out.set(k, (g = { key: k, ifcClass: group === 'storey' ? '' : r.ifcClass, family: group === 'storey' ? '' : r.family, typeName: group === 'storey' ? '' : r.typeName, storey: group === 'type' ? '' : r.storey, material: group === 'type_storey_material' ? r.material : '', closed: r.nCount > 0 && r.nCount === r.elements && r.nGeom + r.nModel === 0, elements: 0, nModel: 0, nGeom: 0, nCount: 0, nNone: 0, ...Object.fromEntries(FIELDS.map((x) => [x, null])) }));
    g.elements += r.elements; g.nModel += r.nModel; g.nGeom += r.nGeom; g.nCount += r.nCount; g.nNone += r.nNone;
    elements += r.elements;
    for (const x of FIELDS) {
      const v = r[x] == null ? null : Number(r[x]);
      if (v == null) continue;
      g[x] = ((g[x] as number | null) ?? 0) + v;
      totals[x] = (totals[x] ?? 0) + v;
    }
  }
  return { rows: [...out.values()], totals: { ...totals, elements } };
}
