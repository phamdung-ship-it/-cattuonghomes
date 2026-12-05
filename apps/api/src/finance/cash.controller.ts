import { BadRequestException, Body, Controller, Delete, Get, Inject, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsIn, IsNumberString, IsOptional, IsString, IsUUID, Length, Matches } from 'class-validator';
import { Need } from '../access/need';
import { friendlyWriteError, pageArgs, paged, textWhere, type ListQuery } from '../common/list';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { PrismaService } from '../prisma.service';
import { vnDay } from '../positions/positions';
import { weeklyCash } from './reminders';
import { day } from '../schedule/schedule.service';
import { cashPlan, HORIZON_MONTHS } from './cash';
import { addMonths, fiscalMonths, fiscalYearOf } from './rules';
import { bankBalances, matchAccount, type Flow } from './cash-reports';
import { cashGroups, checkCashGroup } from './cash-groups';

// The cash-flow groups a new install starts its catalogue with (cash-groups.ts); actual flows are put in some of them by kind.
export const CASH_CATEGORIES = { IN: ['Thu bán hàng', 'Thu tiền đặt cọc', 'Giải ngân vay', 'Vốn Tập đoàn', 'Thu khác'], OUT: ['Chi thanh toán hợp đồng', 'Chi tạm ứng', 'Chi phí hoạt động', 'Trả nợ vay', 'Thuế', 'Chi khác'] } as const;

class LineFields {
  @IsOptional() @Matches(/^\d{4}-\d{2}$/) month?: string;
  @IsOptional() @IsIn(['IN', 'OUT']) direction?: 'IN' | 'OUT';
  // free text: a name from the cash-flow group catalogue (cash-groups.ts), checked against it on write.
  @IsOptional() @IsString() @Length(1, 120) category?: string;
  @IsOptional() @IsString() @Length(0, 20) projectCode?: string | null;
  @IsOptional() @IsNumberString({ no_symbols: true }) amount?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) note?: string;
}

class CreateLine extends LineFields {
  @Matches(/^\d{4}-\d{2}$/) declare month: string;
  @IsIn(['IN', 'OUT']) declare direction: 'IN' | 'OUT';
  @IsString() @Length(1, 120) declare category: string;
  @IsNumberString({ no_symbols: true }) declare amount: string;
}

class BalanceEdit {
  @IsOptional() @IsDateString({ strict: true }) on?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 100) account?: string;
  /** A registered bank account; its bank and number become the account's name. */
  @IsOptional() @IsUUID() accountId?: string | null;
  @IsOptional() @IsNumberString() amount?: string;
}

