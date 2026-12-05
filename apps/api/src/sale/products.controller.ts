import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, searchText, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsObject, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError, pageArgs, paged, searchWhere, type ListQuery } from '../common/list';
import type { Prisma, PrismaClient, SaleOwner, SaleUnitStatus } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { LEGAL_LABEL } from './ban';
import { agentOf, opened, UNIT_STATUS_LABEL } from './common';
import { CRM_RULES, MONEY_RULES, OPS_RULES } from './ban-rules';
import { CARE_RULES, cleanRules, LEASE_RULES, rulesOf } from './lease';
import { asSource, khoiProjects, khoiScope, onBoard, unitIn } from './khoi-scope';

export const UNIT_KINDS = ['Căn hộ', 'Nhà liền kề', 'Biệt thự', 'Shophouse', 'Đất nền', 'Nhà ở xã hội', 'Văn phòng', 'Ki-ốt'] as const;
const STATUSES = Object.keys(UNIT_STATUS_LABEL) as SaleUnitStatus[];

/**
 * SL-02: the conditions of Luật Kinh doanh bất động sản 2023 Điều 24–26 for selling homes built in the future.
 * Written in on a project's first visit; Pháp chế adds, edits or drops lines to fit the project.
 */
const LAUNCH_DEFAULTS: [title: string, basis: string][] = [
  ['Giấy tờ về quyền sử dụng đất (quyết định giao đất, cho thuê đất)', 'Luật KDBĐS 2023 Điều 24 khoản 1'],
  ['Hồ sơ dự án, thiết kế bản vẽ thi công được phê duyệt, giấy phép xây dựng', 'Luật KDBĐS 2023 Điều 24 khoản 1'],
  ['Biên bản nghiệm thu hoàn thành phần móng (nhà chung cư) hoặc hạ tầng kỹ thuật tương ứng theo tiến độ', 'Luật KDBĐS 2023 Điều 24 khoản 1'],
  ['Không thế chấp dự án, hoặc đã giải chấp / bên nhận thế chấp đồng ý', 'Luật KDBĐS 2023 Điều 24 khoản 4'],
  ['Hợp đồng bảo lãnh nghĩa vụ tài chính với ngân hàng', 'Luật KDBĐS 2023 Điều 26'],
  ['Văn bản của Sở Xây dựng thông báo nhà ở đủ điều kiện được bán', 'Luật KDBĐS 2023 Điều 24 khoản 2'],
];

class UnitDto {
  @IsString() @Length(1, 20) projectCode!: string;
  @IsOptional() @IsString() @Length(1, 40) workCode?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 80) block?: string;
  @IsOptional() @IsInt() @Min(-5) @Max(200) floor?: number | null;
  @Transform(trim) @IsString() @Length(1, 40) code!: string;
  @IsIn(UNIT_KINDS) kind!: string;
  @IsOptional() @IsInt() @Min(0) @Max(20) bedrooms?: number | null;
  @IsOptional() @IsNumber() @Min(0) @Max(100_000) landArea?: number | null;
  @IsOptional() @IsNumber() @Min(0) @Max(100_000) floorArea?: number | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 50) direction?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) view?: string;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000_000_000) listPrice?: number | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
  /** Their price build-up: base price per m² of net area before VAT; the rest is worked out from it. */
  @IsOptional() @IsInt() @Min(0) @Max(10_000_000_000) basePrice?: number | null;
  @IsOptional() @IsNumber() @Min(0) @Max(100) vatPct?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000_000_000) maintFee?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000_000_000) finishValue?: number | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 40) position?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 50) doorDir?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 50) balconyDir?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 80) handoverPlan?: string;
}

/** Their rule: with a base price, pre-tax = base × net area, tax at the VAT rate, maintenance 2 % of pre-tax unless typed, total = after tax + maintenance + finishing. */
export function priceBuild(base: number, area: number, vatPct: number, maint: number | null, finish: number) {
  const pretax = Math.round(base * area);
  const tax = Math.round((pretax * vatPct) / 100);
  const fee = maint ?? Math.round(pretax * 0.02);
  return { pretax, taxAmount: tax, priceNet: pretax + tax, maintFee: fee, totalPrice: pretax + tax + fee + finish };
}

class LaunchDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(2000) @IsUUID('all', { each: true }) unitIds!: string[];
}

class BlockDto {
  @IsBoolean() blocked!: boolean;
}

class BandsDto {
  @IsNumber() @Min(0) @Max(50) A!: number;
  @IsNumber() @Min(0) @Max(50) B!: number;
  @IsNumber() @Min(0) @Max(50) C!: number;
  @IsNumber() @Min(0) @Max(50) D!: number;
}

