import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { body, lines as multiline, searchText, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsNumberString, IsOptional, IsString, Length } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import type { AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError, listParam, paged, pageArgs, searchWhere, type ListQuery } from '../common/list';
import { approveInto, assertEditable, catchUp, sendRecord, withdrawRecord } from '../common/record-flow';
import { figuresOf } from '../contracts/figures';
import { controlVersion } from '../cost/control';
import type { ConsultKind, CostPart, Prisma, ProcPackageStatus } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { CONSULT_KINDS, PACKAGE_STATUS, PACKAGE_TYPES, SELECTION_METHODS } from './catalog';

const KINDS = Object.keys(CONSULT_KINDS) as ConsultKind[];

export const ESTIMATE_RULE = 'PACKAGE_ESTIMATE';
const STATUSES = Object.keys(PACKAGE_STATUS) as ProcPackageStatus[];
const PARTS: CostPart[] = ['NOXH', 'KDTM', 'COMMON'];
const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');
const pctOf = (a: bigint, b: bigint) => (b > 0n ? Number((a * 10000n) / b) / 100 : null);

class PackageFields {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 40) code?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 400) name?: string;
  @IsOptional() @IsString() @Length(0, 20) lotCode?: string | null;
  @IsOptional() @IsString() @Length(0, 20) costCode?: string | null;
  @IsOptional() @IsIn(PARTS) part?: CostPart;
  @IsOptional() @IsIn(Object.keys(PACKAGE_TYPES)) packageType?: string;
  @IsOptional() @IsIn(Object.keys(SELECTION_METHODS)) selectionMethod?: string | null;
  @IsOptional() @IsIn([...Object.keys(CONSULT_KINDS), null]) consultKind?: ConsultKind | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) selectionText?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) price?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 120) priceRef?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) expectedContractor?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) funding?: string;
  @IsOptional() @IsIn(STATUSES) status?: ProcPackageStatus;
  @IsOptional() @Transform(multiline) @IsString() @Length(0, 1000) statusReason?: string;
  @IsOptional() @Transform(multiline) @IsString() @Length(0, 2000) note?: string;
}
class CreatePackage extends PackageFields {
  @IsString() @Length(1, 20) projectCode!: string;
}
class EstimateDto {
  @IsOptional() @IsDateString({ strict: true }) preparedOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) priceBasis?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) preparedBy?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) beforeTax?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) tax?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) contingency?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) reviewer?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 120) reviewRef?: string;
  @IsOptional() @IsBoolean() independent?: boolean;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 120) approvalRef?: string;
  @IsOptional() @Transform(multiline) @IsString() @Length(0, 2000) note?: string;
}

const include = {
  estimates: { orderBy: { version: 'desc' } }, contracts: { where: { status: { not: 'DRAFT' } } },
  _count: { select: { bids: true, rfps: true, results: true } },
} as const satisfies Prisma.ProcPackageInclude;
type Pkg = Prisma.ProcPackageGetPayload<{ include: typeof include }>;