class BalanceDto extends BalanceEdit {
  @IsDateString({ strict: true }) declare on: string;
  @IsNumberString() declare amount: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const range = (from?: string, to?: string) => {
  const today = vnDay(new Date());
  return { start: from && DAY.test(from) ? from : `${today.slice(0, 8)}01`, end: to && DAY.test(to) ? to : today };
};

/** The registered bank accounts, with the legal entity that owns each through its project. */
export async function bankAccountsOf(db: PrismaService) {
  const rows = await db.projectAccount.findMany({ orderBy: [{ bank: 'asc' }, { number: 'asc' }] });
  const [projects, entities] = await Promise.all([
    db.project.findMany({ where: { code: { in: [...new Set(rows.flatMap((r) => (r.projectCode ? [r.projectCode] : [])))] } }, select: { code: true, investor: { select: { code: true, name: true } } } }),
    db.legalEntity.findMany({ where: { code: { in: [...new Set(rows.flatMap((r) => (r.entityCode ? [r.entityCode] : [])))] } }, select: { code: true, name: true } }),
  ]);
  const investor = new Map(projects.map((p) => [p.code, p.investor]));
  const entity = new Map(entities.map((e) => [e.code, e]));
  return rows.map((r) => ({ ...r, entity: (r.entityCode && entity.get(r.entityCode)) || (r.projectCode && investor.get(r.projectCode)) || null }));
}

/** Each account over [start, end] (cash-reports.ts), with its bank and legal entity when it is a registered one. */
export async function accountBalances(db: PrismaService, start: string, end: string) {
  const until = new Date(end);
  const [balances, paid, received, cash, moves] = await Promise.all([
    db.cashBalance.findMany({ where: { on: { lte: until } }, orderBy: { on: 'asc' } }),
    db.spendPayment.findMany({ where: { paidOn: { lte: until }, account: { not: '' } }, select: { paidOn: true, account: true, amount: true } }),
    db.saleReceipt.findMany({ where: { paidOn: { lte: until }, account: { not: '' } }, select: { paidOn: true, account: true, amount: true } }),
    // A receipt moved from HTQT without its account cannot move any balance.
    db.cashReceipt.findMany({ where: { receivedOn: { lte: until }, accountId: { not: null } }, select: { receivedOn: true, accountId: true, amount: true } }),
    // An internal transfer leaves one account and reaches the other on each move, as HTQT's bank balance counts it.
    db.intercompanyMove.findMany({ where: { on: { lte: until } }, select: { on: true, amount: true, transfer: { select: { fromAccountId: true, toAccountId: true } } } }),
  ]);
  const flows: (Flow & { transfer?: boolean })[] = [
    ...paid.map((p) => ({ on: day(p.paidOn)!, account: p.account, amount: -BigInt(p.amount.toFixed(0)) })),
    ...received.map((r) => ({ on: day(r.paidOn)!, account: r.account, amount: BigInt(r.amount.toFixed(0)) })),
    ...cash.map((r) => ({ on: day(r.receivedOn)!, account: r.accountId!, amount: BigInt(r.amount.toFixed(0)) })),
    ...moves.flatMap((m) => [
      ...(m.transfer.fromAccountId ? [{ on: day(m.on)!, account: m.transfer.fromAccountId, amount: -BigInt(m.amount.toFixed(0)), transfer: true }] : []),
      ...(m.transfer.toAccountId ? [{ on: day(m.on)!, account: m.transfer.toAccountId, amount: BigInt(m.amount.toFixed(0)), transfer: true }] : []),
    ]),
  ];
  // Balances and flows are keyed by the registered account they point at, so «BIDV 1251…» typed two ways is one account.
  const accounts = await bankAccountsOf(db);
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const keyOf = (text: string, id?: string | null) => (id && byId.has(id) ? id : matchAccount(text, accounts)?.id ?? text);
  for (const f of flows) f.account = byId.has(f.account) ? f.account : keyOf(f.account);
  const marks = balances.map((b) => ({ on: day(b.on)!, account: keyOf(b.account, b.accountId), amount: BigInt(b.amount.toFixed(0)) }));
  // A company outside the Khối (TNT) is known here only as the other end of internal transfers: that is not its balance.
  const company = (key: string) => byId.get(key)?.entity?.code ?? key;
  const kept = new Set([...marks, ...flows.filter((f) => !f.transfer)].map((x) => company(x.account)));
  return bankBalances(marks, flows.filter((f) => kept.has(company(f.account))), start, end)
    .map((r) => { const a = byId.get(r.account); return { ...r, account: a ? a.number : r.account, bank: a?.bank ?? null, entity: a?.entity ?? null, block: a?.entity ? 'Khối Home' : null }; });
}

/** FI-03: the rolling twelve months and what feeds them by hand. */
@Controller('finance/cash')
export class CashController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @Need('fin.view', 'fin.cash')
  async plan(@Query('from') from: string | undefined, @Query('project') project: string | undefined, @Query() q: Record<string, string>, @Req() req: AuthedRequest) {
    const start = from && /^\d{4}-\d{2}$/.test(from) ? from : undefined;
    const clamp = (v: string | undefined, max: number) => Math.min(max, Math.max(0, Math.round(Number(v) || 0)));
    const plan = await cashPlan(this.prisma, start, project || undefined, { inDelay: clamp(q.inDelay, 6), inCut: clamp(q.inCut, 50), outRise: clamp(q.outRise, 50) });
    const lines = await this.prisma.cashPlanLine.findMany({ where: { planned: false, month: { gte: plan.from, lte: addMonths(plan.from, HORIZON_MONTHS - 1) }, ...(project && { projectCode: project }) }, orderBy: [{ month: 'asc' }, { direction: 'asc' }] });
    const balances = await this.prisma.cashBalance.findMany({ orderBy: [{ on: 'desc' }, { account: 'asc' }], take: 50 });
    return {
      ...plan, canEdit: can(req.auth, 'fin.cash'), categories: { IN: await cashGroups(this.prisma, 'IN'), OUT: await cashGroups(this.prisma, 'OUT') },
      lines: lines.map((l) => ({ ...l, amount: l.amount.toFixed(0) })),
      balanceRows: balances.map((b) => ({ ...b, on: day(b.on), amount: b.amount.toFixed(0) })),
    };
  }

