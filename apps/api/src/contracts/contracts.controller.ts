import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { body, fold, searchText, trim, lines } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsDateString, IsIn, IsInt, IsUUID, IsNumber, IsNumberString, IsOptional, IsString, Length, Max, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError, listParam, paged, pageArgs, type ListQuery } from '../common/list';
import type { BondKind, ContractKind, ContractPrice, ContractStatus, Prisma } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { assertLegalCleared } from '../legal/reviews.controller';
import { advanceBalance, FLAG_LABEL, figuresOf, flagsOf, stageOf } from './figures';
import { logBlock } from '../cost/blocks';
import { packagePrices } from '../cost/control';
import { blockers, issues, moneyOf, normNumber, remaining, type ContractMoney } from './money';

const KINDS: ContractKind[] = ['CONSTRUCTION', 'CONSULTING', 'INSPECTION', 'OTHER'];
const PRICES: ContractPrice[] = ['LUMP_SUM', 'FIXED_UNIT', 'ADJUSTED_UNIT', 'TIME_BASED'];
const STATUSES: ContractStatus[] = ['DRAFT', 'ACTIVE', 'SUSPENDED', 'CLOSED'];
const BONDS: BondKind[] = ['PERFORMANCE', 'ADVANCE', 'WARRANTY', 'INSURANCE'];
const STORED_FLAGS = ['SUNK_COST', 'RELATED_PARTY', 'HISTORY', 'PARTY_A_FIXED', 'OLD_BASIS', 'NEEDS_CONFIRMATION'];
const STAGES = ['NOT_SIGNED', 'IN_PROGRESS', 'ACCEPTED', 'LIQUIDATED', 'TERMINATED'];
/** Spec 3.3: reminders run 45, 30 and 15 days ahead, so a bond inside 45 days is already flagged. */
export const BOND_WARNING_DAYS = 45;

export type BondState = 'expired' | 'soon' | 'ok';
export const bondState = (expiresOn: string, today: string): BondState => (expiresOn < today ? 'expired' : expiresOn <= addDays(today, BOND_WARNING_DAYS) ? 'soon' : 'ok');

class BondDto {
  @IsOptional() @IsUUID() id?: string;
  @IsIn(BONDS) kind!: BondKind;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) number?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) issuer?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) amount?: string | null;
  @IsDateString({ strict: true }) expiresOn!: string;
}

class ContractFields {
  @IsOptional() @IsString() lotCode?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 60) number?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 300) name?: string;
  @IsOptional() @IsIn(KINDS) kind?: ContractKind;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 200) contractor?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) value?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) appendixValue?: string | null;
  @IsOptional() @IsNumberString({ no_symbols: true }) settledValue?: string | null;
  @IsOptional() @IsNumberString({ no_symbols: true }) paid?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) disputed?: string | null;
  @IsOptional() @IsDateString({ strict: true }) resolveBy?: string | null;
  @IsOptional() @IsIn(PRICES) priceType?: ContractPrice;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) advanceRate?: number | null;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) recoveryRate?: number | null;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) retentionRate?: number | null;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) maxPayRate?: number | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) paymentTerms?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) latePenalty?: string;
  @IsOptional() @IsDateString({ strict: true }) signedOn?: string | null;
  @IsOptional() @IsDateString({ strict: true }) startsOn?: string | null;
  @IsOptional() @IsDateString({ strict: true }) endsOn?: string | null;
  @IsOptional() @IsIn(STATUSES) status?: ContractStatus;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => BondDto) bonds?: BondDto[];
  @IsOptional() @IsString() @Length(0, 20) costCode?: string | null;
  @IsOptional() @IsUUID() packageId?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) partyA?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) valueBeforeTax?: string | null;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) vatRate?: number | null;
  @IsOptional() @IsNumberString({ no_symbols: true }) taxAmount?: string | null;
  @IsOptional() @IsNumberString({ no_symbols: true }) advanceMax?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(365) paymentTermDays?: number | null;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsIn(STORED_FLAGS, { each: true }) flags?: string[];
}

