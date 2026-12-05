import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { big, nextCode, vnToday } from './common';
import { commissionOf, EARNING_KINDS, netPayable, payableOf, pitOf, type PolicyTerms } from './commission-entry';

const KINDS = ['MANUAL', 'BONUS', 'ADJUST', 'ADVANCE', 'CLAWBACK'];
const LOCKED = ['IN_APPROVAL', 'APPROVED', 'PAID'];
const MONEY = 100_000_000_000;

class EntryDto {
  @IsIn(KINDS) kind!: string;
  @IsOptional() @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Chọn tháng đối soát.' }) period?: string;
  @IsUUID() agentId!: string;
  @IsOptional() @IsUUID() contractId?: string | null;
  @IsOptional() @IsUUID() policyId?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) dealRef?: string;
  @IsOptional() @IsInt() @Min(0) @Max(MONEY) base?: number | null;
  @IsOptional() @IsInt() @Min(-MONEY) @Max(MONEY) amount?: number | null;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}
class PayDto {
  @IsDateString({ strict: true }) paidOn!: string;
  @IsOptional() @IsInt() @Min(1) @Max(MONEY) amount?: number;
  @Transform(trim) @IsString() @Length(1, 60) voucher!: string;
}
class ConfirmDto {
  @IsDateString({ strict: true }) confirmedOn!: string;
}

type Row = Awaited<ReturnType<PrismaService['saleCommissionEntry']['findFirstOrThrow']>>;
const num = (v: { toString(): string }) => Number(v);