  /** BC-W-04, the Monday cash report. */
  @Get('weekly')
  @Need('fin.view', 'fin.cash')
  weekly() {
    return weeklyCash(this.prisma, vnDay(new Date()));
  }

  @Post('lines')
  @Need('fin.cash')
  async addLine(@Body(body(CreateLine)) dto: CreateLine) {
    await checkCashGroup(this.prisma, dto.direction, dto.category);
    return this.prisma.cashPlanLine.create({ data: { ...dto, projectCode: dto.projectCode || null } });
  }

  @Patch('lines/:id')
  @Need('fin.cash')
  async updateLine(@Param('id', ParseUUIDPipe) id: string, @Body(body(LineFields)) dto: LineFields) {
    const cur = await this.prisma.cashPlanLine.findFirstOrThrow({ where: { id, planned: false } });
    if (dto.category !== undefined || dto.direction !== undefined) await checkCashGroup(this.prisma, dto.direction ?? cur.direction, dto.category ?? cur.category);
    return this.prisma.cashPlanLine.update({ where: { id }, data: { ...dto, ...(dto.projectCode !== undefined && { projectCode: dto.projectCode || null }) } });
  }

  @Delete('lines/:id')
  @Need('fin.cash')
  async removeLine(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.cashPlanLine.deleteMany({ where: { id, planned: false } });
    return { ok: true };
  }

  /** A balance typed in (or read from a statement): one figure per account per day, the latest opens the plan. */
  @Post('balances')
  @Need('fin.cash')
  async balance(@Body(body(BalanceDto)) dto: BalanceDto) {
    const { account, accountId } = await this.resolveAccount(dto);
    if (!account) throw new BadRequestException('Chọn tài khoản ngân hàng hoặc ghi tên tài khoản.');
    return this.prisma.cashBalance.upsert({ where: { on_account: { on: new Date(dto.on), account } }, create: { on: new Date(dto.on), account, accountId, amount: dto.amount }, update: { amount: dto.amount, accountId, source: 'MANUAL' } });
  }

  /** The registered bank accounts to pick from, with the legal entity that owns each through its project. */
  // L27 02/12: the bank accounts list (no balances) is part of the shared catalogue every module reads.
  @Get('accounts')
  @UseGuards(AccessTokenGuard)
  async accounts() {
    const rows = await this.bankAccounts();
    return rows.map((a) => ({ id: a.id, bank: a.bank, number: a.number, projectCode: a.projectCode, entity: a.entity }));
  }