class CreateContract extends ContractFields {
  @IsString() @Length(1, 20) projectCode!: string;
}

const date = (v: string | null | undefined) => (v === undefined ? undefined : v ? new Date(v) : null);
const include = { bonds: { orderBy: { expiresOn: 'asc' } } } as const satisfies Prisma.ContractInclude;

/** MD-07 / HD-04 / HD-05: the investor's contracts, entered once, with the guarantees and policies they must keep valid. */
@Controller('contracts')
export class ContractsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @Need('pm.contracts.view')
  async list(@Query() q: ListQuery) {
    // The screen asks once before its project is known; an empty page is the honest answer.
    if (!q.project) return { items: [], total: 0 };
    const where = whereOf(q);
    const today = vnDay(new Date());
    const lots = await this.lotNames(q.project);
    const page = await paged(
      this.prisma.contract.findMany({ where, include, ...pageArgs(q, ['number', 'lotCode?', 'contractor', 'value', 'signedOn?'], 'lotCode?:asc', 'number') }),
      this.prisma.contract.count({ where }),
    );
    const figures = await figuresOf(this.prisma, page.items);
    const completed = new Set((await this.prisma.contractAcceptance.findMany({ where: { contractId: { in: page.items.map((c) => c.id) }, kind: 'COMPLETION' }, select: { contractId: true } })).map((a) => a.contractId));
    const costs = new Map((await this.prisma.costCode.findMany({ where: { code: { in: page.items.map((c) => c.costCode).filter((x): x is string => !!x) } } })).map((c) => [c.code, c.name]));
    return {
      ...page,
      items: page.items.map((c) => {
        const f = figures.get(c.id)!;
        return {
          ...this.view(c, lots, today), costName: c.costCode ? costs.get(c.costCode) ?? null : null, stage: stageOf(c, completed.has(c.id)),
          effective: f.effective.toString(), accepted: f.accepted.toString(), acceptancePercent: f.effective > 0n ? Number((f.accepted * 10000n) / f.effective) / 100 : null,
          lastAcceptance: f.lastAcceptance, toAccept: (f.effective > f.accepted ? f.effective - f.accepted : 0n).toString(),
          advanceBalance: advanceBalance(f).toString(), paidCount: f.approvedClaims, pending: f.pending, approvedSpend: f.approvedSpend?.toString() ?? null,
        };
      }),
    };
  }

  /**
   * Their chip rows: how many contracts fall in each group and each stage under the other filters, and the three
   * counters above them (paid over the price, sunk cost, history to clean up), counted on the whole project.
   */
  @Get('facets')
  @Need('pm.contracts.view')
  async facets(@Query() q: ListQuery) {
    if (!q.project) return { groups: {}, stages: {}, overpaid: 0, sunk: 0, history: 0, contractors: [] };
    const all = await this.prisma.contract.findMany({ where: { projectCode: q.project }, include });
    const completed = new Set((await this.prisma.contractAcceptance.findMany({ where: { contractId: { in: all.map((c) => c.id) }, kind: 'COMPLETION' }, select: { contractId: true } })).map((a) => a.contractId));
    const ids = async (skip: 'kind' | 'stage') => new Set((await this.prisma.contract.findMany({ where: whereOf({ ...q, [skip]: undefined }), select: { id: true } })).map((c) => c.id));
    const [noKind, noStage] = await Promise.all([ids('kind'), ids('stage')]);
    const count = <K extends string>(rows: typeof all, key: (c: (typeof all)[number]) => K) => rows.reduce<Record<string, number>>((n, c) => ({ ...n, [key(c)]: (n[key(c)] ?? 0) + 1 }), {});
    const lots = await this.lotNames(q.project);
    const today = vnDay(new Date());
    return {
      groups: count(all.filter((c) => noKind.has(c.id)), (c) => c.kind),
      stages: count(all.filter((c) => noStage.has(c.id)), (c) => stageOf(c, completed.has(c.id)).code),
      overpaid: all.filter((c) => this.view(c, lots, today).flags.some((f) => f.code === 'OVERPAID')).length,
      sunk: all.filter((c) => c.flags.includes('SUNK_COST')).length,
      history: all.filter((c) => c.flags.includes('HISTORY')).length,
      contractors: [...new Set(all.map((c) => c.contractor).filter(Boolean))].sort((x, y) => x.localeCompare(y, 'vi')),
    };
  }

  /** BR-316: a number is unique once case, spaces, accents and punctuation are ignored. */
  @Get('number-check')
  @Need('pm.contracts.view')
  async numberCheck(@Query('project') project: string, @Query('number') number: string, @Query('except') except?: string) {
    const norm = normNumber(number);
    if (!project || !norm) return { taken: null };
    const all = await this.prisma.contract.findMany({ where: { projectCode: project, number: { not: null }, ...(except && { id: { not: except } }) }, select: { id: true, number: true, name: true } });
    return { taken: all.find((c) => normNumber(c.number) === norm) ?? null };
  }

  /** The figures above the list: count, value of what is signed, bonds to renew, lots with no main contract yet. */
  @Get('summary')
  @Need('pm.contracts.view')
  async summary(@Query('project') project: string, @Query('kind') kind?: string) {
    const today = vnDay(new Date());
    const kinds = listParam(kind, KINDS);
    const [contracts, lots] = await Promise.all([
      this.prisma.contract.findMany({ where: { projectCode: project, status: { not: 'CLOSED' }, ...(kinds && { kind: { in: kinds } }) }, include }),
      this.prisma.lot.findMany({ where: { projectCode: project }, orderBy: { sortOrder: 'asc' }, select: { code: true } }),
    ]);
    // A lot whose contract is settled or suspended still has one; only a lot never contracted is «without».
    const main = new Set((await this.prisma.contract.findMany({ where: { projectCode: project, kind: 'CONSTRUCTION', status: { not: 'DRAFT' } }, select: { lotCode: true } })).map((c) => c.lotCode));
    const bonds = contracts.filter((c) => c.status === 'ACTIVE').flatMap((c) => c.bonds.map((b) => bondState(day(b.expiresOn)!, today)));
    return {
      count: contracts.length,
      active: contracts.filter((c) => c.status === 'ACTIVE').length,
      value: contracts.filter((c) => c.status === 'ACTIVE').reduce((s, c) => s + BigInt(c.value.toFixed(0)), 0n).toString(),
      bondsSoon: bonds.filter((s) => s === 'soon').length,
      bondsExpired: bonds.filter((s) => s === 'expired').length,
      lotsWithout: lots.map((l) => l.code).filter((c) => !main.has(c)),
      // HD-10: an expected contract already commits budget; TT-10: what is owed is summed from the system's own figure.
      committed: contracts.reduce((s, c) => s + BigInt(c.value.toFixed(0)) + BigInt(c.appendixValue?.toFixed(0) ?? '0'), 0n).toString(),
      remaining: contracts.reduce((s, c) => s + (remaining(moneyOf(c)) ?? 0n), 0n).toString(),
      suspended: contracts.filter((c) => c.status === 'SUSPENDED').length,
      issues: contracts.filter((c) => issues(moneyOf(c)).length).length,
      ...(await this.cards(project, kinds)),
    };
  }

  /** The construction side as the mock-up books it: one row per lot, the lots still without a contract included. */
  @Get('lots')
  @Need('pm.contracts.view')
  async lots(@Query('project') project: string) {
    const today = vnDay(new Date());
    const [lots, contracts, steps] = await Promise.all([
      this.prisma.lot.findMany({ where: { projectCode: project }, orderBy: { sortOrder: 'asc' }, select: { code: true, name: true } }),
      this.prisma.contract.findMany({ where: { projectCode: project, kind: 'CONSTRUCTION', status: { not: 'DRAFT' } }, include, orderBy: { signedOn: 'asc' } }),
      this.prisma.lotStep.findMany({ where: { projectCode: project }, select: { lotCode: true, code: true } }),
    ]);
    const bondOf = (c: (typeof contracts)[number], k: 'PERFORMANCE' | 'INSURANCE') => {
      const b = c.bonds.filter((x) => x.kind === k).at(-1);
      return b ? { expiresOn: day(b.expiresOn)!, days: Math.round((Date.parse(day(b.expiresOn)!) - Date.parse(today)) / 86_400_000) } : null;
    };
    return lots.map((l) => {
      const c = contracts.filter((x) => x.lotCode === l.code).at(-1);
      // Without a contract the lot is somewhere in its selection: tendered, or not yet.
      const stage = steps.some((s) => s.lotCode === l.code && s.code === '1.1') ? 'Đang lựa chọn nhà thầu' : 'Chưa lựa chọn nhà thầu';
      return {
        code: l.code, name: l.name, stage: c ? null : stage,
        contract: c ? {
          id: c.id, number: c.number, contractor: c.contractor, value: c.value.toFixed(0), status: c.status, advanceRate: c.advanceRate === null ? null : Number(c.advanceRate),
          paid: c.paid.toFixed(0), remaining: remaining(moneyOf(c))?.toString() ?? null, bond: bondOf(c, 'PERFORMANCE'), insurance: bondOf(c, 'INSURANCE'),
        } : null,
      };
    });
  }

  @Get(':id')
  @Need('pm.contracts.view')
  async one(@Param('id', ParseUUIDPipe) id: string) {
    const c = await this.prisma.contract.findUnique({ where: { id }, include });
    if (!c) throw new NotFoundException('Không tìm thấy hợp đồng.');
    return this.view(c, await this.lotNames(c.projectCode), vnDay(new Date()));
  }

  @Post()
  @Need('pm.contracts')
  async create(@Body(body(CreateContract)) dto: CreateContract, @Req() req: AuthedRequest) {
    if (!dto.name || !dto.contractor || !dto.value) throw new BadRequestException('Cần tên, nhà thầu và giá trị hợp đồng.');
    await this.check(dto.projectCode, dto, null, req.auth);
    const created = await this.prisma.contract
      .create({ data: { ...this.data(dto), projectCode: dto.projectCode, number: dto.number || null, name: dto.name, contractor: dto.contractor, value: dto.value, search: searchText(dto.number, dto.name, dto.contractor), createdById: req.auth.sub, bonds: { create: (dto.bonds ?? []).map(bond) } }, include })
      .catch((e) => friendlyWriteError(e, { unique: 'Số hợp đồng này đã có trong dự án.' }));
    return this.view(created, await this.lotNames(dto.projectCode), vnDay(new Date()));
  }

  /** Bonds come as the whole list: what is left out is gone, as on the form. */
  @Patch(':id')
  @Need('pm.contracts')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(ContractFields)) dto: ContractFields, @Req() req: AuthedRequest) {
    const cur = await this.prisma.contract.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không tìm thấy hợp đồng.');
    await this.check(cur.projectCode, dto, cur, req.auth);
    const number = dto.number === undefined ? cur.number : dto.number || null, name = dto.name ?? cur.name, contractor = dto.contractor ?? cur.contractor;
    const kept = await this.keptBonds(id, cur.status, dto.bonds);
    const updated = await this.prisma.$transaction(async (tx) => {
      if (dto.bonds) {
        await tx.contractBond.deleteMany({ where: { contractId: id, id: { notIn: kept.map((b) => b.id!) } } });
        for (const b of kept) await tx.contractBond.update({ where: { id: b.id }, data: bond(b) });
      }
      return tx.contract.update({
        where: { id },
        data: { ...this.data(dto), number, name, contractor, ...(dto.value && { value: dto.value }), search: searchText(number, name, contractor), ...(dto.bonds && { bonds: { create: dto.bonds.filter((b) => !b.id).map(bond) } }) },
        include,
      });
    }).catch((e) => friendlyWriteError(e, { unique: 'Số hợp đồng này đã có trong dự án.' }));
    return this.view(updated, await this.lotNames(cur.projectCode), vnDay(new Date()));
  }

  @Delete(':id')
  @Need('pm.contracts')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const cur = await this.prisma.contract.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không tìm thấy hợp đồng.');
    if (cur.status !== 'DRAFT') throw new ConflictException('Chỉ xoá được hợp đồng dự kiến ký; hợp đồng đã ký thì chuyển sang «Đã thanh lý».');
    await this.prisma.contract.delete({ where: { id } });
    return { ok: true };
  }

  /** Bonds sent back with their id keep their versions; on a signed contract their terms change only by «Gia hạn, điều chỉnh». */
  private async keptBonds(contractId: string, status: string, sent: BondDto[] | undefined) {
    const withId = (sent ?? []).filter((b) => b.id);
    if (!withId.length) return [];
    const have = new Map((await this.prisma.contractBond.findMany({ where: { contractId, id: { in: withId.map((b) => b.id!) } } })).map((b) => [b.id, b]));
    for (const b of withId) {
      const h = have.get(b.id!);
      if (!h) throw new BadRequestException('Bảo lãnh không thuộc hợp đồng này.');
      const changed = h.kind !== b.kind || h.number !== (b.number ?? '') || (h.amount?.toFixed(0) ?? null) !== (b.amount || null) || day(h.expiresOn) !== b.expiresOn.slice(0, 10);
      if (changed && status !== 'DRAFT') throw new ConflictException(`Bảo lãnh ${h.number || ''} của hợp đồng đã ký chỉ đổi qua «Gia hạn, điều chỉnh» để có phiên bản được duyệt.`);
    }
    return withId;
  }

  /** A lot has one main construction contract (spec 12.1); signing needs the date it was signed. */
  private async check(project: string, dto: ContractFields, cur: Prisma.ContractGetPayload<object> | null, who: AuthedRequest['auth']) {
    const lotCode = dto.lotCode === undefined ? cur?.lotCode ?? null : dto.lotCode;
    const kind = dto.kind ?? cur?.kind ?? 'CONSTRUCTION';
    const status = dto.status ?? cur?.status ?? 'DRAFT';
    if (lotCode && !(await this.prisma.lot.findUnique({ where: { projectCode_code: { projectCode: project, code: lotCode } } }))) throw new BadRequestException(`Dự án không có gói ${lotCode}.`);
    if (kind === 'CONSTRUCTION' && !lotCode) throw new BadRequestException('Hợp đồng thi công phải gắn với một gói thầu.');
    if (kind === 'CONSTRUCTION' && status !== 'CLOSED') {
      const other = await this.prisma.contract.findFirst({ where: { projectCode: project, lotCode, kind: 'CONSTRUCTION', status: { not: 'CLOSED' }, ...(cur && { id: { not: cur.id } }) } });
      if (other) throw new ConflictException(`Gói ${lotCode} đã có hợp đồng thi công ${other.number}.`);
    }
    const signed = dto.signedOn === undefined ? cur?.signedOn : dto.signedOn;
    // Only the move out of «dự kiến ký» asks for the date: records loaded from the old book often lack it.
    if (status !== 'DRAFT' && (cur?.status ?? 'DRAFT') === 'DRAFT' && !signed) throw new BadRequestException('Ghi ngày ký trước khi chuyển hợp đồng sang hiệu lực.');
    if (kind === 'CONSTRUCTION' && status !== 'DRAFT' && lotCode) {
      const lot = await this.prisma.lot.findUnique({ where: { projectCode_code: { projectCode: project, code: lotCode } } });
      if (lot && !lot.planDecisionRef) throw new ConflictException(`Gói ${lotCode} còn dự kiến: cần quyết định phê duyệt kế hoạch lựa chọn nhà thầu trước khi ký hợp đồng.`);
    }
    const big = (v: string | null | undefined, was: Prisma.Decimal | null | undefined) => (v === undefined ? (was == null ? null : BigInt(was.toFixed(0))) : v ? BigInt(v) : null);
    const money: ContractMoney = {
      number: dto.number === undefined ? cur?.number ?? null : dto.number || null, status,
      value: big(dto.value, cur?.value) ?? 0n, appendixValue: big(dto.appendixValue, cur?.appendixValue), settledValue: big(dto.settledValue, cur?.settledValue), paid: big(dto.paid, cur?.paid) ?? 0n,
    };
    if (dto.number && money.number) {
      const norm = normNumber(money.number);
      const same = (await this.prisma.contract.findMany({ where: { projectCode: project, number: { not: null }, ...(cur && { id: { not: cur.id } }) }, select: { number: true } })).find((c) => normNumber(c.number) === norm);
      if (same) {
        const summary = `Số hợp đồng ${money.number} trùng hợp đồng ${same.number} của dự án`;
        await logBlock(this.prisma, who, { project, rule: 'BR-316', kind: 'Hợp đồng', ref: money.number, summary });
        throw new ConflictException(`${summary}.`);
      }
    }
    const costCode = dto.costCode === undefined ? cur?.costCode : dto.costCode;
    if (costCode && !(await this.prisma.costCode.findUnique({ where: { code: costCode } }))) throw new BadRequestException(`Không có mã chi phí ${costCode}.`);
    const partyA = dto.partyA ?? cur?.partyA ?? '', contractor = dto.contractor ?? cur?.contractor ?? '';
    if (partyA && fold(partyA) === fold(contractor)) throw new BadRequestException('Bên A và nhà thầu phải là hai bên khác nhau.');
    const packageId = dto.packageId === undefined ? cur?.packageId : dto.packageId;
    if (packageId) {
      const pkg = (await packagePrices(this.prisma, project)).find((x) => x.id === packageId);
      if (!pkg) throw new BadRequestException('Gói thầu phải thuộc dự án của hợp đồng.');
      // BR-309: the contract may not exceed the package's control price.
      if (pkg.control !== null && (dto.value !== undefined || dto.packageId !== undefined) && money.value > pkg.control) {
        const summary = `Giá hợp đồng ${money.value.toString()} đ vượt giá gói kiểm soát ${pkg.control.toString()} đ của gói ${pkg.code}`;
        await logBlock(this.prisma, who, { project, rule: 'BR-309', kind: 'Hợp đồng', ref: money.number ?? '', summary });
        throw new ConflictException(`${summary}.`);
      }
    }
    const blocked = blockers(money);
    if (blocked.length) throw new BadRequestException(blocked.join(' '));
    // Records typed straight in as signed come from the old books; only a contract drafted here waits for Pháp chế.
    if (cur && cur.status === 'DRAFT' && status !== 'DRAFT') await assertLegalCleared(this.prisma, { id: cur.id, value: money.value, body: cur.body });
  }

  private data(dto: ContractFields) {
    return {
      ...(dto.lotCode !== undefined && { lotCode: dto.lotCode || null }),
      ...(dto.kind && { kind: dto.kind }), ...(dto.priceType && { priceType: dto.priceType }), ...(dto.status && { status: dto.status }),
      ...(dto.advanceRate !== undefined && { advanceRate: dto.advanceRate }), ...(dto.recoveryRate !== undefined && { recoveryRate: dto.recoveryRate }),
      ...(dto.retentionRate !== undefined && { retentionRate: dto.retentionRate }), ...(dto.maxPayRate !== undefined && { maxPayRate: dto.maxPayRate }),
      ...(dto.paymentTerms !== undefined && { paymentTerms: dto.paymentTerms }), ...(dto.latePenalty !== undefined && { latePenalty: dto.latePenalty }),
      ...(dto.note !== undefined && { note: dto.note }),
      ...(dto.appendixValue !== undefined && { appendixValue: dto.appendixValue || null }), ...(dto.settledValue !== undefined && { settledValue: dto.settledValue || null }),
      ...(dto.paid !== undefined && { paid: dto.paid || '0' }), ...(dto.disputed !== undefined && { disputed: dto.disputed || null }), resolveBy: date(dto.resolveBy),
      signedOn: date(dto.signedOn), startsOn: date(dto.startsOn), endsOn: date(dto.endsOn),
      ...(dto.costCode !== undefined && { costCode: dto.costCode || null }), ...(dto.partyA !== undefined && { partyA: dto.partyA }),
      ...(dto.valueBeforeTax !== undefined && { valueBeforeTax: dto.valueBeforeTax || null }), ...(dto.vatRate !== undefined && { vatRate: dto.vatRate }),
      ...(dto.taxAmount !== undefined && { taxAmount: dto.taxAmount || null }), ...(dto.advanceMax !== undefined && { advanceMax: dto.advanceMax || null }),
      ...(dto.paymentTermDays !== undefined && { paymentTermDays: dto.paymentTermDays }), ...(dto.flags && { flags: dto.flags }), ...(dto.packageId !== undefined && { packageId: dto.packageId || null }),
    };
  }

  /** SCR-T3-04 cards, over the whole project and kind, never the filter: effective value, approved spend, advance balance, claims waiting. */
  private async cards(project: string, kinds: ContractKind[] | undefined) {
    const all = await this.prisma.contract.findMany({ where: { projectCode: project, status: { not: 'DRAFT' }, ...(kinds && { kind: { in: kinds } }) } });
    const f = [...(await figuresOf(this.prisma, all)).values()];
    return {
      effective: f.reduce((t, x) => t + x.effective, 0n).toString(),
      approvedSpend: f.reduce((t, x) => t + (x.approvedSpend ?? 0n), 0n).toString(),
      advanceBalance: f.reduce((t, x) => t + advanceBalance(x), 0n).toString(),
      withAdvance: f.filter((x) => advanceBalance(x) > 0n).length,
      pending: f.reduce((t, x) => t + x.pending, 0),
      pendingAmount: f.reduce((t, x) => t + x.pendingAmount, 0n).toString(),
    };
  }

  private async lotNames(project: string) {
    return new Map((await this.prisma.lot.findMany({ where: { projectCode: project }, select: { code: true, name: true } })).map((l) => [l.code, l.name]));
  }

  /** HD-04's figures that need no payment yet: the advance it allows; paid and retained come with TT-02. */
  private view(c: Prisma.ContractGetPayload<{ include: typeof include }>, lots: Map<string, string>, today: string) {
    const value = c.value.toFixed(0);
    const bonds = c.bonds.map((b) => ({ id: b.id, kind: b.kind, number: b.number, issuer: b.issuer, amount: b.amount?.toFixed(0) ?? null, expiresOn: day(b.expiresOn)!, state: bondState(day(b.expiresOn)!, today) }));
    const rate = (r: Prisma.Decimal | null) => (r === null ? null : Number(r));
    return {
      id: c.id, projectCode: c.projectCode, lot: c.lotCode ? { code: c.lotCode, name: lots.get(c.lotCode) ?? c.lotCode } : null,
      number: c.number, name: c.name, kind: c.kind, contractor: c.contractor, value, priceType: c.priceType,
      advanceRate: rate(c.advanceRate), recoveryRate: rate(c.recoveryRate), retentionRate: rate(c.retentionRate), maxPayRate: rate(c.maxPayRate),
      advance: c.advanceRate === null ? null : (BigInt(value) * BigInt(Math.round(Number(c.advanceRate) * 100)) / 10000n).toString(),
      paymentTerms: c.paymentTerms, latePenalty: c.latePenalty, signedOn: day(c.signedOn), startsOn: day(c.startsOn), endsOn: day(c.endsOn),
      appendixValue: c.appendixValue?.toFixed(0) ?? null, settledValue: c.settledValue?.toFixed(0) ?? null, paid: c.paid.toFixed(0),
      remaining: remaining(moneyOf(c))?.toString() ?? null, issues: issues(moneyOf(c)),
      disputed: c.disputed?.toFixed(0) ?? null, resolveBy: day(c.resolveBy), sourceDocumentId: c.sourceDocumentId,
      status: c.status, note: c.note, bonds,
      costCode: c.costCode, packageId: c.packageId, partyA: c.partyA, valueBeforeTax: c.valueBeforeTax?.toFixed(0) ?? null, vatRate: rate(c.vatRate), taxAmount: c.taxAmount?.toFixed(0) ?? null,
      advanceMax: c.advanceMax?.toFixed(0) ?? null, paymentTermDays: c.paymentTermDays, storedFlags: c.flags,
      flags: flagsOf(c).map((code) => ({ code, label: FLAG_LABEL[code] ?? code })), taxMismatch: taxMismatch(c),
      // The soonest bond still to watch drives the list's warning.
      watch: c.status === 'ACTIVE' ? bonds.find((b) => b.state !== 'ok') ?? null : null,
    };
  }
}