/** MN-08 «Gói thầu và dự toán gói» (SCR-T3-03): packages, their control price, estimates and what the contracts commit. */
@Controller('procurement/packages')
export class ProcPackagesController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
  ) {
    approveInto(approvals, ESTIMATE_RULE, 'packageEstimateId', () => this.prisma.packageEstimate as never);
  }

  @Get()
  @Need('pm.contracts.view')
  async list(@Query() q: ListQuery) {
    if (!q.project) return { items: [], total: 0, cards: null };
    const groups = q.group?.split(',');
    const where: Prisma.ProcPackageWhereInput = {
      projectCode: q.project, ...searchWhere(q.q),
      ...(listParam(q.status, STATUSES) && { status: { in: listParam(q.status, STATUSES) } }),
      ...(q.costCode && { costCode: { in: q.costCode.split(',') } }),
      ...(listParam(q.part, PARTS) && { part: { in: listParam(q.part, PARTS) } }),
      ...(listParam(q.consult, KINDS) && { consultKind: { in: listParam(q.consult, KINDS) } }),
      ...(groups && { packageType: { in: Object.entries(PACKAGE_TYPES).filter(([, t]) => groups.includes(t.group)).map(([k]) => k) } }),
    };
    const page = await paged(this.prisma.procPackage.findMany({ where, include, ...pageArgs(q, ['code', 'name', 'price?', 'consultKind?'], 'code:asc', 'code') }), this.prisma.procPackage.count({ where }));
    const rows = await this.rows(page.items);
    return { ...page, items: rows, cards: await this.cards(q.project) };
  }

  @Get(':id')
  @Need('pm.contracts.view')
  async one(@Param('id', ParseUUIDPipe) id: string) {
    const p = await this.prisma.procPackage.findUnique({ where: { id }, include });
    if (!p) throw new NotFoundException('Không tìm thấy gói thầu.');
    const estimates = await catchUp(this.prisma, this.prisma.packageEstimate as never, p.estimates);
    const [row] = await this.rows([{ ...p, estimates }]);
    const [plans, rfps, results] = await Promise.all([
      this.prisma.procurementPlanLine.findMany({ where: { packageId: id }, include: { plan: { select: { code: true, status: true } } } }),
      this.prisma.rfp.findMany({ where: { packageId: id }, select: { id: true, status: true, issuedOn: true, deadline: true } }),
      this.prisma.selectionResult.findMany({ where: { packageId: id }, select: { id: true, winner: true, afterTax: true, status: true, signedRef: true } }),
    ]);
    return {
      ...row,
      estimates: estimates.map((e) => ({ ...e, preparedOn: day(e.preparedOn), beforeTax: e.beforeTax.toFixed(0), tax: e.tax.toFixed(0), afterTax: e.afterTax.toFixed(0), contingency: e.contingency.toFixed(0) })),
      contracts: p.contracts.map((c) => ({ id: c.id, number: c.number, name: c.name, contractor: c.contractor, value: c.value.toFixed(0), status: c.status })),
      selection: {
        plans: plans.map((l) => ({ plan: l.plan.code, status: l.plan.status, method: l.selectionMethod, startOn: day(l.startOn), resultOn: day(l.resultOn), signOn: day(l.signOn) })),
        rfps: rfps.map((r) => ({ ...r, issuedOn: day(r.issuedOn) })), results: results.map((r) => ({ ...r, afterTax: r.afterTax.toFixed(0) })),
      },
    };
  }

  @Post()
  @Need('pm.contracts')
  async create(@Body(body(CreatePackage)) dto: CreatePackage) {
    if (!dto.code || !dto.name || !dto.packageType) throw new BadRequestException('Cần mã, tên và loại gói thầu.');
    await this.check(dto.projectCode, dto);
    return this.prisma.procPackage.create({ data: { ...this.data(dto), projectCode: dto.projectCode, code: dto.code, name: dto.name, packageType: dto.packageType, search: searchText(dto.code, dto.name) } })
      .catch((e) => friendlyWriteError(e, { unique: 'Mã gói thầu đã có trong dự án.' }));
  }

  @Patch(':id')
  @Need('pm.contracts')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(PackageFields)) dto: PackageFields) {
    const cur = await this.prisma.procPackage.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không tìm thấy gói thầu.');
    await this.check(cur.projectCode, dto);
    if ((dto.status === 'CANCELLED' || dto.status === 'MERGED') && !(dto.statusReason ?? cur.statusReason)) throw new BadRequestException('Ghi lý do hủy, gộp hoặc tách gói.');
    const code = dto.code ?? cur.code, name = dto.name ?? cur.name;
    return this.prisma.procPackage.update({ where: { id }, data: { ...this.data(dto), code, name, ...(dto.packageType && { packageType: dto.packageType }), search: searchText(code, name) } })
      .catch((e) => friendlyWriteError(e, { unique: 'Mã gói thầu đã có trong dự án.' }));
  }

  @Delete(':id')
  @Need('pm.contracts')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const p = await this.prisma.procPackage.findUnique({ where: { id }, include: { _count: { select: { contracts: true, planLines: true, rfps: true, estimates: true } } } });
    if (!p) throw new NotFoundException('Không tìm thấy gói thầu.');
    if (p._count.contracts || p._count.planLines || p._count.rfps || p._count.estimates) throw new ConflictException('Gói đã có dự toán, kế hoạch, hồ sơ hay hợp đồng; chuyển sang «Đã hủy» kèm lý do.');
    await this.prisma.procPackage.delete({ where: { id } });
    return { ok: true };
  }

  @Post(':id/estimates')
  @Need('pm.payments')
  async addEstimate(@Param('id', ParseUUIDPipe) id: string, @Body(body(EstimateDto)) dto: EstimateDto, @Req() req: AuthedRequest) {
    if (!dto.beforeTax) throw new BadRequestException('Cần giá trị trước thuế.');
    const last = await this.prisma.packageEstimate.aggregate({ where: { packageId: id }, _max: { version: true } });
    return this.prisma.packageEstimate.create({ data: { ...this.estimate(dto), packageId: id, version: (last._max.version ?? 0) + 1, beforeTax: dto.beforeTax, afterTax: (BigInt(dto.beforeTax) + BigInt(dto.tax ?? '0')).toString(), createdById: req.auth.sub } });
  }

  @Patch('estimates/:eid')
  @Need('pm.payments')
  async editEstimate(@Param('eid', ParseUUIDPipe) eid: string, @Body(body(EstimateDto)) dto: EstimateDto) {
    const cur = await this.findEstimate(eid);
    assertEditable(cur);
    const before = dto.beforeTax ?? cur.beforeTax.toFixed(0), tax = dto.tax ?? cur.tax.toFixed(0);
    return this.prisma.packageEstimate.update({ where: { id: eid }, data: { ...this.estimate(dto), beforeTax: before, afterTax: (BigInt(before) + BigInt(tax)).toString() } });
  }

  @Delete('estimates/:eid')
  @Need('pm.payments')
  async removeEstimate(@Param('eid', ParseUUIDPipe) eid: string) {
    assertEditable(await this.findEstimate(eid));
    await this.prisma.packageEstimate.delete({ where: { id: eid } });
    return { ok: true };
  }

  @Post('estimates/:eid/submit')
  @Need('pm.payments')
  async submitEstimate(@Param('eid', ParseUUIDPipe) eid: string, @Req() req: AuthedRequest) {
    const e = await this.findEstimate(eid);
    const p = await this.prisma.procPackage.findUniqueOrThrow({ where: { id: e.packageId } });
    return sendRecord(this.approvals, this.prisma.packageEstimate as never, e, {
      ruleCode: ESTIMATE_RULE, docRef: `DTG-${p.code}-${e.version}`, title: `Dự toán gói ${p.code} phiên bản ${e.version} · ${p.name}`, amount: Number(e.afterTax),
      link: `/goi-thau-nha-thau?project=${p.projectCode}&id=${p.id}`, projectCode: p.projectCode, createdById: req.auth.sub, payload: { packageEstimateId: e.id },
    });
  }

  @Post('estimates/:eid/withdraw')
  @Need('pm.payments')
  async withdrawEstimate(@Param('eid', ParseUUIDPipe) eid: string, @Req() req: AuthedRequest) {
    return withdrawRecord(this.approvals, this.prisma.packageEstimate as never, await this.findEstimate(eid), req.auth.sub);
  }

  private async findEstimate(id: string) {
    const e = await this.prisma.packageEstimate.findUnique({ where: { id } });
    if (!e) throw new NotFoundException('Không tìm thấy dự toán gói.');
    return (await catchUp(this.prisma, this.prisma.packageEstimate as never, [e]))[0]!;
  }

  private async check(project: string, dto: PackageFields) {
    if (dto.costCode) {
      const c = await this.prisma.costCode.findUnique({ where: { code: dto.costCode } });
      if (!c || c.level !== 2) throw new BadRequestException('Mã chi phí của gói phải là mã cấp 2 trong danh mục.');
    }
    if (dto.lotCode && !(await this.prisma.lot.findUnique({ where: { projectCode_code: { projectCode: project, code: dto.lotCode } } }))) throw new BadRequestException(`Dự án không có gói ${dto.lotCode} trong kế hoạch.`);
  }

  private data(d: PackageFields) {
    return {
      ...(d.lotCode !== undefined && { lotCode: d.lotCode || null }), ...(d.costCode !== undefined && { costCode: d.costCode || null }), ...(d.part && { part: d.part }),
      ...(d.selectionMethod !== undefined && { selectionMethod: d.selectionMethod || null }), ...(d.consultKind !== undefined && { consultKind: d.consultKind || null }), ...(d.selectionText !== undefined && { selectionText: d.selectionText }),
      ...(d.price !== undefined && { price: d.price || null }), ...(d.priceRef !== undefined && { priceRef: d.priceRef }), ...(d.expectedContractor !== undefined && { expectedContractor: d.expectedContractor }),
      ...(d.funding !== undefined && { funding: d.funding }), ...(d.status && { status: d.status }), ...(d.statusReason !== undefined && { statusReason: d.statusReason }), ...(d.note !== undefined && { note: d.note }),
    };
  }

  private estimate(d: EstimateDto) {
    return {
      ...(d.preparedOn !== undefined && { preparedOn: d.preparedOn ? new Date(d.preparedOn) : null }), ...(d.priceBasis !== undefined && { priceBasis: d.priceBasis }), ...(d.preparedBy !== undefined && { preparedBy: d.preparedBy }),
      ...(d.tax !== undefined && { tax: d.tax || '0' }), ...(d.contingency !== undefined && { contingency: d.contingency || '0' }), ...(d.reviewer !== undefined && { reviewer: d.reviewer }),
      ...(d.reviewRef !== undefined && { reviewRef: d.reviewRef }), ...(d.independent !== undefined && { independent: d.independent }), ...(d.approvalRef !== undefined && { approvalRef: d.approvalRef }), ...(d.note !== undefined && { note: d.note }),
    };
  }

  private async rows(items: Pkg[]) {
    const contracts = items.flatMap((p) => p.contracts);
    const f = await figuresOf(this.prisma, contracts);
    return items.map((p) => {
      const approved = p.estimates.find((e) => e.status === 'APPROVED');
      const control = approved ? big(approved.afterTax) : p.price === null ? null : big(p.price);
      const committed = p.contracts.reduce((t, c) => t + f.get(c.id)!.effective, 0n);
      const sum = (k: 'advanced' | 'accepted') => p.contracts.reduce((t, c) => t + f.get(c.id)![k], 0n).toString();
      const paid = p.contracts.map((c) => f.get(c.id)!.approvedSpend).filter((x): x is bigint => x !== null);
      const flags = [...(control === null ? ['Thiếu giá gói'] : []), ...(!p.costCode ? ['Thiếu mã chi phí'] : []), ...(control !== null && committed > control ? ['Vượt giá gói'] : []), ...(p.sourceKey && p.name.startsWith('Gói hồi tố') ? ['Hồi tố'] : [])];
      return {
        id: p.id, code: p.code, name: p.name, lotCode: p.lotCode, costCode: p.costCode, part: p.part, packageType: p.packageType, typeLabel: PACKAGE_TYPES[p.packageType]?.name ?? p.packageType,
        group: PACKAGE_TYPES[p.packageType]?.group ?? 'XAY_DUNG', selectionMethod: p.selectionMethod, methodLabel: p.selectionMethod ? SELECTION_METHODS[p.selectionMethod] ?? p.selectionMethod : p.selectionText || null,
        consultKind: p.consultKind, consultLabel: p.consultKind ? CONSULT_KINDS[p.consultKind] : null,
        // L25: what the contracts of the package moved, as the contract register counts it.
        advanced: sum('advanced'), accepted: sum('accepted'), approvedSpend: paid.length ? paid.reduce((t, x) => t + x, 0n).toString() : null,
        selectionText: p.selectionText, price: p.price?.toFixed(0) ?? null, priceRef: p.priceRef, control: control?.toString() ?? null, committed: committed.toString(), committedPct: control ? pctOf(committed, control) : null,
        contracts: p.contracts.length, expectedContractor: p.expectedContractor, funding: p.funding, status: p.status, statusLabel: PACKAGE_STATUS[p.status], statusReason: p.statusReason, note: p.note,
        estimateStatus: p.estimates[0]?.status ?? null, bids: p._count.bids, flags,
        // «Gói thầu và nhà thầu» (MN-32): which signed contracts the package has and with whom.
        contractList: p.contracts.map((c) => ({ id: c.id, number: c.number, contractor: c.contractor })), contractors: new Set(p.contracts.map((c) => c.contractor)).size,
      };
    });
  }

  /** KPI cards of the list: packages, their control prices, against TMĐT kiểm soát, and KPI 6 (contracts against estimates). */
  private async cards(project: string) {
    const all = await this.prisma.procPackage.findMany({ where: { projectCode: project, status: { notIn: ['CANCELLED', 'MERGED'] } }, include });
    const rows = await this.rows(all);
    const control = rows.reduce((t, r) => t + BigInt(r.control ?? '0'), 0n);
    const version = await controlVersion(this.prisma, project);
    const tmdt = version?.lines.reduce((t, l) => t + big(l.afterTax), 0n) ?? null;
    const priced = rows.filter((r) => r.control && r.contracts);
    const kpi6 = priced.reduce((t, r) => t + BigInt(r.committed), 0n), kpi6Base = priced.reduce((t, r) => t + BigInt(r.control!), 0n);
    return { packages: rows.length, withoutPrice: rows.filter((r) => !r.control).length, control: control.toString(), tmdt: tmdt?.toString() ?? null, tmdtPct: tmdt ? pctOf(control, tmdt) : null, kpi6: pctOf(kpi6, kpi6Base) };
  }
}