class SettingDto {
  @IsInt() @Min(1) @Max(24 * 30) holdHours!: number;
  @IsInt() @Min(0) @Max(10_000_000_000) holdAmount!: number;
  @IsInt() @Min(0) @Max(90) graceDays!: number;
  @IsNumber() @Min(0) @Max(1) lateRatePerDay!: number;
  @IsInt() @Min(1) @Max(20) commissionAfter!: number;
  @IsNumber() @Min(0) @Max(10) staffCommission!: number;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) account?: string;
  @IsOptional() @IsIn(['BLOCK', 'BAN']) owner?: SaleOwner;
  @IsOptional() @IsInt() @Min(1) @Max(240) contactHours?: number;
  @IsOptional() @IsInt() @Min(0) @Max(23) workFrom?: number;
  @IsOptional() @IsInt() @Min(1) @Max(24) workTo?: number;
  @IsOptional() @IsInt() @Min(1) @Max(20) maxHolds?: number;
  @IsOptional() @IsInt() @Min(1) @Max(240) discountHours?: number;
  @IsOptional() @IsInt() @Min(1) @Max(90) discountValidDays?: number;
  @IsOptional() @ValidateNested() @Type(() => BandsDto) bands?: BandsDto;
  @IsOptional() @IsInt() @Min(1) @Max(365) signDays?: number;
  @IsOptional() @IsInt() @Min(1) @Max(365) reclaimDays?: number;
  @IsOptional() @IsInt() @Min(1) @Max(730) reviewIdleDays?: number;
  @IsOptional() @IsInt() @Min(0) @Max(50) surveyPhotos?: number;
  @IsOptional() @IsObject() leaseRules?: Record<string, number>;
  @IsOptional() @IsObject() careRules?: Record<string, number>;
  @IsOptional() @IsObject() crmRules?: Record<string, number>;
  @IsOptional() @IsObject() moneyRules?: Record<string, number>;
  @IsOptional() @IsObject() opsRules?: Record<string, number>;
}

class CheckDto {
  @Transform(trim) @IsString() @Length(3, 300) title!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) basis?: string;
}

class ConfirmDto {
  @Transform(trim) @IsString() @Length(2, 300) documentRef!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
}

const num = (v: { toString(): string } | null | undefined) => (v === null || v === undefined ? null : Number(v));
export const unitSearch = (u: { code: string; block: string; kind: string; direction: string }) => searchText(u.code, u.block, u.kind, u.direction);

/** SL-02: every line confirmed by Pháp chế; with no line at all the project has not been checked, so it is not eligible. */
export async function launchState(db: PrismaClient, projectCode: string) {
  const checks = await db.saleLaunchCheck.findMany({ where: { projectCode }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] });
  return { checks, eligible: checks.length > 0 && checks.every((c) => c.confirmedAt) };
}

export async function settingOf(db: PrismaClient, projectCode: string) {
  return (await db.saleSetting.findUnique({ where: { projectCode } })) ?? {
    projectCode, holdHours: 72, holdAmount: 50_000_000, graceDays: 10, lateRatePerDay: 0.05, commissionAfter: 1, staffCommission: 0.5, account: '',
    owner: 'BLOCK' as SaleOwner, contactHours: 24, workFrom: 8, workTo: 17, maxHolds: 2, discountHours: 4, discountValidDays: 7, bands: {} as unknown, signDays: 15, reclaimDays: 30, reviewIdleDays: 90, surveyPhotos: 6, leaseRules: {} as unknown, careRules: {} as unknown,
    crmRules: {} as unknown, moneyRules: {} as unknown, opsRules: {} as unknown, intakeKey: null as string | null, portfolio: {} as unknown,
  };
}

/**
 * QT-01 for a Ban project: a unit Pháp chế has not found ready is locked (no hold, no lease), and one without a cost price
 * may be leased but not put on sale. The reason, or null when the unit may be sold.
 */
export async function banSaleBlock(db: PrismaClient, unit: { id: string; code: string; projectCode: string; legalLevel: string | null }) {
  if ((await settingOf(db, unit.projectCode)).owner !== 'BAN') return null;
  if (unit.legalLevel !== 'READY' && unit.legalLevel !== 'READY_NOTED') return `Căn ${unit.code} chưa được Pháp chế xác nhận đủ điều kiện pháp lý.`;
  if (!(await db.saleUnitCost.findUnique({ where: { unitId: unit.id }, select: { unitId: true } }))) return `Căn ${unit.code} chưa có giá vốn: chỉ cho thuê, chưa mở bán.`;
  return null;
}

/** The price list in force for a project, if one has been approved. */
export const activeList = (db: PrismaClient, projectCode: string) => db.salePriceList.findFirst({ where: { projectCode, status: 'ACTIVE' }, orderBy: { version: 'desc' } });