  /** FIN-16A grid: each legal entity's balance at the start of each month of the fiscal year (end of the day before the 1st). */
  @Get('balance-grid')
  @Need('fin.view', 'fin.cash')
  async balanceGrid(@Query('year') year: string | undefined) {
    const fy = Number(year) || fiscalYearOf(vnDay(new Date()));
    const months = fiscalMonths(fy);
    const [balances, accounts] = await Promise.all([this.prisma.cashBalance.findMany({ where: { on: { lt: new Date(`${addMonths(months.at(-1)!, 1)}-01`) } }, orderBy: { on: 'asc' } }), this.bankAccounts()]);
    const byId = new Map(accounts.map((a) => [a.id, a]));
    const entityOf = (b: { accountId: string | null; account: string }) => (b.accountId ? byId.get(b.accountId) : matchAccount(b.account, accounts))?.entity ?? null;
    const keys = new Map<string, { code: string; name: string }>();
    for (const b of balances) { const e = entityOf(b); keys.set(e?.code ?? '', e ?? { code: '', name: 'Chưa gắn pháp nhân' }); }
    const rows = [...keys.values()].sort((a, b) => (a.code ? a.code.localeCompare(b.code) : 1)).map((e) => ({
      ...e,
      cells: months.map((m) => {
        // The last balance of each account before the 1st, summed over the entity's accounts.
        const last = new Map<string, bigint>();
        for (const b of balances) if (day(b.on)! < `${m}-01` && (entityOf(b)?.code ?? '') === e.code) last.set(b.account, BigInt(b.amount.toFixed(0)));
        return last.size ? [...last.values()].reduce((s, v) => s + v, 0n).toString() : null;
      }),
    }));
    return { year: fy, months, rows };
  }

  /** FIN-16A «Số dư đầu kỳ thực tế»: every balance typed in or read from a statement. */
  @Get('balances')
  @Need('fin.view', 'fin.cash')
  async balances(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const where = { ...textWhere(q.q, ['account']), ...(q.from && DAY.test(q.from) && { on: { gte: new Date(q.from), ...(q.to && DAY.test(q.to) && { lte: new Date(q.to) }) } }) };
    const page = await paged(this.prisma.cashBalance.findMany({ where, ...pageArgs(q, ['on', 'account', 'amount'], 'on:desc', 'account') }), this.prisma.cashBalance.count({ where }));
    const byId = new Map((await this.bankAccounts()).map((a) => [a.id, a]));
    return { ...page, items: page.items.map((b) => { const a = b.accountId ? byId.get(b.accountId) : undefined; return { ...b, on: day(b.on), amount: b.amount.toFixed(0), bank: a?.bank ?? null, entity: a?.entity ?? null }; }), canEdit: can(req.auth, 'fin.cash') };
  }

  @Patch('balances/:id')
  @Need('fin.cash')
  async editBalance(@Param('id', ParseUUIDPipe) id: string, @Body(body(BalanceEdit)) dto: BalanceEdit) {
    const link = dto.accountId !== undefined || dto.account !== undefined ? await this.resolveAccount(dto) : {};
    return this.prisma.cashBalance.update({ where: { id }, data: { ...dto, ...link, ...(dto.on && { on: new Date(dto.on) }), source: 'MANUAL' } })
      .catch((e) => friendlyWriteError(e, { unique: 'Tài khoản này đã có số dư ngày đó.' }));
  }