/** Their «Đối soát hoa hồng»: one line per deal, the tax withheld, what may be paid, paid by the accountant only. */
@Controller('sale/commission-entries')
export class SaleCommissionEntriesController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @Need('sale.view')
  async list(@Req() req: AuthedRequest, @Query('agentId') agentId?: string, @Query('period') period?: string, @Query('status') status?: string, @Query('kind') kind?: string) {
    const rows = await this.prisma.saleCommissionEntry.findMany({
      where: { ...(agentId && { agentId }), ...(period && { period }), ...(status && { status }), ...(kind && { kind }) },
      orderBy: [{ period: 'desc' }, { code: 'desc' }], take: 2000,
    });
    const [agents, contracts, policies] = await Promise.all([
      this.prisma.saleAgent.findMany({ where: { id: { in: rows.map((r) => r.agentId) } }, select: { id: true, code: true, name: true } }),
      this.prisma.saleContract.findMany({ where: { id: { in: rows.flatMap((r) => (r.contractId ? [r.contractId] : [])) } }, select: { id: true, code: true, contractNo: true, unit: { select: { code: true } } } }),
      this.prisma.saleCommissionPolicy.findMany({ where: { id: { in: rows.flatMap((r) => (r.policyId ? [r.policyId] : [])) } }, select: { id: true, code: true } }),
    ]);
    return {
      canEdit: can(req.auth, 'sale.agents'), canApprove: can(req.auth, 'sale.team'), canPay: can(req.auth, 'fin.pay'),
      items: rows.map((r) => {
        const k = contracts.find((c) => c.id === r.contractId);
        const l = { amount: num(r.amount), net: num(r.net), payable: num(r.payable) };
        return {
          ...r, base: num(r.base), amount: l.amount, tax: num(r.tax), net: l.net, payable: l.payable, paid: num(r.paid), paidOn: day(r.paidOn), confirmedOn: day(r.confirmedOn),
          netPayable: netPayable(l), agent: agents.find((a) => a.id === r.agentId) ?? null, contract: k ? `${k.contractNo ?? k.code} · ${k.unit.code}` : null, policy: policies.find((p) => p.id === r.policyId)?.code ?? null,
        };
      }),
    };
  }

  @Get('agents')
  @Need('sale.view')
  async agentOptions(@Query('q') q = '') {
    const rows = await this.prisma.saleAgent.findMany({ where: q ? { OR: [{ name: { contains: q, mode: 'insensitive' } }, { code: { contains: q, mode: 'insensitive' } }] } : {}, orderBy: { name: 'asc' }, take: 30, select: { id: true, code: true, name: true } });
    return rows.map((a) => ({ value: a.id, label: `${a.code} · ${a.name}` }));
  }

  @Get('contracts')
  @Need('sale.view')
  async contractOptions(@Query('q') q = '') {
    const rows = await this.prisma.saleContract.findMany({ where: q ? { OR: [{ code: { contains: q, mode: 'insensitive' } }, { contractNo: { contains: q, mode: 'insensitive' } }, { unit: { code: { contains: q, mode: 'insensitive' } } }] } : {}, orderBy: { code: 'desc' }, take: 30, select: { id: true, code: true, contractNo: true, unit: { select: { code: true } } } });
    return rows.map((k) => ({ value: k.id, label: `${k.contractNo ?? k.code} · ${k.unit.code}` }));
  }

  /** Draw or refresh the line of every deal that came through an agent; approved lines keep their amount and only open more to pay. */
  @Post('calc')
  @HttpCode(200)
  @Need('sale.agents')
  async calc(@Req() req: AuthedRequest) {
    const contracts = await this.prisma.saleContract.findMany({ where: { agentId: { not: null }, legacy: false }, select: { id: true } });
    let touched = 0;
    for (const k of contracts) if (await this.refresh(k.id, req.auth.sub)) touched += 1;
    return { touched };
  }

  /** One deal's automatic line; null when the deal has no agent or no policy applies. */
  async refresh(contractId: string, userId: string): Promise<Row | null> {
    const k = await this.prisma.saleContract.findUnique({ where: { id: contractId }, include: { agent: true, installments: { select: { paidAmount: true } }, receipts: { where: { kind: { not: 'PENALTY' } }, select: { amount: true } } } });
    if (!k?.agent) return null;
    const existing = await this.prisma.saleCommissionEntry.findFirst({ where: { contractId, kind: 'AUTO', status: { not: 'CANCELLED' } } });
    if (['CANCELLED', 'LIQUIDATED'].includes(k.status)) {
      if (!existing) return null;
      return this.prisma.saleCommissionEntry.update({ where: { id: existing.id }, data: { status: big(existing.paid) > 0n ? 'CLAWBACK' : 'CANCELLED' } });
    }
    const on = k.signedOn ?? k.createdAt;
    const policy = existing?.policyId ? await this.prisma.saleCommissionPolicy.findUnique({ where: { id: existing.policyId } }) : await this.policyFor(k.agent.id, k.projectCode, on);
    if (!policy) return null;
    const terms: PolicyTerms = { rate: policy.rate === null ? null : num(policy.rate), fixed: policy.fixedAmount === null ? null : num(policy.fixedAmount), minPaidPct: policy.minPaidPct === null ? null : num(policy.minPaidPct), advancePct: policy.advancePct === null ? null : num(policy.advancePct) };
    const total = num(k.total);
    const base = total;
    const paid = Math.max(k.installments.reduce((s, i) => s + num(i.paidAmount), 0), k.receipts.reduce((s, r) => s + num(r.amount), 0));
    const amount = commissionOf(base, terms);
    const { payable, condPay } = payableOf(amount, k.status === 'SIGNED', total > 0 ? (paid * 100) / total : 0, terms);
    const condContract = k.status === 'SIGNED';
    if (existing && ['APPROVED', 'PAID'].includes(existing.status)) {
      return this.prisma.saleCommissionEntry.update({ where: { id: existing.id }, data: { condContract, condPay, payable: Math.max(payable, num(existing.payable)) } });
    }
    if (existing && existing.status === 'IN_APPROVAL') return existing;
    const tax = pitOf(amount, 'AUTO', { person: (k.agent.appraisal as { kind?: string } | null)?.kind === 'PERSON', pitRate: num(k.agent.pitRate) });
    const data = { base, amount, tax, net: amount - tax, payable, condContract, condPay, status: payable > 0 ? 'READY' : 'EXPECTED', policyId: policy.id };
    if (existing) return this.prisma.saleCommissionEntry.update({ where: { id: existing.id }, data });
    return this.prisma.saleCommissionEntry.create({ data: { ...data, code: await nextCode(this.prisma.saleCommissionEntry, 'HH'), kind: 'AUTO', period: vnToday().slice(0, 7), agentId: k.agent.id, contractId, createdById: userId } });
  }

  /** The agent's allocation in force on the day wins, then the project's own policy, then a general one. */
  private async policyFor(agentId: string, projectCode: string, on: Date) {
    const alloc = await this.prisma.saleAgentAlloc.findFirst({ where: { agentId, projectCode, schemeId: { not: null }, OR: [{ fromOn: null }, { fromOn: { lte: on } }], AND: [{ OR: [{ toOn: null }, { toOn: { gte: on } }] }] }, orderBy: { fromOn: 'desc' } });
    if (alloc?.schemeId) return this.prisma.saleCommissionPolicy.findUnique({ where: { id: alloc.schemeId } });
    const found = await this.prisma.saleCommissionPolicy.findMany({ where: { projectCode: { in: [projectCode] }, AND: [{ OR: [{ fromOn: null }, { fromOn: { lte: on } }] }, { OR: [{ toOn: null }, { toOn: { gte: on } }] }] }, orderBy: { createdAt: 'desc' } });
    if (found[0]) return found[0];
    return this.prisma.saleCommissionPolicy.findFirst({ where: { projectCode: null, AND: [{ OR: [{ fromOn: null }, { fromOn: { lte: on } }] }, { OR: [{ toOn: null }, { toOn: { gte: on } }] }] }, orderBy: { createdAt: 'desc' } });
  }

  @Post()
  @Need('sale.agents')
  async create(@Body(body(EntryDto)) dto: EntryDto, @Req() req: AuthedRequest) {
    const data = await this.fields(dto);
    return this.prisma.saleCommissionEntry.create({ data: { ...data, code: await nextCode(this.prisma.saleCommissionEntry, 'HH'), kind: dto.kind, status: 'READY', condContract: true, condPay: true, createdById: req.auth.sub } });
  }

  @Patch(':id')
  @Need('sale.agents')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(EntryDto)) dto: EntryDto) {
    const r = await this.find(id);
    if (LOCKED.includes(r.status)) throw new ConflictException('Dòng đã trình duyệt hoặc đã chi, không sửa được.');
    if (r.kind === 'AUTO') return this.prisma.saleCommissionEntry.update({ where: { id }, data: { note: dto.note ?? r.note, period: dto.period ?? r.period } });
    return this.prisma.saleCommissionEntry.update({ where: { id }, data: { ...(await this.fields(dto)), kind: dto.kind } });
  }

  /** Amounts of a hand-entered line: the policy fills a missing amount; an advance or clawback is kept positive; only an adjustment may be negative. */
  private async fields(dto: EntryDto) {
    const agent = await this.prisma.saleAgent.findUnique({ where: { id: dto.agentId } });
    if (!agent) throw new BadRequestException('Không tìm thấy đại lý.');
    const policy = dto.policyId ? await this.prisma.saleCommissionPolicy.findUnique({ where: { id: dto.policyId } }) : null;
    let amount = dto.amount ?? null;
    if (amount === null && policy && dto.base) amount = commissionOf(dto.base, { rate: policy.rate === null ? null : num(policy.rate), fixed: policy.fixedAmount === null ? null : num(policy.fixedAmount), minPaidPct: null, advancePct: null });
    if (amount === null || amount === 0) throw new BadRequestException('Nhập số hoa hồng, hoặc chọn chính sách và giá trị làm căn cứ để tính.');
    if (['ADVANCE', 'CLAWBACK'].includes(dto.kind)) amount = Math.abs(amount);
    if (dto.kind !== 'ADJUST' && amount < 0) throw new BadRequestException('Số tiền âm chỉ dùng cho loại «Điều chỉnh».');
    if (dto.kind === 'MANUAL' && !dto.contractId && !dto.dealRef?.trim()) throw new BadRequestException('Chọn hợp đồng hoặc ghi giao dịch (mã căn, khách).');
    const tax = pitOf(amount, dto.kind, { person: (agent.appraisal as { kind?: string } | null)?.kind === 'PERSON', pitRate: num(agent.pitRate) });
    return { period: dto.period ?? vnToday().slice(0, 7), agentId: dto.agentId, contractId: dto.contractId ?? null, policyId: dto.policyId ?? null, dealRef: dto.dealRef ?? '', base: dto.base ?? 0, amount, tax, net: amount - tax, payable: amount, note: dto.note ?? '' };
  }

  @Delete(':id')
  @Need('sale.agents')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const r = await this.find(id);
    if (r.kind === 'AUTO' || !['READY', 'REJECTED'].includes(r.status)) throw new ConflictException('Chỉ xoá được dòng khai tay chưa trình duyệt.');
    await this.prisma.saleCommissionEntry.delete({ where: { id } });
    return { ok: true };
  }

  @Post(':id/submit')
  @HttpCode(200)
  @Need('sale.agents')
  async submit(@Param('id', ParseUUIDPipe) id: string) {
    const r = await this.find(id);
    if (!['READY', 'REJECTED'].includes(r.status)) throw new ConflictException('Dòng chưa đủ điều kiện để trình duyệt.');
    return this.prisma.saleCommissionEntry.update({ where: { id }, data: { status: 'IN_APPROVAL' } });
  }

  @Post(':id/approve')
  @HttpCode(200)
  @Need('sale.team')
  async approve(@Param('id', ParseUUIDPipe) id: string) {
    const r = await this.find(id);
    if (r.status !== 'IN_APPROVAL') throw new ConflictException('Dòng không ở bước chờ duyệt.');
    return this.prisma.saleCommissionEntry.update({ where: { id }, data: { status: 'APPROVED' } });
  }

  @Post(':id/reject')
  @HttpCode(200)
  @Need('sale.team')
  async reject(@Param('id', ParseUUIDPipe) id: string) {
    const r = await this.find(id);
    if (r.status !== 'IN_APPROVAL') throw new ConflictException('Dòng không ở bước chờ duyệt.');
    return this.prisma.saleCommissionEntry.update({ where: { id }, data: { status: 'REJECTED' } });
  }

  /** Only the accountant (fin.pay) records a payout, once or in parts, never more than what is payable now. */
  @Post(':id/paid')
  @HttpCode(200)
  @Need('fin.pay')
  async paid(@Param('id', ParseUUIDPipe) id: string, @Body(body(PayDto)) dto: PayDto, @Req() req: AuthedRequest) {
    const r = await this.find(id);
    if (r.status !== 'APPROVED') throw new ConflictException('Dòng chưa được duyệt hoặc đã chi hết.');
    const can_ = netPayable({ amount: num(r.amount), net: num(r.net), payable: num(r.payable) }) - num(r.paid);
    if (!(can_ > 0)) throw new ConflictException('Dòng này chưa còn khoản nào được chi (chưa đủ điều kiện hoặc đã chi hết).');
    const amount = dto.amount ?? can_;
    if (amount > can_) throw new ConflictException(`Chỉ còn được chi ${can_.toLocaleString('vi-VN')} đ (thực nhận theo điều kiện hiện tại).`);
    const paid = num(r.paid) + amount;
    return this.prisma.saleCommissionEntry.update({
      where: { id },
      data: { paid, paidOn: new Date(dto.paidOn), voucher: dto.voucher, status: paid >= num(r.net) ? 'PAID' : 'APPROVED', payLog: [...(r.payLog as object[]), { on: dto.paidOn, amount, voucher: dto.voucher, by: req.auth.sub }] },
    });
  }

  @Post(':id/confirm')
  @HttpCode(200)
  @Need('sale.team', 'fin.pay')
  async confirm(@Param('id', ParseUUIDPipe) id: string, @Body(body(ConfirmDto)) dto: ConfirmDto) {
    const r = await this.find(id);
    if (!['APPROVED', 'PAID'].includes(r.status)) throw new ConflictException('Chỉ xác nhận đối soát khi dòng đã duyệt.');
    return this.prisma.saleCommissionEntry.update({ where: { id }, data: { confirmedOn: new Date(dto.confirmedOn) } });
  }

  /** What each partner is still owed: payable net of lines in play, minus paid, advances paid and clawbacks not yet recovered. */
  @Get('recon')
  @Need('sale.view')
  async recon(@Query('agentId') agentId?: string, @Query('from') from?: string, @Query('to') to?: string) {
    const rows = await this.prisma.saleCommissionEntry.findMany({ where: { status: { notIn: ['CANCELLED', 'REJECTED'] }, ...(agentId && { agentId }), ...((from || to) && { period: { ...(from && { gte: from }), ...(to && { lte: to }) } }) } });
    const agents = await this.prisma.saleAgent.findMany({ where: { id: { in: rows.map((r) => r.agentId) } }, select: { id: true, code: true, name: true } });
    return agents.map((a) => {
      const mine = rows.filter((r) => r.agentId === a.id);
      const sum = (f: (r: Row) => number) => mine.reduce((s, r) => s + f(r), 0);
      const earn = mine.filter((r) => EARNING_KINDS.includes(r.kind) && r.status !== 'CLAWBACK');
      const due = earn.filter((r) => ['READY', 'IN_APPROVAL', 'APPROVED', 'PAID'].includes(r.status)).reduce((s, r) => s + netPayable({ amount: num(r.amount), net: num(r.net), payable: num(r.payable) }), 0);
      const advance = mine.filter((r) => r.kind === 'ADVANCE').reduce((s, r) => s + num(r.paid), 0);
      const clawback = mine.filter((r) => r.kind === 'CLAWBACK' || r.status === 'CLAWBACK').reduce((s, r) => s + (num(r.net) || num(r.amount)) - num(r.paid), 0);
      const paid = earn.reduce((s, r) => s + num(r.paid), 0);
      return { agent: a, count: mine.length, amount: sum((r) => num(r.amount)), tax: sum((r) => num(r.tax)), net: sum((r) => num(r.net)), due, paid, advance, clawback, owed: due - paid - advance - clawback };
    });
  }

  private async find(id: string) {
    const r = await this.prisma.saleCommissionEntry.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Không tìm thấy dòng hoa hồng.');
    return r;
  }
}