const bond = (b: BondDto) => ({ kind: b.kind, number: b.number ?? '', issuer: b.issuer ?? '', amount: b.amount || null, expiresOn: new Date(b.expiresOn) });

/** BR-317: before tax plus tax must make the value; a loaded record that does not is shown, not refused. */
function taxMismatch(c: { value: Prisma.Decimal; valueBeforeTax: Prisma.Decimal | null; taxAmount: Prisma.Decimal | null }) {
  if (c.valueBeforeTax === null || c.taxAmount === null) return false;
  return !c.valueBeforeTax.plus(c.taxAmount).equals(c.value);
}

/** The stage is worked out, so the filter speaks in the conditions that make it. */
function whereOf(q: ListQuery): Prisma.ContractWhereInput {
  return {
    projectCode: q.project,
    ...(q.q?.trim() && { search: { contains: fold(q.q.trim()) } }),
    ...(listParam(q.kind, KINDS) && { kind: { in: listParam(q.kind, KINDS) } }),
    ...(listParam(q.status, STATUSES) && { status: { in: listParam(q.status, STATUSES) } }),
    ...(q.lot && { lotCode: { in: q.lot.split(',') } }),
    ...(q.costCode && { costCode: { in: q.costCode.split(',') } }),
    ...(q.contractor && { contractor: { in: q.contractor.split(',') } }),
    ...(listParam(q.flag, STORED_FLAGS) && { flags: { hasSome: listParam(q.flag, STORED_FLAGS) } }),
    ...(q.flag?.split(',').includes('MISSING_COST_CODE') && { costCode: null }),
    ...stageWhere(listParam(q.stage, STAGES)),
    ...((isDay(q.from) || isDay(q.to)) && { signedOn: { ...(isDay(q.from) && { gte: new Date(q.from!) }), ...(isDay(q.to) && { lte: new Date(q.to!) }) } }),
  };
}

const isDay = (v: string | undefined) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

function stageWhere(stages: string[] | undefined): Prisma.ContractWhereInput {
  if (!stages) return {};
  const settled: Prisma.ContractWhereInput = { settledValue: { not: null } };
  const done: Prisma.ContractWhereInput = { acceptances: { some: { kind: 'COMPLETION' } } };
  const or: Prisma.ContractWhereInput[] = [];
  if (stages.includes('NOT_SIGNED')) or.push({ status: 'DRAFT' });
  if (stages.includes('LIQUIDATED')) or.push({ status: 'CLOSED' }, { status: 'ACTIVE', ...settled });
  if (stages.includes('TERMINATED')) or.push({ status: 'SUSPENDED' });
  if (stages.includes('ACCEPTED')) or.push({ status: 'ACTIVE', settledValue: null, ...done });
  if (stages.includes('IN_PROGRESS')) or.push({ status: 'ACTIVE', settledValue: null, NOT: done });
  return { AND: [{ OR: or }] };
}