  @Delete('balances/:id')
  @Need('fin.cash')
  async removeBalance(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.cashBalance.delete({ where: { id } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  /** FIN-24 «Báo cáo số dư ngân hàng»: each account from its last known balance, plus receipts in and payments out. */
  @Get('bank-balances')
  @Need('fin.view', 'fin.cash')
  async bankBalances(@Query('from') from: string | undefined, @Query('to') to: string | undefined) {
    const { start, end } = range(from, to);
    const rows = await accountBalances(this.prisma, start, end);
    const sum = (k: 'opening' | 'inflow' | 'outflow' | 'closing') => rows.reduce((s, r) => s + r[k], 0n).toString();
    return {
      from: start, to: end,
      rows: rows.map((r) => ({ ...r, opening: r.opening.toString(), inflow: r.inflow.toString(), outflow: r.outflow.toString(), closing: r.closing.toString() })),
      totals: { opening: sum('opening'), inflow: sum('inflow'), outflow: sum('outflow'), closing: sum('closing') },
    };
  }

  /** FIN-23 «Nhật ký thu chi»: money in from buyers and out on spend requests, day by day. */
  @Get('journal')
  @Need('fin.view', 'fin.cash')
  async journal(@Query('from') from: string | undefined, @Query('to') to: string | undefined) {
    const { start, end } = range(from, to);
    const on = { gte: new Date(start), lte: new Date(end) };
    const [paid, received, cash] = await Promise.all([
      this.prisma.spendPayment.findMany({ where: { paidOn: on }, include: { request: { select: { code: true, kind: true, payee: true, purpose: true, projectCode: true } } }, take: 2000 }),
      this.prisma.saleReceipt.findMany({ where: { paidOn: on }, include: { contract: { select: { code: true, contractNo: true, projectCode: true, customer: { select: { name: true } } } } }, take: 2000 }),
      this.prisma.cashReceipt.findMany({ where: { receivedOn: on }, take: 2000 }),
    ]);
    const rows = [
      ...cash.map((r) => ({ id: r.id, on: day(r.receivedOn)!, kind: 'IN' as const, voucher: r.voucherNo || r.code, text: r.content || r.category, party: r.counterparty, group: r.category, projectCode: r.projectCode, account: r.account, inflow: r.amount.toFixed(0), outflow: '0' })),
      ...received.map((r) => ({ id: r.id, on: day(r.paidOn)!, kind: 'IN' as const, voucher: r.code, text: r.note || `Thu theo hợp đồng ${r.contract?.contractNo ?? r.contract?.code ?? ''}`.trim(), party: r.contract?.customer.name ?? '', group: r.kind, projectCode: r.contract?.projectCode ?? null, account: r.account, inflow: r.amount.toFixed(0), outflow: '0' })),
      ...paid.map((p) => ({ id: p.id, on: day(p.paidOn)!, kind: 'OUT' as const, voucher: p.voucherNo || p.request.code, text: p.request.purpose, party: p.request.payee, group: p.request.kind as string, projectCode: p.request.projectCode, account: p.account, inflow: '0', outflow: p.amount.toFixed(0) })),
    ].sort((a, b) => a.on.localeCompare(b.on) || a.voucher.localeCompare(b.voucher));
    const projects = await this.prisma.project.findMany({ where: { code: { in: [...new Set(rows.map((r) => r.projectCode).filter((c): c is string => !!c))] } }, select: { code: true, investor: { select: { code: true, name: true } } } });
    const investor = new Map(projects.map((p) => [p.code, p.investor]));
    const withEntity = rows.map((r) => ({ ...r, entity: (r.projectCode && investor.get(r.projectCode)) || null }));
    const inflow = rows.reduce((s, r) => s + BigInt(r.inflow), 0n);
    const outflow = rows.reduce((s, r) => s + BigInt(r.outflow), 0n);
    return { from: start, to: end, rows: withEntity, totals: { inflow: inflow.toString(), outflow: outflow.toString(), net: (inflow - outflow).toString(), count: rows.length } };
  }

  private bankAccounts() {
    return bankAccountsOf(this.prisma);
  }

  /** A picked account names the balance; a typed name is linked when it carries a registered number. */
  private async resolveAccount(dto: { account?: string; accountId?: string | null }) {
    const accounts = await this.prisma.projectAccount.findMany({ select: { id: true, bank: true, number: true } });
    if (dto.accountId) {
      const a = accounts.find((x) => x.id === dto.accountId);
      if (!a) throw new BadRequestException('Không tìm thấy tài khoản ngân hàng.');
      return { account: dto.account || `${a.bank} ${a.number}`, accountId: a.id };
    }
    return { account: dto.account ?? '', accountId: dto.account ? matchAccount(dto.account, accounts)?.id ?? null : null };
  }
}
