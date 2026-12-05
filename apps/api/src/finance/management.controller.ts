import { BadRequestException, Controller, Get, Inject, Query } from '@nestjs/common';
import { Need } from '../access/need';
import { PrismaService } from '../prisma.service';
import { vnDay } from '../positions/positions';
import { day } from '../schedule/schedule.service';
import { accountBalances } from './cash.controller';
import { byBank, suite } from './management';
import { MONTH_LINE } from './plans';
import { PAYABLE } from './spends.controller';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');
const prevDay = (d: string) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() - 1); return x.toISOString().slice(0, 10); };
const NONE = { code: '', name: 'Chưa gắn pháp nhân' };

function window(from: string | undefined, to: string | undefined, defaultFrom: (today: string) => string) {
  const today = vnDay(new Date());
  const end = to && DAY.test(to) ? to : today;
  const start = from && DAY.test(from) ? from : defaultFrom(end);
  if (start > end) throw new BadRequestException('Từ ngày không được lớn hơn đến ngày.');
  return { start, end, on: { gte: new Date(start), lte: new Date(end) } };
}

/**
 * FIN-16B «Báo cáo số dư ngân sách» and the Khối's management suite: BC4 «Chỉ số tài chính», BC5 «Rủi ro ngân hàng»,
 * BC7 «Đối chiếu nội bộ», BC8 «Biến động», BC10 «Vốn lưu động». Receipts and payments belong to a legal entity through
 * the investor of their project, as everywhere in our finance screens.
 */
