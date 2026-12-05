import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { amountOf, readRows } from '../finance/sheets';
import type { Prisma, SaleBulkDeal } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { BAN_HEAD, GROUPS, isBan } from './ban';
import { banWide } from './ban-rules';
import { big, holdersOf, nextCode, vnToday } from './common';
import { money } from './deal';
import { namesOf } from './leads';

export const BULK_RULE = 'SALE_BULK_BAN';
const FINANCE = ['HOME-FIN-01', 'HOME-FIN-02'];

class LedgerLine {
  @Transform(trim) @IsString() @Length(1, 60) unitCode!: string;
  @IsInt() @Min(0) @Max(1e14) cost!: number;
}
class CheckFields {
  @IsOptional() @IsDateString({ strict: true }) asOf?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(5000) @ValidateNested({ each: true }) @Type(() => LedgerLine) lines?: LedgerLine[];
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}
class CheckDto extends CheckFields {
  @IsString() @Length(1, 20) projectCode!: string;
  @IsDateString({ strict: true }) declare asOf: string;
}
class FinanceDto {
  @Transform(lines) @IsString() @Length(2, 2000) note!: string;
}
class CompDto {
  @IsIn(GROUPS) group!: string;
  @Transform(trim) @IsString() @Length(2, 200) source!: string;
  @Transform(trim) @IsString() @Length(2, 300) place!: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(1) @Max(100_000) area!: number;
  /** Price per m² before VAT. */
  @IsInt() @Min(1) @Max(1e12) price!: number;
  @IsDateString({ strict: true }) on!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 500) note?: string;
}
class CompsDto {
  @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => CompDto) comps!: CompDto[];
}
class BulkItem {
  @IsUUID() unitId!: string;
  @IsInt() @Min(1) @Max(1e14) price!: number;
}
class BulkFields {
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => BulkItem) items?: BulkItem[];
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) terms?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(5, 2000) reason?: string;
}
class BulkDto extends BulkFields {
  @IsString() @Length(1, 20) projectCode!: string;
  @IsUUID() customerId!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => BulkItem) declare items: BulkItem[];
  @Transform(lines) @IsString() @Length(5, 2000) declare reason: string;
}

/** An approved price of its own for this customer and unit, still valid (QT-02 (a)); null otherwise. */
export async function bulkPrice(db: PrismaService, customerId: string, unitId: string): Promise<bigint | null> {
  const today = new Date(vnToday());
  const deals = await db.saleBulkDeal.findMany({ where: { customerId, status: 'APPROVED', validUntil: { gte: today } } });
  for (const d of deals) {
    const item = (d.items as unknown as BulkItem[]).find((i) => i.unitId === unitId);
    if (item) return BigInt(item.price);
  }
  return null;
}

