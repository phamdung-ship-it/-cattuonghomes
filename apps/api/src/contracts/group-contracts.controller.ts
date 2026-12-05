import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, searchText, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsNumberString, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { randomUUID } from 'node:crypto';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError, listParam, paged, pageArgs, searchWhere, type ListQuery } from '../common/list';
import type { GroupContractStatus, GroupTier, Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { buildLedger } from './ledger';

const TIERS: GroupTier[] = ['A_B', 'B_B1', 'B1_B2', 'OTHER'];
const STATUSES: GroupContractStatus[] = ['DRAFT', 'AWAITING_SIGNATURE', 'EFFECTIVE', 'IN_PROGRESS', 'SUSPENDED', 'COMPLETED', 'SETTLED', 'LIQUIDATED', 'TERMINATED', 'EXPIRED'];
const CLOSED: GroupContractStatus[] = ['LIQUIDATED', 'TERMINATED', 'EXPIRED'];
const LOCKED = 'Hợp đồng đã thanh lý, chấm dứt hoặc hết hạn nên không ghi thêm phát sinh.';
const ENTRY = { ACCEPTANCE: 'Nghiệm thu', PAYMENT: 'Thanh toán', ADVANCE: 'Tạm ứng' } as const;
type EntryKind = keyof typeof ENTRY;

class GroupFields {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 80) number?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 400) name?: string;
  @IsOptional() @IsIn(TIERS) tier?: GroupTier;
  @IsOptional() @IsUUID() parentId?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) partyA?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) partyB?: string;
  @IsOptional() @IsString() @Length(0, 20) partnerTaxCode?: string | null;
  @IsOptional() @IsNumberString({ no_symbols: true }) value?: string | null;
  @IsOptional() @IsDateString({ strict: true }) signedOn?: string | null;
  @IsOptional() @IsIn(STATUSES) status?: GroupContractStatus;
  @IsOptional() @IsBoolean() needsConfirmation?: boolean;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}

class CreateGroup extends GroupFields {
  @IsString() @Length(1, 20) projectCode!: string;
}

class EntryDto {
  @IsIn(Object.keys(ENTRY)) kind!: EntryKind;
  @IsDateString({ strict: true }) on!: string;
  @IsNumberString({ no_symbols: true }) amount!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) refCode?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) description?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) retention?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) recovery?: string;
}

class CancelDto {
  @Transform(trim) @IsString() @Length(5, 500, { message: 'Lý do hủy cần ít nhất 5 ký tự.' }) reason!: string;
}

const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');
const include = { parent: { select: { id: true, number: true } }, _count: { select: { children: true, items: true } } } as const satisfies Prisma.GroupContractInclude;

/**
 * Sổ hợp đồng dự án (customer `tapdoan`): the group register under each investor contract. Lower tiers are parts of the
 * tier above, so the screen sums each tier on its own and never across tiers.
 */