@Controller('finance/management')
export class ManagementReportsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** Per legal entity: the cash before the first day, receipts and transfers in, payments and transfers out, the closing. */
  @Get('budget-balance')
  @Need('fin.view', 'fin.cash', 'fin.budget')
  async budgetBalance(@Query('from') from: string | undefined, @Query('to') to: string | undefined, @Query('entity') entity: string | undefined) {
    const w = window(from, to, (end) => `${end.slice(0, 8)}01`);
    const [accounts, receipts, payments, transfers, entities, projects] = await Promise.all([
      accountBalances(this.prisma, w.start, w.end),
      this.prisma.saleReceipt.findMany({ where: { paidOn: w.on }, select: { paidOn: true, amount: true, contract: { select: { projectCode: true } } } }),
      this.prisma.spendPayment.findMany({ where: { paidOn: w.on }, select: { paidOn: true, amount: true, request: { select: { projectCode: true, entityCode: true } } } }),
      // Each actual move on its own day: a transfer paid in parts lands on every day it moved.
      this.prisma.intercompanyMove.findMany({ where: { on: w.on }, select: { on: true, amount: true, transfer: { select: { fromEntityCode: true, toEntityCode: true } } } }),
      this.prisma.legalEntity.findMany({ select: { code: true, name: true } }),
      this.prisma.project.findMany({ select: { code: true, investorCode: true } }),
    ]);
    const cash = await this.prisma.cashReceipt.findMany({ where: { receivedOn: w.on }, select: { receivedOn: true, amount: true, entityCode: true } });
    const investor = new Map(projects.map((p) => [p.code, p.investorCode ?? '']));
    const of = (project: string | null | undefined) => (project && investor.get(project)) || '';
    type Row = { opening: bigint; receipts: bigint; transferIn: bigint; payments: bigint; transferOut: bigint };
    const rows = new Map<string, Row>();
    const row = (code: string) => { if (!rows.has(code)) rows.set(code, { opening: 0n, receipts: 0n, transferIn: 0n, payments: 0n, transferOut: 0n }); return rows.get(code)!; };
    const daily = new Map<string, Row>();
    const dayRow = (d: string) => { if (!daily.has(d)) daily.set(d, { opening: 0n, receipts: 0n, transferIn: 0n, payments: 0n, transferOut: 0n }); return daily.get(d)!; };
    const keep = (code: string) => !entity || code === entity;
    for (const a of accounts) if (keep(a.entity?.code ?? '')) row(a.entity?.code ?? '').opening += a.opening;
    for (const r of receipts) { const c = of(r.contract?.projectCode); if (keep(c)) { row(c).receipts += big(r.amount); dayRow(day(r.paidOn)!).receipts += big(r.amount); } }
    for (const r of cash) if (keep(r.entityCode)) { row(r.entityCode).receipts += big(r.amount); dayRow(day(r.receivedOn)!).receipts += big(r.amount); }
    for (const p of payments) { const c = p.request.entityCode || of(p.request.projectCode); if (keep(c)) { row(c).payments += big(p.amount); dayRow(day(p.paidOn)!).payments += big(p.amount); } }
    for (const m of transfers) {
      const t = m.transfer;
      if (keep(t.toEntityCode)) { row(t.toEntityCode).transferIn += big(m.amount); dayRow(day(m.on)!).transferIn += big(m.amount); }
      if (keep(t.fromEntityCode)) { row(t.fromEntityCode).transferOut += big(m.amount); dayRow(day(m.on)!).transferOut += big(m.amount); }
    }
    const names = new Map(entities.map((e) => [e.code, e.name]));
    const out = (r: Row) => {
      const totalIn = r.receipts + r.transferIn, totalOut = r.payments + r.transferOut;
      return { opening: r.opening.toString(), receipts: r.receipts.toString(), transferIn: r.transferIn.toString(), totalIn: totalIn.toString(), payments: r.payments.toString(), transferOut: r.transferOut.toString(), totalOut: totalOut.toString(), closing: (r.opening + totalIn - totalOut).toString() };
    };
    const byEntity = [...rows].filter(([, r]) => Object.values(r).some((v) => v !== 0n)).sort(([a], [b]) => (a ? (b ? a.localeCompare(b) : -1) : 1))
      .map(([code, r]) => ({ code, name: code ? names.get(code) ?? code : NONE.name, ...out(r) }));
    const sum = [...rows.values()].reduce((s, r) => ({ opening: s.opening + r.opening, receipts: s.receipts + r.receipts, transferIn: s.transferIn + r.transferIn, payments: s.payments + r.payments, transferOut: s.transferOut + r.transferOut }), { opening: 0n, receipts: 0n, transferIn: 0n, payments: 0n, transferOut: 0n });
    let running = sum.opening;
    const days = [...daily].sort(([a], [b]) => a.localeCompare(b)).map(([on, r]) => {
      const net = r.receipts + r.transferIn - r.payments - r.transferOut;
      running += net;
      return { on, receipts: r.receipts.toString(), transferIn: r.transferIn.toString(), payments: r.payments.toString(), transferOut: r.transferOut.toString(), net: net.toString(), closing: running.toString() };
    });
    return { from: w.start, to: w.end, openingOn: prevDay(w.start), rows: byEntity, totals: out(sum), daily: days };
  }

  /** The figures the five management reports read, over [from, to] (from 1 January by default, as theirs). */
  @Get('suite')
  @Need('fin.view', 'fin.cash', 'fin.budget')
  async suite(@Query('from') from: string | undefined, @Query('to') to: string | undefined, @Query('entity') entity: string | undefined) {
    const w = window(from, to, (end) => `${end.slice(0, 4)}-01-01`);
    const projects = entity ? (await this.prisma.project.findMany({ where: { investorCode: entity }, select: { code: true } })).map((p) => p.code) : null;
    const [lines, receipts, payments, open, accounts, limits, loans, transfers, entities] = await Promise.all([
      // Approved month lines from the month of `from`, due by `to` (their day, or the 1st of their month).
      this.prisma.cashPlanLine.findMany({ where: { planned: true, ...MONTH_LINE, approvedAt: { not: null }, month: { gte: w.start.slice(0, 7), lte: w.end.slice(0, 7) }, ...(entity && { entityCode: entity }) } }),
      this.prisma.saleReceipt.aggregate({ where: { paidOn: w.on, ...(projects && { contract: { projectCode: { in: projects } } }) }, _sum: { amount: true } }),
      this.prisma.spendPayment.aggregate({ where: { paidOn: w.on, ...(projects && { request: { projectCode: { in: projects } } }) }, _sum: { amount: true } }),
      this.prisma.spendRequest.findMany({ where: { status: { in: PAYABLE }, createdAt: { lte: new Date(`${w.end}T23:59:59`) }, ...(projects && { projectCode: { in: projects } }) }, select: { amount: true, paidAmount: true } }),
      accountBalances(this.prisma, w.end, w.end),
      this.prisma.creditLimit.findMany({ where: { status: 'ACTIVE', ...(entity && { entityCode: entity }) } }),
      this.prisma.loanTransaction.findMany({ where: { on: { lte: new Date(w.end) } }, select: { limitId: true, kind: true, amount: true } }),
      this.prisma.intercompanyTransfer.findMany({ where: { AND: [{ OR: [{ month: { gte: w.start.slice(0, 7), lte: w.end.slice(0, 7) } }, { actualOn: w.on }] }, ...(entity ? [{ OR: [{ fromEntityCode: entity }, { toEntityCode: entity }] }] : [])] }, orderBy: [{ month: 'asc' }, { code: 'asc' }] }),
      this.prisma.legalEntity.findMany({ select: { code: true, name: true } }),
    ]);
    const due = lines.filter((l) => (day(l.expectedOn) ?? `${l.month}-01`) <= w.end);
    const plan = (d: 'IN' | 'OUT') => due.filter((l) => l.direction === d).reduce((s, l) => s + big(l.approvedAmount ?? l.amount), 0n);
    const commitments = open.reduce((s, r) => { const left = big(r.amount) - big(r.paidAmount); return left > 0n ? s + left : s; }, 0n);
    const mine = accounts.filter((a) => !entity || a.entity?.code === entity);
    // The closing on `to` of an account is its opening of that day plus that day's flows.
    const cash = mine.reduce((s, a) => s + a.closing, 0n);
    const drawn = (id: string, initial: bigint) => loans.filter((t) => t.limitId === id).reduce((s, t) => (t.kind === 'DRAW' ? s + big(t.amount) : s - big(t.amount)), initial);
    const figures = suite({ planIn: plan('IN'), planOut: plan('OUT'), actualIn: big(receipts._sum.amount), actualOut: big(payments._sum.amount), commitments, cash });
    const names = new Map(entities.map((e) => [e.code, e.name]));
    const str = <T extends Record<string, unknown>>(o: T) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'bigint' ? v.toString() : v]));
    return {
      from: w.start, to: w.end, kpi: str(figures.kpi), variance: str(figures.variance), workingCapital: str(figures.workingCapital),
      counts: { plans: due.length, commitments: open.length, accounts: mine.length, limits: limits.length, transfers: transfers.length },
      banks: byBank(mine, limits.map((l) => ({ bank: l.bank, total: big(l.total), drawn: drawn(l.id, big(l.initialDrawn)), expiresOn: day(l.expiresOn) }))).map(str),
      transfers: transfers.map((t) => ({ id: t.id, code: t.code, month: t.month, fromName: names.get(t.fromEntityCode) ?? t.fromEntityCode, toName: names.get(t.toEntityCode) ?? t.toEntityCode, content: t.content, amount: t.amount.toFixed(0), actualAmount: t.actualAmount?.toFixed(0) ?? '0', diff: (big(t.amount) - big(t.actualAmount)).toString(), status: t.status })),
    };
  }
}