/** QT-01 step 2 (stock against the ledger), QT-02 step 1 (market prices for a round) and QT-02 (a) (one customer, several units). */
@Controller('sale/ban-stock')
@UseGuards(AccessTokenGuard)
export class SaleBanStockController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {
    approvals.onApproved(BULK_RULE, async (r) => {
      const days = (await banWide(this.prisma)).ops.bulkValidDays;
      await this.prisma.saleBulkDeal.updateMany({ where: { approvalRequestId: r.id, status: 'IN_APPROVAL' }, data: { status: 'APPROVED', approvedAt: new Date(), validUntil: new Date(addDays(vnToday(), days)) } });
    });
  }

  @Get('checks')
  @Need('sale.ban', 'sale.confirm', 'sale.receipts')
  async checks(@Query('project') project: string | undefined) {
    const rows = await this.prisma.saleStockCheck.findMany({ where: project ? { projectCode: project } : {}, orderBy: { createdAt: 'desc' }, take: 200 });
    return { items: rows.map((c) => ({ ...c, asOf: day(c.asOf), lineCount: (c.lines as unknown[]).length, lines: undefined })) };
  }

  /** The reconciliation sheet: units in the ledger the system lacks, units the ledger lacks, and costs that differ. */
  @Get('checks/:id')
  @Need('sale.ban', 'sale.confirm', 'sale.receipts')
  async check(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const c = await this.findCheck(id);
    const ledger = c.lines as unknown as LedgerLine[];
    const units = await this.prisma.saleUnit.findMany({ where: { projectCode: c.projectCode, status: { notIn: ['CONTRACTED', 'HANDED_OVER', 'TITLED'] } }, select: { id: true, code: true, status: true } });
    const costs = new Map((await this.prisma.saleUnitCost.findMany({ where: { unitId: { in: units.map((u) => u.id) } } })).map((x) => [x.unitId, big(x.cost)]));
    const byCode = new Map(units.map((u) => [u.code.toUpperCase(), u]));
    const seen = new Set<string>();
    const diffs: { unitCode: string; kind: string; ledgerCost: string | null; systemCost: string | null }[] = [];
    for (const l of ledger) {
      const key = l.unitCode.toUpperCase();
      seen.add(key);
      const u = byCode.get(key);
      if (!u) diffs.push({ unitCode: l.unitCode, kind: 'NOT_IN_SYSTEM', ledgerCost: String(l.cost), systemCost: null });
      else if (costs.get(u.id) !== BigInt(l.cost)) diffs.push({ unitCode: u.code, kind: 'COST', ledgerCost: String(l.cost), systemCost: costs.get(u.id)?.toString() ?? null });
    }
    for (const u of units) if (!seen.has(u.code.toUpperCase())) diffs.push({ unitCode: u.code, kind: 'NOT_IN_LEDGER', ledgerCost: null, systemCost: costs.get(u.id)?.toString() ?? null });
    const finance = (req.auth.positions ?? []).some((p) => FINANCE.includes(p)) && can(req.auth, 'sale.receipts');
    return {
      ...c, asOf: day(c.asOf), lines: ledger, diffs, matched: ledger.length - diffs.filter((d) => d.kind !== 'NOT_IN_LEDGER').length, systemCount: units.length,
      can: { edit: can(req.auth, 'sale.confirm') && c.status === 'DRAFT', send: can(req.auth, 'sale.confirm') && c.status === 'DRAFT', confirm: finance && c.status === 'SENT' },
    };
  }

  @Post('checks')
  @Need('sale.confirm')
  async createCheck(@Body(body(CheckDto)) dto: CheckDto, @Req() req: AuthedRequest) {
    if (!(await isBan(this.prisma, dto.projectCode))) throw new BadRequestException('Chọn dự án do Ban phụ trách.');
    return this.prisma.saleStockCheck.create({ data: { code: await nextCode(this.prisma.saleStockCheck, 'DCTK'), projectCode: dto.projectCode, asOf: new Date(dto.asOf), lines: (dto.lines ?? []) as unknown as Prisma.InputJsonValue, note: dto.note ?? '', createdById: req.auth.sub } });
  }

  @Patch('checks/:id')
  @Need('sale.confirm')
  async editCheck(@Param('id', ParseUUIDPipe) id: string, @Body(body(CheckFields)) dto: CheckFields) {
    const c = await this.findCheck(id);
    if (c.status !== 'DRAFT') throw new ConflictException('Bảng đã gửi Tài chính, không sửa được.');
    return this.prisma.saleStockCheck.update({ where: { id }, data: { ...(dto.asOf && { asOf: new Date(dto.asOf) }), ...(dto.lines && { lines: dto.lines as unknown as Prisma.InputJsonValue }), ...(dto.note !== undefined && { note: dto.note }) } });
  }

  /** The finance sheet as Excel: a «Mã căn» column and a «Giá vốn» column; it replaces the lines. */
  @Post('checks/:id/import')
  @HttpCode(200)
  @Need('sale.confirm')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  async importCheck(@Param('id', ParseUUIDPipe) id: string, @UploadedFile() upload: Express.Multer.File | undefined) {
    const c = await this.findCheck(id);
    if (c.status !== 'DRAFT') throw new ConflictException('Bảng đã gửi Tài chính, không sửa được.');
    if (!upload || !upload.originalname.toLowerCase().endsWith('.xlsx')) throw new BadRequestException('Chọn tệp .xlsx có cột «Mã căn» và «Giá vốn».');
    let rows: Record<string, string>[];
    try { rows = await readRows(upload.buffer); } catch { throw new BadRequestException('Không đọc được tệp Excel.'); }
    if (!rows.length || !('mã căn' in rows[0]!) || !('giá vốn' in rows[0]!)) throw new BadRequestException('Tệp cần cột «Mã căn» và «Giá vốn».');
    const out: LedgerLine[] = [];
    const errors: string[] = [];
    rows.forEach((r, i) => {
      const code = (r['mã căn'] ?? '').trim();
      if (!code) return;
      const cost = amountOf(r['giá vốn'] ?? '');
      if (cost === null) errors.push(`Dòng ${i + 2}: giá vốn không đọc được`);
      else out.push({ unitCode: code, cost: Number(cost) });
    });
    if (errors.length) throw new BadRequestException(errors.slice(0, 10).join('; '));
    await this.prisma.saleStockCheck.update({ where: { id }, data: { lines: out as unknown as Prisma.InputJsonValue } });
    return { lines: out.length };
  }

  @Delete('checks/:id')
  @Need('sale.confirm')
  async removeCheck(@Param('id', ParseUUIDPipe) id: string) {
    const c = await this.findCheck(id);
    if (c.status !== 'DRAFT') throw new ConflictException('Bảng đã gửi Tài chính là hồ sơ lưu, không xoá được.');
    await this.prisma.saleStockCheck.delete({ where: { id } });
    return { ok: true };
  }

  /** Sent to finance, who answers within the set days. */
  @Post('checks/:id/send')
  @HttpCode(200)
  @Need('sale.confirm')
  async sendCheck(@Param('id', ParseUUIDPipe) id: string) {
    const c = await this.findCheck(id);
    if (c.status !== 'DRAFT') throw new ConflictException('Bảng đã gửi.');
    if (!(c.lines as unknown[]).length) throw new BadRequestException('Nhập hoặc nạp số liệu sổ kế toán trước khi gửi.');
    const saved = await this.prisma.saleStockCheck.update({ where: { id }, data: { status: 'SENT' } });
    const days = (await banWide(this.prisma)).ops.stockCheckDays;
    await this.notifications.notify(await holdersOf(this.prisma, ...FINANCE), { title: `Ban Dự án Kinh doanh gửi bảng đối chiếu tồn kho dự án ${c.projectCode}`, body: `Xác nhận chênh lệch trong ${days} ngày`, link: `/ton-kho-ban?tab=reconcile&id=${id}` });
    return saved;
  }

  @Post('checks/:id/confirm')
  @HttpCode(200)
  @Need('sale.receipts')
  async confirmCheck(@Param('id', ParseUUIDPipe) id: string, @Body(body(FinanceDto)) dto: FinanceDto, @Req() req: AuthedRequest) {
    if (!(req.auth.positions ?? []).some((p) => FINANCE.includes(p))) throw new ForbiddenException('Phòng Tài chính Kế toán xác nhận đối chiếu.');
    const c = await this.findCheck(id);
    if (c.status !== 'SENT') throw new ConflictException('Bảng chưa gửi hoặc đã xác nhận.');
    const saved = await this.prisma.saleStockCheck.update({ where: { id }, data: { status: 'CONFIRMED', financeById: req.auth.sub, financeAt: new Date(), financeNote: dto.note } });
    await this.notifications.notify([c.createdById, ...(await holdersOf(this.prisma, BAN_HEAD))], { title: `Tài chính đã xác nhận đối chiếu tồn kho dự án ${c.projectCode}`, body: dto.note, link: `/ton-kho-ban?tab=reconcile&id=${id}` });
    return saved;
  }

  /** QT-02 step 1: the market prices compared for a round, and per group their average against the round's list prices. */
  @Get('comps/:listId')
  @Need('sale.view')
  async comps(@Param('listId', ParseUUIDPipe) listId: string, @Req() req: AuthedRequest) {
    const list = await this.prisma.salePriceList.findUnique({ where: { id: listId }, include: { items: { include: { unit: { select: { group: true, floorArea: true, landArea: true } } } } } });
    if (!list) throw new NotFoundException('Không tìm thấy bảng giá.');
    const comps = list.marketComps as unknown as CompDto[];
    const need = (await banWide(this.prisma)).ops.marketComps;
    const groups = GROUPS.map((g) => {
      const mine = comps.filter((c) => c.group === g);
      const priced = list.items.filter((i) => i.unit.group === g && Number(i.unit.floorArea ?? i.unit.landArea ?? 0) > 0);
      const area = priced.reduce((s, i) => s + Number(i.unit.floorArea ?? i.unit.landArea), 0);
      return {
        group: g, comps: mine.length, enough: mine.length >= need,
        market: mine.length ? Math.round(mine.reduce((s, c) => s + c.price, 0) / mine.length) : null,
        proposed: area ? Math.round(priced.reduce((s, i) => s + Number(i.price), 0) / area) : null,
      };
    }).filter((g) => g.comps || g.proposed);
    return { comps, groups, need, canEdit: list.status === 'DRAFT' && can(req.auth, 'sale.ban', 'sale.deal', 'sale.confirm') && (await isBan(this.prisma, list.projectCode)) };
  }

  @Put('comps/:listId')
  @Need('sale.ban', 'sale.deal', 'sale.confirm')
  async saveComps(@Param('listId', ParseUUIDPipe) listId: string, @Body(body(CompsDto)) dto: CompsDto, @Req() req: AuthedRequest) {
    const list = await this.prisma.salePriceList.findUnique({ where: { id: listId } });
    if (!list) throw new NotFoundException('Không tìm thấy bảng giá.');
    if (!(await isBan(this.prisma, list.projectCode))) throw new BadRequestException('Bảng so sánh giá thị trường dùng cho dự án của Ban.');
    if (list.status !== 'DRAFT') throw new ConflictException('Bảng giá đã trình, không sửa bảng so sánh được.');
    await this.prisma.salePriceList.update({ where: { id: listId }, data: { marketComps: dto.comps.map((c) => ({ ...c, note: c.note ?? '' })) as unknown as Prisma.InputJsonValue } });
    return this.comps(listId, req);
  }

  @Get('bulk')
  @Need('sale.view')
  async bulks(@Query('project') project: string | undefined, @Req() req: AuthedRequest) {
    await this.releaseBulk();
    const rows = await this.prisma.saleBulkDeal.findMany({ where: project ? { projectCode: project } : {}, orderBy: { createdAt: 'desc' }, take: 300 });
    const customers = new Map((await this.prisma.saleCustomer.findMany({ where: { id: { in: rows.map((r) => r.customerId) } }, select: { id: true, code: true, name: true } })).map((c) => [c.id, c]));
    const unitIds = rows.flatMap((r) => (r.items as unknown as BulkItem[]).map((i) => i.unitId));
    const units = new Map((await this.prisma.saleUnit.findMany({ where: { id: { in: unitIds } }, select: { id: true, code: true } })).map((u) => [u.id, u.code]));
    const names = await namesOf(this.prisma, rows.map((r) => r.createdById));
    return {
      items: rows.map((r) => ({ ...this.bulkView(r), customer: customers.get(r.customerId)?.name ?? '', customerCode: customers.get(r.customerId)?.code ?? '', units: (r.items as unknown as BulkItem[]).map((i) => ({ ...i, code: units.get(i.unitId) ?? '' })), by: names.get(r.createdById) ?? '' })),
      canEdit: can(req.auth, 'sale.ban'), bulkUnits: (await banWide(this.prisma)).ops.bulkUnits,
    };
  }

  /** The Giám đốc Ban's own price plan for one customer buying several units; it is not held to the retail band. */
  @Post('bulk')
  @Need('sale.ban')
  async createBulk(@Body(body(BulkDto)) dto: BulkDto, @Req() req: AuthedRequest) {
    await this.checkBulk(dto.projectCode, dto.customerId, dto.items);
    return this.bulkView(await this.prisma.saleBulkDeal.create({ data: { code: await nextCode(this.prisma.saleBulkDeal, 'GL'), projectCode: dto.projectCode, customerId: dto.customerId, items: dto.items as unknown as Prisma.InputJsonValue, terms: dto.terms ?? '', reason: dto.reason, createdById: req.auth.sub } }));
  }

  @Patch('bulk/:id')
  @Need('sale.ban')
  async editBulk(@Param('id', ParseUUIDPipe) id: string, @Body(body(BulkFields)) dto: BulkFields) {
    const d = await this.findBulk(id);
    if (d.status !== 'DRAFT') throw new ConflictException('Phương án đã trình, không sửa được.');
    if (dto.items) await this.checkBulk(d.projectCode, d.customerId, dto.items);
    return this.bulkView(await this.prisma.saleBulkDeal.update({ where: { id }, data: { ...(dto.items && { items: dto.items as unknown as Prisma.InputJsonValue }), ...(dto.terms !== undefined && { terms: dto.terms }), ...(dto.reason && { reason: dto.reason }) } }));
  }

  @Delete('bulk/:id')
  @Need('sale.ban')
  async removeBulk(@Param('id', ParseUUIDPipe) id: string) {
    const d = await this.findBulk(id);
    if (d.status !== 'DRAFT') throw new ConflictException('Phương án đã trình là hồ sơ lưu, không xoá được.');
    await this.prisma.saleBulkDeal.delete({ where: { id } });
    return { ok: true };
  }

  @Post('bulk/:id/submit')
  @HttpCode(200)
  @Need('sale.ban')
  async submitBulk(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const d = await this.findBulk(id);
    if (d.status !== 'DRAFT') throw new ConflictException('Phương án đã trình.');
    const items = d.items as unknown as BulkItem[];
    await this.checkBulk(d.projectCode, d.customerId, items);
    const total = items.reduce((s, i) => s + BigInt(i.price), 0n);
    const c = await this.prisma.saleCustomer.findUnique({ where: { id: d.customerId }, select: { name: true } });
    const request = await this.approvals.submit({ ruleCode: BULK_RULE, docRef: `SALE_BULK_BAN/${d.code}`, title: `${d.code} · ${c?.name ?? ''} mua ${items.length} sản phẩm dự án ${d.projectCode}, tổng ${money(total)} trước thuế`.slice(0, 300), link: `/ton-kho-ban?tab=bulk`, amount: Number(total), projectCode: d.projectCode, createdById: req.auth.sub, payload: { bulkId: d.id } });
    return this.bulkView(await this.prisma.saleBulkDeal.update({ where: { id }, data: { status: 'IN_APPROVAL', approvalRequestId: request.id } }));
  }

  private async checkBulk(projectCode: string, customerId: string, items: BulkItem[]) {
    if (!(await isBan(this.prisma, projectCode))) throw new BadRequestException('Chọn dự án do Ban phụ trách.');
    const r = (await banWide(this.prisma)).ops;
    if (new Set(items.map((i) => i.unitId)).size !== items.length) throw new BadRequestException('Mỗi sản phẩm một dòng.');
    if (items.length < r.bulkUnits) throw new BadRequestException(`Giá riêng áp dụng khi khách mua từ ${r.bulkUnits} sản phẩm.`);
    if (!(await this.prisma.saleCustomer.findUnique({ where: { id: customerId } }))) throw new BadRequestException('Không tìm thấy khách hàng.');
    const units = await this.prisma.saleUnit.findMany({ where: { id: { in: items.map((i) => i.unitId) }, projectCode }, select: { status: true, code: true } });
    if (units.length !== items.length) throw new BadRequestException('Có sản phẩm không thuộc dự án.');
    const taken = units.filter((u) => !['AVAILABLE', 'RESERVED', 'LEASED'].includes(u.status));
    if (taken.length) throw new ConflictException(`Sản phẩm ${taken.map((u) => u.code).join(', ')} không còn để bán.`);
  }

  private async releaseBulk() {
    const held = await this.prisma.saleBulkDeal.findMany({ where: { status: 'IN_APPROVAL' }, select: { approvalRequestId: true } });
    const gone = [...(await lapsed(this.prisma, held.map((h) => h.approvalRequestId))).keys()];
    if (gone.length) await this.prisma.saleBulkDeal.updateMany({ where: { approvalRequestId: { in: gone } }, data: { status: 'REJECTED' } });
  }

  private bulkView(d: SaleBulkDeal) {
    return { ...d, validUntil: day(d.validUntil), total: (d.items as unknown as BulkItem[]).reduce((s, i) => s + i.price, 0) };
  }

  private async findCheck(id: string) {
    const c = await this.prisma.saleStockCheck.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Không tìm thấy bảng đối chiếu.');
    return c;
  }

  private async findBulk(id: string) {
    const d = await this.prisma.saleBulkDeal.findUnique({ where: { id } });
    if (!d) throw new NotFoundException('Không tìm thấy phương án giá.');
    return d;
  }
}
