import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { can } from '@home/auth';
import { body, fold, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsObject, IsOptional, IsString, Length } from 'class-validator';
import type { Response } from 'express';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError } from '../common/list';
import type { BalanceSheetReport } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { ASSET_FIELDS, BS_FIELDS, bsSummary, SOURCE_FIELDS } from './balance-sheets';
import { amountOf, dateOf, readRows, writeSheet } from './sheets';

const AMOUNT = /^-?\d{1,18}$/;

class SheetFields {
  @IsOptional() @IsString() @Length(1, 20) entityCode?: string;
  @IsOptional() @IsDateString({ strict: true }) reportDate?: string;
  @IsOptional() @IsObject() data?: Record<string, string>;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) sourceFile?: string;
}

class CreateSheet extends SheetFields {
  @IsString() @Length(1, 20) declare entityCode: string;
  @IsDateString({ strict: true }) declare reportDate: string;
}

const toBig = (data: unknown) => Object.fromEntries(Object.entries((data ?? {}) as Record<string, string>).map(([k, v]) => [k, BigInt(v)]));

/** FIN-26 «Bảng CĐKT»: each legal entity's actual balance sheet per report day, typed in or brought in from Excel. */
@Controller('finance/balance-sheets')
export class BalanceSheetsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @Need('fin.view', 'fin.cash', 'fin.budget')
  async list(@Query() q: Record<string, string | undefined>, @Req() req: AuthedRequest) {
    const y = Number(q.year), m = Number(q.month);
    const range = y ? (m ? { gte: new Date(Date.UTC(y, m - 1, 1)), lt: new Date(Date.UTC(y, m, 1)) } : { gte: new Date(Date.UTC(y, 0, 1)), lt: new Date(Date.UTC(y + 1, 0, 1)) }) : undefined;
    const entities = q.entity ? q.entity.split(',').filter(Boolean) : undefined;
    const rows = await this.prisma.balanceSheetReport.findMany({ where: { ...(range && { reportDate: range }), ...(entities && { entityCode: { in: entities } }) }, orderBy: [{ reportDate: 'desc' }, { entityCode: 'asc' }], take: 1000 });
    const names = new Map((await this.prisma.legalEntity.findMany({ select: { code: true, name: true } })).map((e) => [e.code, e.name]));
    const text = q.q?.trim() ? fold(q.q.trim()) : '';
    const all = rows.map((r) => this.out(r, names)).filter((r) => !text || fold(`${r.entityCode} ${r.entityName}`).includes(text));
    // Consolidated: what entities owe each other is taken out of both sides, as the Khối's page does.
    const t = all.reduce((a, r) => ({ assets: a.assets + BigInt(r.summary.totalAssets), liabilities: a.liabilities + BigInt(r.summary.liabilities), equity: a.equity + BigInt(r.summary.equity), ar: a.ar + BigInt(r.summary.receivablesInternal), ap: a.ap + BigInt(r.summary.payablesInternal) }), { assets: 0n, liabilities: 0n, equity: 0n, ar: 0n, ap: 0n });
    const assets = t.assets - t.ar, liabilities = t.liabilities - t.ap;
    const page = Math.max(0, Number(q.page) || 0), size = Math.min(100, Math.max(1, Number(q.size) || 20));
    return {
      items: all.slice(page * size, page * size + size), total: all.length, canEdit: can(req.auth, 'fin.cash', 'fin.budget'),
      consolidated: { assets: assets.toString(), liabilities: liabilities.toString(), equity: t.equity.toString(), difference: (assets - liabilities - t.equity).toString() },
      fields: { assets: ASSET_FIELDS, sources: SOURCE_FIELDS },
    };
  }

  @Get('import/template')
  async template(@Res() res: Response) {
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent('Mau-bang-can-doi-ke-toan.xlsx')}`);
    const columns = ['Pháp nhân', 'Ngày báo cáo', ...[...BS_FIELDS.values()]];
    res.send(await writeSheet('Bảng CĐKT', columns.map((c) => ({ header: c, key: c, width: c.length > 20 ? 30 : 16 })), [{ 'Pháp nhân': 'Mã pháp nhân', 'Ngày báo cáo': '31/12/2026' }]));
  }

  /** One row per legal entity and report day; a later file for the same day replaces the figures, as theirs. */
  @Post('import/preview')
  @HttpCode(200)
  @Need('fin.cash', 'fin.budget')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  async preview(@UploadedFile() upload: Express.Multer.File | undefined) {
    return { rows: (await this.read(upload)).map((r) => ({ row: r.row, status: r.errors.length ? 'error' : 'ok', errors: r.errors, labels: { entity: r.entityCode || undefined, month: r.reportDate ?? undefined, content: 'Bảng cân đối kế toán', amount: r.total } })) };
  }

  @Post('import/commit')
  @HttpCode(200)
  @Need('fin.cash', 'fin.budget')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  async commit(@UploadedFile() upload: Express.Multer.File | undefined, @Body('rows') rows: string, @Req() req: AuthedRequest) {
    const wanted = new Set(String(rows ?? '').split(',').map(Number).filter(Boolean));
    let created = 0;
    const failed: { row: number; message: string }[] = [];
    for (const r of (await this.read(upload)).filter((x) => wanted.has(x.row))) {
      if (r.errors.length) { failed.push({ row: r.row, message: r.errors.join(' · ') }); continue; }
      await this.upsert(r.entityCode, r.reportDate!, r.data, upload!.originalname, req.auth.sub);
      created++;
    }
    return { created, failed };
  }

  @Get(':id')
  @Need('fin.view', 'fin.cash', 'fin.budget')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    const names = new Map((await this.prisma.legalEntity.findMany({ select: { code: true, name: true } })).map((e) => [e.code, e.name]));
    return { ...this.out(await this.sheet(id), names), fields: { assets: ASSET_FIELDS, sources: SOURCE_FIELDS } };
  }

  @Post()
  @Need('fin.cash', 'fin.budget')
  async create(@Body(body(CreateSheet)) dto: CreateSheet, @Req() req: AuthedRequest) {
    await this.checkEntity(dto.entityCode);
    return this.upsert(dto.entityCode, dto.reportDate, this.data(dto.data), dto.sourceFile ?? '', req.auth.sub);
  }

  @Patch(':id')
  @Need('fin.cash', 'fin.budget')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(SheetFields)) dto: SheetFields) {
    await this.sheet(id);
    if (dto.entityCode) await this.checkEntity(dto.entityCode);
    return this.prisma.balanceSheetReport.update({
      where: { id }, data: { ...(dto.entityCode && { entityCode: dto.entityCode }), ...(dto.reportDate && { reportDate: new Date(dto.reportDate) }), ...(dto.data && { data: this.json(this.data(dto.data)) }), ...(dto.sourceFile !== undefined && { sourceFile: dto.sourceFile }) },
    }).catch((e) => friendlyWriteError(e, { unique: 'Pháp nhân đã có Bảng CĐKT của ngày báo cáo này.' }));
  }

  @Delete(':id')
  @Need('fin.cash', 'fin.budget')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.sheet(id);
    await this.prisma.balanceSheetReport.delete({ where: { id } });
    return { ok: true };
  }

  private out(r: BalanceSheetReport, names: Map<string, string>) {
    const s = bsSummary(toBig(r.data));
    return {
      id: r.id, entityCode: r.entityCode, entityName: names.get(r.entityCode) ?? r.entityCode, reportDate: day(r.reportDate)!, sourceFile: r.sourceFile, updatedAt: r.updatedAt,
      data: r.data as Record<string, string>, summary: Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.toString()])) as Record<keyof typeof s, string>,
    };
  }

  private data(raw: Record<string, string> | undefined) {
    const out: Record<string, bigint> = {};
    for (const [k, v] of Object.entries(raw ?? {})) {
      if (!BS_FIELDS.has(k)) throw new BadRequestException(`Chỉ tiêu «${k}» không có trong Bảng CĐKT.`);
      if (!AMOUNT.test(String(v))) throw new BadRequestException(`${BS_FIELDS.get(k)}: số tiền là số nguyên.`);
      out[k] = BigInt(v);
    }
    return out;
  }

  private json(data: Record<string, bigint>) {
    return Object.fromEntries(Object.entries(data).filter(([, v]) => v !== 0n).map(([k, v]) => [k, v.toString()]));
  }

  private upsert(entityCode: string, reportDate: string, data: Record<string, bigint>, sourceFile: string, by: string) {
    const on = new Date(reportDate);
    return this.prisma.balanceSheetReport.upsert({
      where: { entityCode_reportDate: { entityCode, reportDate: on } },
      create: { entityCode, reportDate: on, data: this.json(data), sourceFile, createdById: by },
      update: { data: this.json(data), sourceFile },
    });
  }

  private async sheet(id: string) {
    const r = await this.prisma.balanceSheetReport.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Không tìm thấy Bảng CĐKT.');
    return r;
  }

  private async checkEntity(code: string) {
    if (!(await this.prisma.legalEntity.findUnique({ where: { code } }))) throw new BadRequestException('Không tìm thấy pháp nhân.');
  }

  private async read(upload: Express.Multer.File | undefined) {
    if (!upload) throw new BadRequestException('Chọn file Excel.');
    const raw = await readRows(upload.buffer).catch(() => { throw new BadRequestException('File không đọc được; dùng file mẫu .xlsx.'); });
    const entities = await this.prisma.legalEntity.findMany({ select: { code: true, name: true } });
    const byLabel = new Map([...BS_FIELDS].map(([k, label]) => [label.toLowerCase(), k]));
    return raw.map((r, i) => {
      const errors: string[] = [];
      const entityText = (r['pháp nhân'] ?? '').trim();
      const entity = entities.find((e) => e.code.toLowerCase() === entityText.toLowerCase() || fold(e.name) === fold(entityText));
      if (!entity) errors.push(entityText ? `Không tìm thấy pháp nhân «${entityText}»` : 'Thiếu pháp nhân');
      const reportDate = dateOf(r['ngày báo cáo'] ?? '');
      if (!reportDate) errors.push('Ngày báo cáo ghi dd/mm/yyyy');
      const data: Record<string, bigint> = {};
      for (const [label, value] of Object.entries(r)) {
        const key = byLabel.get(label);
        if (!key || !value) continue;
        const a = amountOf(value);
        if (a === null) errors.push(`${BS_FIELDS.get(key)}: không đọc được số tiền`);
        else data[key] = BigInt(a);
      }
      return { row: i + 2, errors, entityCode: entity?.code ?? '', reportDate, data, total: Number(bsSummary(data).totalAssets) };
    });
  }
}