/** MD07 product catalogue and the sales board (SL-01), the project's sales rules, and the conditions to sell (SL-02). */
class BuildingDto {
  @Transform(trim) @IsString() @Length(1, 20) projectCode!: string;
  @Transform(trim) @IsString() @Length(1, 40) code!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) name?: string;
  @IsIn(['APARTMENT', 'ROW_HOUSE']) kind!: string;
  @IsOptional() @IsInt() @Min(1) @Max(100) floors?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(10000) unitsTotal?: number | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
}

@Controller('sale')
export class SaleProductsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /**
   * «Tòa / khu»: every block the project's units name, joined with its catalogue row (name, kind, floors). A block typed two
   * ways on the units («OTM.4», «OTM4») shows twice, so the list doubles as a check on unit data.
   */
  @Get('buildings')
  @Need('sale.view')
  async buildings(@Query('project') project: string | undefined, @Req() req: AuthedRequest) {
    const where = project ? { projectCode: project } : {};
    const [rows, counts] = await Promise.all([
      this.prisma.saleBuilding.findMany({ where, orderBy: [{ projectCode: 'asc' }, { code: 'asc' }] }),
      this.prisma.saleUnit.groupBy({ by: ['projectCode', 'block', 'status'], where, _count: true, _max: { floor: true } }),
    ]);
    const keys = [...new Set([...rows.map((r) => `${r.projectCode}|${r.code}`), ...counts.map((c) => `${c.projectCode}|${c.block}`)])].sort((a, b) => a.localeCompare(b, 'vi', { numeric: true }));
    return {
      canEdit: can(req.auth, 'sale.products'),
      items: keys.map((k) => {
        const [projectCode, code] = k.split('|') as [string, string];
        const row = rows.find((r) => r.projectCode === projectCode && r.code === code);
        const mine = counts.filter((c) => c.projectCode === projectCode && c.block === code);
        const n = (st?: SaleUnitStatus[]) => mine.filter((c) => !st || st.includes(c.status)).reduce((t, c) => t + c._count, 0);
        return {
          id: row?.id ?? null, projectCode, code, name: row?.name || (code ? `Tòa ${code}` : ''), kind: row?.kind ?? (/^OTM|^LK|^SH/i.test(code) ? 'ROW_HOUSE' : 'APARTMENT'),
          floors: row?.floors ?? (Math.max(0, ...mine.map((c) => c._max.floor ?? 0)) || null), unitsTotal: row?.unitsTotal ?? null, note: row?.note ?? '',
          units: n(), available: n(['AVAILABLE']), holding: n(['RESERVED', 'DEPOSITED']), sold: n(['CONTRACTED', 'HANDED_OVER', 'TITLED']), leased: n(['LEASED']),
        };
      }),
    };
  }

  @Put('buildings')
  @Need('sale.products')
  async saveBuilding(@Body(body(BuildingDto)) dto: BuildingDto) {
    const data = { name: dto.name ?? '', kind: dto.kind, floors: dto.floors ?? null, unitsTotal: dto.unitsTotal ?? null, note: dto.note ?? '' };
    return this.prisma.saleBuilding.upsert({ where: { projectCode_code: { projectCode: dto.projectCode, code: dto.code } }, create: { projectCode: dto.projectCode, code: dto.code, ...data }, update: data });
  }

  @Delete('buildings/:id')
  @Need('sale.products')
  async removeBuilding(@Param('id', ParseUUIDPipe) id: string) {
    const b = await this.prisma.saleBuilding.findUnique({ where: { id } });
    if (!b) throw new NotFoundException('Không tìm thấy tòa / khu.');
    if (await this.prisma.saleUnit.count({ where: { projectCode: b.projectCode, block: b.code } })) throw new ConflictException(`Tòa ${b.code} còn căn hộ; chỉ xoá được tòa chưa có căn.`);
    await this.prisma.saleBuilding.delete({ where: { id } });
    return { ok: true };
  }

  /** «Danh mục dự án» of the Khối's sales app: every project that sells or has units, with its unit counts. */
  @Get('projects/catalog')
  @Need('sale.view')
  async catalog(@Query() q: ListQuery) {
    const withUnits = (await this.prisma.saleUnit.groupBy({ by: ['projectCode'] })).map((u) => u.projectCode);
    const text = q.q?.trim();
    const where: Prisma.ProjectWhereInput = {
      // Kinh doanh lists every project it sells or sold, closed ones included, like the old KD app.
      OR: [{ active: true }, { code: { in: withUnits } }, { saleSetting: { isNot: null } }],
      ...(text && { AND: [{ OR: [{ code: { contains: text, mode: 'insensitive' } }, { name: { contains: text, mode: 'insensitive' } }, { displayName: { contains: text, mode: 'insensitive' } }, { location: { contains: text, mode: 'insensitive' } }] }] }),
    };
    const page = await paged(
      this.prisma.project.findMany({ where, select: { code: true, name: true, displayName: true, location: true, kind: true, investorName: true, scale: true, investor: { select: { name: true } } }, ...pageArgs(q, ['code', 'name'], 'code:asc', 'code') }),
      this.prisma.project.count({ where }),
    );
    const codes = page.items.map((p) => p.code), khoi = await khoiProjects(this.prisma);
    const [counts, byLedger] = await Promise.all([
      this.prisma.saleUnit.groupBy({ by: ['projectCode', 'status'], where: { projectCode: { in: codes }, ...onBoard(khoi) }, _count: true }),
      // Sold in the debt workbook only: the dashboard counts those apart, so this list does too.
      this.prisma.saleUnit.groupBy({ by: ['projectCode'], where: { projectCode: { in: codes.filter((c) => khoi.includes(c)) }, ...onBoard(khoi), status: { in: ['CONTRACTED', 'HANDED_OVER', 'TITLED'] }, contracts: { some: { legacy: true, status: 'SIGNED' }, none: { legacy: false, status: 'SIGNED' } } }, _count: true }),
    ]);
    const n = (code: string, statuses?: SaleUnitStatus[]) => counts.filter((c) => c.projectCode === code && (!statuses || statuses.includes(c.status))).reduce((t, c) => t + c._count, 0);
    return {
      ...page,
      items: page.items.map((p) => ({
        code: p.code, name: p.displayName ?? p.name, location: p.location ?? '', investor: p.investorName ?? p.investor?.name ?? '', kind: p.kind ?? '', scale: p.scale ?? '',
        units: n(p.code), available: n(p.code, ['AVAILABLE']),
        sold: n(p.code, ['DEPOSITED', 'CONTRACTED', 'HANDED_OVER', 'TITLED']) - (byLedger.find((x) => x.projectCode === p.code)?._count ?? 0),
      })),
    };
  }

  /** Choices of the list toolbar: the blocks of a project, then the units of a block. */
  @Get('places')
  @Need('sale.view', 'sale.agent')
  async places(@Query('project') project?: string, @Query('block') block?: string) {
    if (!project) return { blocks: [], units: [] };
    const blocks = (await this.prisma.saleUnit.findMany({ where: { projectCode: project, block: { not: '' } }, distinct: ['block'], select: { block: true }, orderBy: { block: 'asc' } })).map((b) => b.block);
    const units = block ? (await this.prisma.saleUnit.findMany({ where: { projectCode: project, block }, select: { code: true }, orderBy: { code: 'asc' } })).map((u) => ({ value: u.code, label: u.code })) : [];
    return { blocks: blocks.map((b) => ({ value: b, label: `Tòa ${b}` })), units };
  }

  /** Projects to pick from, with what the sales screens show next to the name. */
  @Get('projects')
  @Need('sale.view', 'sale.agent')
  async projects(@Req() req: AuthedRequest, @Query('ledger') ledger?: string) {
    const open = can(req.auth, 'sale.view') ? null : await opened(this.prisma, req.auth.sub);
    const owners = new Map((await this.prisma.saleSetting.findMany({ select: { projectCode: true, owner: true } })).map((x) => [x.projectCode, x.owner]));
    const [counts, ledgers, selling] = await Promise.all([
      this.prisma.saleUnit.groupBy({ by: ['projectCode'], where: onBoard(await khoiProjects(this.prisma)), _count: true }),
      ledger === 'true' ? this.prisma.saleLedgerImport.findMany({ select: { projectCode: true } }) : [],
      Promise.all([
        this.prisma.salePriceList.findMany({ where: { status: 'ACTIVE' }, select: { projectCode: true } }),
        this.prisma.saleNotice.findMany({ where: { status: 'ISSUED' }, select: { projectCode: true } }),
      ]).then((xs) => xs.flat().map((x) => x.projectCode)),
    ]);
    // Finished, inactive projects are listed while they still have units on the board (the Khối's 06/07 are closed in
    // construction but sold here, as in the Khối's app); the debt screens (`ledger=true`) also list those with a loaded
    // workbook. The Ban sells exactly such finished projects, so its projects are listed on every screen. A project with a
    // price list in force or an issued sale notice is on sale whatever its construction status.
    const ban = [...owners].filter(([, o]) => o === 'BAN').map(([code]) => code);
    const kept = [...counts.map((c) => c.projectCode), ...(ledger === 'true' ? ledgers.map((l) => l.projectCode) : []), ...ban, ...selling];
    const [projects, lists, checks] = await Promise.all([
      this.prisma.project.findMany({ where: { OR: [{ active: true }, { code: { in: kept } }] }, select: { code: true, name: true, displayName: true }, orderBy: { code: 'asc' } }),
      this.prisma.salePriceList.findMany({ where: { status: 'ACTIVE' }, select: { projectCode: true, name: true } }),
      this.prisma.saleLaunchCheck.groupBy({ by: ['projectCode'], _count: { _all: true, confirmedAt: true } }),
    ]);
    // QT-05 step 4: a Ban agent sees only the projects opened to it.
    return projects.filter((p) => !open?.projects.length || open.projects.includes(p.code)).map((p) => {
      const c = checks.find((x) => x.projectCode === p.code);
      return {
        value: p.code, label: `${p.code} · ${p.displayName ?? p.name}`, owner: owners.get(p.code) ?? 'BLOCK',
        units: counts.find((x) => x.projectCode === p.code)?._count ?? 0,
        priceList: lists.find((x) => x.projectCode === p.code)?.name ?? null,
        eligible: !!c && c._count._all > 0 && c._count._all === c._count.confirmedAt,
      };
    });
  }

  @Get('units')
  @Need('sale.view')
  async list(@Query() q: ListQuery, @Query('source') source?: string) {
    // The Khối's catalogue (`source`): its projects, the units on its board or those known only from the debt workbook.
    const scope = source ? await khoiScope(this.prisma, q.project, asSource(source)) : null;
    const base: Prisma.SaleUnitWhereInput = { ...(q.project && { projectCode: q.project }), ...(q.block && { block: q.block }), ...(q.kind && { kind: q.kind }), ...searchWhere(q.q), ...(scope && unitIn(scope)) };
    const where: Prisma.SaleUnitWhereInput = { ...base, ...(q.status && STATUSES.includes(q.status as SaleUnitStatus) && { status: q.status as SaleUnitStatus }) };
    const page = await paged(this.prisma.saleUnit.findMany({ where, ...pageArgs(q, ['code', 'block', 'floor?', 'listPrice?', 'status', 'kind'], 'code:asc') }), this.prisma.saleUnit.count({ where }));
    const blocks = q.project ? (await this.prisma.saleUnit.findMany({ where: { projectCode: q.project }, distinct: ['block'], select: { block: true }, orderBy: { block: 'asc' } })).map((b) => b.block) : [];
    // The Khối's list folds units under one summary row per building: count, areas and value.
    const byBlock = q.project ? (await this.prisma.saleUnit.groupBy({ by: ['block'], where: { projectCode: q.project }, _count: true, _sum: { landArea: true, floorArea: true, listPrice: true }, orderBy: { block: 'asc' } }))
      .map((b) => ({ block: b.block, units: b._count, landArea: Number(b._sum.landArea ?? 0), floorArea: Number(b._sum.floorArea ?? 0), value: Number(b._sum.listPrice ?? 0) })) : [];
    // The «Tổng» row of their catalogue: every unit the filters keep, not only this page.
    const sums = (await this.prisma.saleUnit.aggregate({ where, _sum: { landArea: true, floorArea: true, pretax: true, taxAmount: true, priceNet: true, maintFee: true, finishValue: true, totalPrice: true } }))._sum;
    const totals = Object.fromEntries(Object.entries(sums).map(([k, v]) => [k, (v ?? 0).toString()]));
    const ledgerCount = scope?.legacy === false ? await this.prisma.saleUnit.count({ where: { ...base, ...unitIn({ ...scope, legacy: true }) } }) : 0;
    return { ...page, ledgerCount, items: page.items.map((u) => this.view(u)), blocks, byBlock, totals, kinds: UNIT_KINDS, statuses: STATUSES.map((s) => ({ value: s, label: UNIT_STATUS_LABEL[s] })) };
  }

  /** The whole project for the floor-by-floor board; an agent sees the units and their state, never who holds them. */
  @Get('units/board')
  @Need('sale.view', 'sale.agent')
  async board(@Query('project') project: string, @Req() req: AuthedRequest) {
    if (!project) throw new BadRequestException('Chọn dự án.');
    const agent = await agentOf(this.prisma, req.auth.sub);
    const open = agent && !can(req.auth, 'sale.view') ? await opened(this.prisma, req.auth.sub) : null;
    if (open?.projects.length && !open.projects.includes(project)) throw new ForbiddenException('Dự án chưa mở cho đại lý.');
    const [units, list, launch, setting] = await Promise.all([
      this.prisma.saleUnit.findMany({ where: { projectCode: project, ...(open?.groups.length && { group: { in: open.groups } }) }, orderBy: [{ block: 'asc' }, { floor: 'desc' }, { code: 'asc' }] }),
      activeList(this.prisma, project),
      launchState(this.prisma, project),
      settingOf(this.prisma, project),
    ]);
    const items = list ? await this.prisma.salePriceItem.findMany({ where: { priceListId: list.id } }) : [];
    const price = new Map(items.map((i) => [i.unitId, i]));
    const live = await this.prisma.saleBooking.findMany({
      where: { unitId: { in: units.map((u) => u.id) }, status: { in: ['PENDING_APPROVAL', 'HELD', 'DEPOSITED'] } },
      select: { unitId: true, code: true, status: true, expiresAt: true, agentId: true, customer: { select: { name: true } } },
    });
    const holds = new Map(live.map((b) => [b.unitId, b]));
    const policies = list ? await this.prisma.salePolicy.findMany({ where: { priceListId: list.id }, orderBy: { sortOrder: 'asc' } }) : [];
    return {
      priceList: list && { id: list.id, name: list.name, code: list.code },
      eligible: launch.eligible,
      setting: { holdHours: setting.holdHours, holdAmount: Number(setting.holdAmount), owner: setting.owner },
      policies: policies.map((p) => ({ id: p.id, kind: p.kind, name: p.name, percent: num(p.percent), amount: num(p.amount), gift: p.gift, condition: p.condition, plan: p.plan, unitIds: p.unitIds })),
      units: units.map((u) => {
        const p = price.get(u.id);
        const h = holds.get(u.id);
        const mine = !agent || h?.agentId === agent;
        return {
          ...this.view(u), price: p ? Number(p.price) : num(u.listPrice), vatRate: p ? Number(p.vatRate) : 10, deposit: num(p?.deposit), priced: !!p,
          hold: h && { code: h.code, status: h.status, expiresAt: h.expiresAt, customer: mine ? h.customer.name : null },
        };
      }),
    };
  }

  @Post('units')
  @Need('sale.products')
  async create(@Body(body(UnitDto)) dto: UnitDto) {
    await this.checkWork(dto);
    try {
      return this.view(await this.prisma.saleUnit.create({ data: this.data(dto) }));
    } catch (e) {
      friendlyWriteError(e, { unique: `Dự án đã có sản phẩm mã ${dto.code}.` });
    }
  }

  @Put('units/:id')
  @Need('sale.products')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(UnitDto)) dto: UnitDto) {
    const u = await this.unit(id);
    if (dto.projectCode !== u.projectCode) throw new BadRequestException('Không chuyển sản phẩm sang dự án khác.');
    await this.checkWork(dto);
    try {
      return this.view(await this.prisma.saleUnit.update({ where: { id }, data: this.data(dto) }));
    } catch (e) {
      friendlyWriteError(e, { unique: `Dự án đã có sản phẩm mã ${dto.code}.` });
    }
  }

  @Delete('units/:id')
  @Need('sale.products')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const u = await this.unit(id);
    if (u.status !== 'NOT_LAUNCHED') throw new ConflictException('Chỉ xoá được sản phẩm chưa mở bán.');
    if (await this.prisma.saleBooking.count({ where: { unitId: id } })) throw new ConflictException('Sản phẩm đã có giao dịch, không xoá được.');
    await this.prisma.saleUnit.delete({ where: { id } });
    return { ok: true };
  }

  /** «Mở bán»: units go into the basket only with a price on the list in force. */
  @Post('units/launch')
  @Need('sale.products')
  async launch(@Body(body(LaunchDto)) dto: LaunchDto) {
    const units = await this.prisma.saleUnit.findMany({ where: { id: { in: dto.unitIds }, status: 'NOT_LAUNCHED' } });
    if (!units.length) throw new ConflictException('Không có sản phẩm nào đang ở trạng thái chưa mở bán.');
    const projects = [...new Set(units.map((u) => u.projectCode))];
    if (projects.length > 1) throw new BadRequestException('Mở bán từng dự án một.');
    const list = await activeList(this.prisma, projects[0]!);
    if (!list) throw new ConflictException('Dự án chưa có bảng giá được duyệt.');
    const priced = new Set((await this.prisma.salePriceItem.findMany({ where: { priceListId: list.id, unitId: { in: units.map((u) => u.id) } }, select: { unitId: true } })).map((i) => i.unitId));
    const missing = units.filter((u) => !priced.has(u.id));
    for (const u of units) {
      const why = await banSaleBlock(this.prisma, u);
      if (why) throw new ConflictException(why);
    }
    if (missing.length) throw new ConflictException(`Chưa có giá trên bảng giá đang áp dụng: ${missing.slice(0, 10).map((u) => u.code).join(', ')}${missing.length > 10 ? '…' : ''}.`);
    const r = await this.prisma.saleUnit.updateMany({ where: { id: { in: units.map((u) => u.id) } }, data: { status: 'AVAILABLE' } });
    return { launched: r.count };
  }

  @Post('units/:id/block')
  @Need('sale.products')
  async block(@Param('id', ParseUUIDPipe) id: string, @Body(body(BlockDto)) dto: BlockDto) {
    const u = await this.unit(id);
    if (dto.blocked && u.status !== 'AVAILABLE' && u.status !== 'NOT_LAUNCHED') throw new ConflictException('Chỉ khóa được sản phẩm chưa có giao dịch.');
    if (!dto.blocked && u.status !== 'BLOCKED') throw new ConflictException('Sản phẩm không bị khóa.');
    return this.view(await this.prisma.saleUnit.update({ where: { id }, data: { status: dto.blocked ? 'BLOCKED' : 'AVAILABLE' } }));
  }

  @Get('settings/:project')
  @Need('sale.view')
  async setting(@Param('project') project: string) {
    const s = await settingOf(this.prisma, project);
    const accounts = await this.prisma.projectAccount.findMany({ where: { projectCode: project }, select: { bank: true, number: true, owner: true } });
    return { ...s, holdAmount: Number(s.holdAmount), lateRatePerDay: Number(s.lateRatePerDay), staffCommission: Number(s.staffCommission), bands: { A: 0, B: 0, C: 0, D: 0, ...(s.bands as object) }, leaseRules: rulesOf(s.leaseRules, LEASE_RULES), careRules: rulesOf(s.careRules, CARE_RULES), crmRules: rulesOf(s.crmRules, CRM_RULES), moneyRules: rulesOf(s.moneyRules, MONEY_RULES), opsRules: rulesOf(s.opsRules, OPS_RULES), intakeKey: undefined, accounts: accounts.map((a) => ({ value: `${a.bank} ${a.number}`, label: `${a.bank} ${a.number} · ${a.owner}` })) };
  }

  @Put('settings/:project')
  @Need('sale.rules')
  async saveSetting(@Param('project') project: string, @Body(body(SettingDto)) dto: SettingDto) {
    if (!(await this.prisma.project.findUnique({ where: { code: project } }))) throw new NotFoundException('Không có dự án này.');
    if (dto.workFrom !== undefined && dto.workTo !== undefined && dto.workTo <= dto.workFrom) throw new BadRequestException('Giờ kết thúc ngày làm việc phải sau giờ bắt đầu.');
    const { bands, leaseRules, careRules, crmRules, moneyRules, opsRules, ...rest } = dto;
    const data = {
      ...rest, account: dto.account ?? '', ...(bands && { bands: { A: bands.A, B: bands.B, C: bands.C, D: bands.D } }),
      ...(leaseRules && { leaseRules: cleanRules(leaseRules, LEASE_RULES) }), ...(careRules && { careRules: cleanRules(careRules, CARE_RULES) }),
      ...(crmRules && { crmRules: cleanRules(crmRules, CRM_RULES) }), ...(moneyRules && { moneyRules: cleanRules(moneyRules, MONEY_RULES, true) }),
      ...(opsRules && { opsRules: cleanRules(opsRules, OPS_RULES) }),
    };
    await this.prisma.saleSetting.upsert({ where: { projectCode: project }, create: { projectCode: project, ...data }, update: data });
    return this.setting(project);
  }

  @Get('launch/:project')
  @Need('sale.view')
  async launchChecks(@Param('project') project: string, @Req() req: AuthedRequest) {
    if (!(await this.prisma.project.findUnique({ where: { code: project } }))) throw new NotFoundException('Không có dự án này.');
    if (!(await this.prisma.saleLaunchCheck.count({ where: { projectCode: project } }))) {
      await this.prisma.saleLaunchCheck.createMany({ data: LAUNCH_DEFAULTS.map(([title, basis], sortOrder) => ({ projectCode: project, title, basis, sortOrder, required: true })) });
    }
    const { checks, eligible } = await launchState(this.prisma, project);
    const people = await this.prisma.user.findMany({ where: { id: { in: checks.map((c) => c.confirmedById).filter((x): x is string => !!x) } }, select: { id: true, fullName: true } });
    return {
      eligible, canConfirm: can(req.auth, 'sale.launch'), canEdit: can(req.auth, 'sale.launch', 'sale.products'),
      checks: checks.map((c) => ({ ...c, confirmedBy: people.find((p) => p.id === c.confirmedById)?.fullName ?? null })),
    };
  }

  @Post('launch/:project')
  @Need('sale.launch', 'sale.products')
  async addCheck(@Param('project') project: string, @Body(body(CheckDto)) dto: CheckDto) {
    const sortOrder = (await this.prisma.saleLaunchCheck.count({ where: { projectCode: project } })) + 1;
    return this.prisma.saleLaunchCheck.create({ data: { projectCode: project, title: dto.title, basis: dto.basis ?? '', sortOrder } });
  }

  @Put('launch-checks/:id')
  @Need('sale.launch', 'sale.products')
  async editCheck(@Param('id', ParseUUIDPipe) id: string, @Body(body(CheckDto)) dto: CheckDto) {
    const c = await this.check(id);
    if (c.confirmedAt) throw new ConflictException('Dòng đã xác nhận; bỏ xác nhận trước khi sửa.');
    if (c.required && dto.title !== c.title) throw new ConflictException('Điều kiện theo luật không đổi tên được.');
    return this.prisma.saleLaunchCheck.update({ where: { id }, data: { title: dto.title, basis: dto.basis ?? '' } });
  }

  @Delete('launch-checks/:id')
  @Need('sale.launch', 'sale.products')
  async dropCheck(@Param('id', ParseUUIDPipe) id: string) {
    const c = await this.check(id);
    if (c.confirmedAt) throw new ConflictException('Dòng đã xác nhận; bỏ xác nhận trước khi xoá.');
    if (c.required) throw new ConflictException('Điều kiện theo luật không xoá được.');
    await this.prisma.saleLaunchCheck.delete({ where: { id } });
    return { ok: true };
  }

  /** Only Pháp chế confirms (SL-02); the paper it rests on is named so anyone can find it. */
  @Post('launch-checks/:id/confirm')
  @Need('sale.launch')
  async confirm(@Param('id', ParseUUIDPipe) id: string, @Body(body(ConfirmDto)) dto: ConfirmDto, @Req() req: AuthedRequest) {
    await this.check(id);
    return this.prisma.saleLaunchCheck.update({ where: { id }, data: { documentRef: dto.documentRef, note: dto.note ?? '', confirmedById: req.auth.sub, confirmedAt: new Date() } });
  }

  @Post('launch-checks/:id/unconfirm')
  @Need('sale.launch')
  async unconfirm(@Param('id', ParseUUIDPipe) id: string) {
    await this.check(id);
    return this.prisma.saleLaunchCheck.update({ where: { id }, data: { confirmedById: null, confirmedAt: null } });
  }

  private async checkWork(dto: UnitDto) {
    if (!dto.workCode) return;
    const w = await this.prisma.work.findUnique({ where: { code: dto.workCode }, select: { projectCode: true } });
    if (!w || w.projectCode !== dto.projectCode) throw new BadRequestException('Công trình không thuộc dự án này.');
  }

  private data(dto: UnitDto) {
    const d = {
      projectCode: dto.projectCode, workCode: dto.workCode || null, block: dto.block ?? '', floor: dto.floor ?? null, code: dto.code, kind: dto.kind,
      bedrooms: dto.bedrooms ?? null, landArea: dto.landArea ?? null, floorArea: dto.floorArea ?? null, direction: dto.direction ?? '', view: dto.view ?? '',
      listPrice: dto.listPrice ?? null, note: dto.note ?? '',
      position: dto.position ?? '', doorDir: dto.doorDir ?? '', balconyDir: dto.balconyDir ?? '', handoverPlan: dto.handoverPlan ?? '',
    };
    // Prices loaded from their units stay as loaded unless the form sends a base price to work them out again.
    const vat = dto.vatPct ?? 5;
    const prices = dto.basePrice && dto.floorArea
      ? { fromLedger: false, basePrice: dto.basePrice, vatPct: vat, finishValue: dto.finishValue ?? 0, ...priceBuild(dto.basePrice, dto.floorArea, vat, dto.maintFee ?? null, dto.finishValue ?? 0) }
      : dto.basePrice === null ? { basePrice: null, pretax: null, vatPct: null, taxAmount: null, priceNet: null, maintFee: null, finishValue: null, totalPrice: null } : {};
    return { ...d, ...prices, search: unitSearch(d) };
  }

  private view<T extends { listPrice: unknown; landArea: unknown; floorArea: unknown; status: SaleUnitStatus; legalLevel: string | null; basePrice: unknown; pretax: unknown; vatPct: unknown; taxAmount: unknown; priceNet: unknown; maintFee: unknown; finishValue: unknown; totalPrice: unknown }>(u: T) {
    return { ...u, listPrice: num(u.listPrice as never), basePrice: num(u.basePrice as never), pretax: num(u.pretax as never), vatPct: num(u.vatPct as never), taxAmount: num(u.taxAmount as never), priceNet: num(u.priceNet as never), maintFee: num(u.maintFee as never), finishValue: num(u.finishValue as never), totalPrice: num(u.totalPrice as never), landArea: num(u.landArea as never), floorArea: num(u.floorArea as never), statusLabel: UNIT_STATUS_LABEL[u.status], legalLabel: u.legalLevel ? LEGAL_LABEL[u.legalLevel] : null };
  }

  private async unit(id: string) {
    const u = await this.prisma.saleUnit.findUnique({ where: { id } });
    if (!u) throw new NotFoundException('Không tìm thấy sản phẩm.');
    return u;
  }

  private async check(id: string) {
    const c = await this.prisma.saleLaunchCheck.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Không tìm thấy dòng điều kiện.');
    return c;
  }
}