@Controller('group-contracts')
export class GroupContractsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @Need('pm.contracts.view')
  async list(@Query() q: ListQuery) {
    if (!q.project) return { items: [], total: 0 };
    const where = this.where(q);
    const page = await paged(
      this.prisma.groupContract.findMany({ where, include, ...pageArgs(q, ['number', 'signedOn?', 'value?', 'tier', 'name'], 'signedOn?:desc', 'number') }),
      this.prisma.groupContract.count({ where }),
    );
    const paid = await this.paidOf(page.items.map((g) => g.id));
    return { ...page, items: page.items.map((g) => this.view(g, paid.get(g.id))) };
  }

  /** Counts and signed value per tier and per status, for the chips; values of different tiers are not added. */
  @Get('summary')
  @Need('pm.contracts.view')
  async summary(@Query('project') project: string) {
    const [tiers, statuses, confirm] = await Promise.all([
      this.prisma.groupContract.groupBy({ by: ['tier'], where: { projectCode: project }, _count: true, _sum: { value: true } }),
      this.prisma.groupContract.groupBy({ by: ['status'], where: { projectCode: project }, _count: true }),
      this.prisma.groupContract.count({ where: { projectCode: project, needsConfirmation: true } }),
    ]);
    return {
      tiers: TIERS.map((t) => { const x = tiers.find((r) => r.tier === t); return { tier: t, count: x?._count ?? 0, value: big(x?._sum.value).toString() }; }),
      statuses: statuses.map((s) => ({ status: s.status, count: s._count })),
      needsConfirmation: confirm,
    };
  }

  @Get(':id')
  @Need('pm.contracts.view')
  async one(@Param('id', ParseUUIDPipe) id: string) {
    const g = await this.prisma.groupContract.findUnique({
      where: { id },
      include: { ...include, children: { select: { id: true, number: true, name: true, tier: true, partyB: true, value: true }, orderBy: { number: 'asc' } }, acceptances: { orderBy: [{ kind: 'asc' }, { number: 'asc' }] }, appendices: { orderBy: { number: 'asc' } } },
    });
    if (!g) throw new NotFoundException('Không tìm thấy hợp đồng trong sổ dự án.');
    const paid = await this.paidOf([id]);
    return {
      ...this.view(g, paid.get(id)),
      children: g.children.map((c) => ({ ...c, value: c.value?.toFixed(0) ?? null })),
      acceptances: g.acceptances.map((a) => ({ ...a, plannedOn: day(a.plannedOn), actualOn: day(a.actualOn), value: a.value?.toFixed(0) ?? null, cumulativePct: a.cumulativePct === null ? null : Number(a.cumulativePct) })),
      appendices: g.appendices,
    };
  }

  @Get(':id/items')
  @Need('pm.contracts.view')
  async items(@Param('id', ParseUUIDPipe) id: string) {
    const g = await this.prisma.groupContract.findUnique({ where: { id }, include: { items: { orderBy: { lineNo: 'asc' } } } });
    if (!g) throw new NotFoundException('Không tìm thấy hợp đồng trong sổ dự án.');
    return {
      value: g.value?.toFixed(0) ?? null,
      total: g.items.reduce((s, i) => s + big(i.amount), 0n).toString(),
      items: g.items.map((i) => ({ id: i.id, lineNo: i.lineNo, category: i.category, name: i.name, unit: i.unit, quantity: i.quantity.toString(), unitPrice: i.unitPrice.toString(), amount: i.amount.toFixed(0) })),
    };
  }

  @Get(':id/ledger')
  @Need('pm.contracts.view')
  async ledger(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const g = await this.prisma.groupContract.findUnique({ where: { id } });
    if (!g) throw new NotFoundException('Không tìm thấy hợp đồng trong sổ dự án.');
    return this.ledgerOf(g, can(req.auth, 'pm.payments'));
  }

  @Post()
  @Need('pm.contracts')
  async create(@Body(body(CreateGroup)) dto: CreateGroup) {
    if (!dto.number || !dto.name || !dto.tier) throw new BadRequestException('Cần số, tên và cấp hợp đồng.');
    await this.check(dto.projectCode, dto, null);
    const g = await this.prisma.groupContract.create({ data: { ...this.data(dto), projectCode: dto.projectCode, number: dto.number, name: dto.name, tier: dto.tier, search: searchText(dto.number, dto.name, dto.partyA, dto.partyB) }, include })
      .catch((e) => friendlyWriteError(e));
    return this.view(g, undefined);
  }

  @Patch(':id')
  @Need('pm.contracts')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(GroupFields)) dto: GroupFields) {
    const cur = await this.prisma.groupContract.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không tìm thấy hợp đồng trong sổ dự án.');
    await this.check(cur.projectCode, dto, cur);
    const number = dto.number ?? cur.number, name = dto.name ?? cur.name, partyA = dto.partyA ?? cur.partyA, partyB = dto.partyB ?? cur.partyB;
    const g = await this.prisma.groupContract.update({ where: { id }, data: { ...this.data(dto), number, name, ...(dto.tier && { tier: dto.tier }), search: searchText(number, name, partyA, partyB) }, include })
      .catch((e) => friendlyWriteError(e));
    return this.view(g, (await this.paidOf([id])).get(id));
  }

  @Delete(':id')
  @Need('pm.contracts')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const g = await this.prisma.groupContract.findUnique({ where: { id }, include: { _count: { select: { children: true, entries: true, items: true } } } });
    if (!g) throw new NotFoundException('Không tìm thấy hợp đồng trong sổ dự án.');
    if (g._count.children) throw new ConflictException('Hợp đồng còn hợp đồng cấp dưới; chuyển chúng sang hợp đồng cha khác trước.');
    if (g._count.entries || g._count.items) throw new ConflictException('Hợp đồng đã có bảng khối lượng hoặc phát sinh tài chính; chuyển sang «Thanh lý» hoặc «Chấm dứt» thay vì xoá.');
    await this.prisma.groupContract.delete({ where: { id } });
    return { ok: true };
  }

  /** «Thêm nghiệm thu / thanh toán / tạm ứng»: a payment carries its retention and advance recovery as information lines. */
  @Post(':id/entries')
  @Need('pm.payments')
  async addEntry(@Param('id', ParseUUIDPipe) id: string, @Body(body(EntryDto)) dto: EntryDto, @Req() req: AuthedRequest) {
    const g = await this.prisma.groupContract.findUnique({ where: { id } });
    if (!g) throw new NotFoundException('Không tìm thấy hợp đồng trong sổ dự án.');
    if (CLOSED.includes(g.status)) throw new ConflictException(LOCKED);
    const amount = BigInt(dto.amount);
    if (amount <= 0n) throw new BadRequestException('Số tiền phải là số nguyên dương, đơn vị đồng.');
    const batch = randomUUID();
    const on = new Date(dto.on);
    const base = { contractId: id, on, refCode: dto.refCode || null, batch, manual: true, createdById: req.auth.sub };
    const extra = (kind: 'RETENTION' | 'ADVANCE_RECOVERY', v: string | undefined, description: string) => (dto.kind === 'PAYMENT' && v && BigInt(v) > 0n ? [{ ...base, kind, description, info: v }] : []);
    await this.prisma.groupContractEntry.createMany({
      data: [
        { ...base, kind: dto.kind, description: dto.description || `${ENTRY[dto.kind]}${dto.refCode ? ` ${dto.refCode}` : ''}`, debit: dto.kind === 'ACCEPTANCE' ? dto.amount : '0', credit: dto.kind === 'ACCEPTANCE' ? '0' : dto.amount },
        ...extra('RETENTION', dto.retention, 'Giữ lại, đã trừ trong đợt thanh toán'),
        ...extra('ADVANCE_RECOVERY', dto.recovery, 'Thu hồi tạm ứng, đã trừ trong đợt thanh toán'),
      ],
    });
    return this.ledgerOf(g, true);
  }

  /** Only lines typed here are cancelled, with the lines written with them; loaded figures stay as the old books had them. */
  @Post('entries/:entryId/cancel')
  @Need('pm.payments')
  async cancel(@Param('entryId', ParseUUIDPipe) entryId: string, @Body(body(CancelDto)) dto: CancelDto, @Req() req: AuthedRequest) {
    const e = await this.prisma.groupContractEntry.findUnique({ where: { id: entryId }, include: { contract: true } });
    if (!e || e.cancelledAt) throw new NotFoundException('Không tìm thấy phát sinh.');
    if (!e.manual) throw new ConflictException('Chỉ hủy được phát sinh ghi tay; số liệu nạp từ hệ thống cũ giữ nguyên.');
    if (CLOSED.includes(e.contract.status)) throw new ConflictException(LOCKED);
    if (!can(req.auth, 'pm.payments')) throw new ForbiddenException();
    await this.prisma.groupContractEntry.updateMany({ where: { cancelledAt: null, ...(e.batch ? { batch: e.batch } : { id: e.id }) }, data: { cancelledAt: new Date(), cancelledById: req.auth.sub, cancelReason: dto.reason } });
    return this.ledgerOf(e.contract, true);
  }

  private where(q: ListQuery): Prisma.GroupContractWhereInput {
    return {
      projectCode: q.project,
      ...searchWhere(q.q),
      ...(listParam(q.tier, TIERS) && { tier: { in: listParam(q.tier, TIERS) } }),
      ...(listParam(q.status, STATUSES) && { status: { in: listParam(q.status, STATUSES) } }),
      ...(q.review === 'true' && { needsConfirmation: true }),
      ...(q.parent && { parentId: q.parent }),
    };
  }

  private async check(project: string, dto: GroupFields, cur: { id: string; tier: GroupTier } | null) {
    if (dto.parentId) {
      const p = await this.prisma.groupContract.findUnique({ where: { id: dto.parentId } });
      if (!p || p.projectCode !== project) throw new BadRequestException('Hợp đồng cha phải thuộc cùng dự án.');
      if (cur && p.id === cur.id) throw new BadRequestException('Hợp đồng không là cha của chính nó.');
      const tier = dto.tier ?? cur?.tier;
      const above: Partial<Record<GroupTier, GroupTier>> = { B_B1: 'A_B', B1_B2: 'B_B1' };
      if (tier && above[tier] && p.tier !== above[tier]) throw new BadRequestException('Hợp đồng cha phải ở cấp ngay trên.');
    }
    if (dto.partnerTaxCode && !(await this.prisma.partner.findUnique({ where: { taxCode: dto.partnerTaxCode } }))) throw new BadRequestException('Không có đối tác với mã số thuế này.');
  }

  private data(dto: GroupFields) {
    return {
      ...(dto.parentId !== undefined && { parentId: dto.parentId }), ...(dto.partyA !== undefined && { partyA: dto.partyA }), ...(dto.partyB !== undefined && { partyB: dto.partyB }),
      ...(dto.partnerTaxCode !== undefined && { partnerTaxCode: dto.partnerTaxCode || null }), ...(dto.value !== undefined && { value: dto.value || null }),
      ...(dto.signedOn !== undefined && { signedOn: dto.signedOn ? new Date(dto.signedOn) : null }), ...(dto.status && { status: dto.status }),
      ...(dto.needsConfirmation !== undefined && { needsConfirmation: dto.needsConfirmation }), ...(dto.note !== undefined && { note: dto.note }),
    };
  }

  /** «Đã thanh toán» is every amount that lowered the debt; «Số đợt đã TT» counts the payment lines. */
  private async paidOf(ids: string[]) {
    const rows = await this.prisma.groupContractEntry.findMany({ where: { contractId: { in: ids }, cancelledAt: null }, select: { contractId: true, kind: true, credit: true } });
    const out = new Map<string, { paid: bigint; count: number }>();
    for (const r of rows) {
      const x = out.get(r.contractId) ?? { paid: 0n, count: 0 };
      x.paid += big(r.credit);
      if (r.kind === 'PAYMENT') x.count++;
      out.set(r.contractId, x);
    }
    return out;
  }

  private async ledgerOf(g: { id: string; status: GroupContractStatus }, mayWrite: boolean) {
    const rows = await this.prisma.groupContractEntry.findMany({ where: { contractId: g.id, cancelledAt: null } });
    const open = !CLOSED.includes(g.status) && mayWrite;
    return {
      ...buildLedger(rows.map((r) => ({ id: r.id, on: day(r.on), kind: r.kind, refCode: r.refCode, description: r.description, debit: big(r.debit), credit: big(r.credit), info: r.info === null ? null : big(r.info), canCancel: open && r.manual }))),
      canAdd: open,
      lockReason: CLOSED.includes(g.status) ? LOCKED : null,
    };
  }

  private view(g: Prisma.GroupContractGetPayload<{ include: typeof include }>, paid: { paid: bigint; count: number } | undefined) {
    return {
      id: g.id, projectCode: g.projectCode, number: g.number, name: g.name, tier: g.tier, parent: g.parent, partyA: g.partyA, partyB: g.partyB, partnerTaxCode: g.partnerTaxCode,
      value: g.value?.toFixed(0) ?? null, signedOn: day(g.signedOn), status: g.status, needsConfirmation: g.needsConfirmation, note: g.note,
      paid: (paid?.paid ?? 0n).toString(), paidCount: paid?.count ?? 0, children: g._count.children, itemCount: g._count.items,
    };
  }
}
