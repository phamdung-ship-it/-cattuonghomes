import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import type { Response } from 'express';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import type { AuthedRequest } from '../auth/auth.guard';
import { amountOf, dateOf, readRows, writeSheet } from '../finance/sheets';
import type { Prisma, PrismaClient } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { big, holdersOf, nextCode, phoneKey } from './common';
import { isBan } from './ban';
import { allocate } from './contracts.controller';
import { agingBand, daysLate, LATE_FREE_DAYS, lateFee, lateInterest, money } from './deal';
import { settingOf } from './products.controller';
import { assertBanOpen } from './ban-data';
import { contractIn, khoiScope, asSource } from './khoi-scope';

export const WAIVER_RULE = 'SALE_WAIVER';
const WAIVER_BAN_RULE = 'SALE_WAIVER_BAN';
const MAX_BYTES = 5 * 1024 * 1024;

/** Their «nguồn số đã thu»: one source is counted (TCKT = Tài chính, EXCEL = typed or workbook); the other one's receipts wait in sale_receipt_off. */
export const receiptMode = async (db: PrismaClient) => ((await db.saleOption.findUnique({ where: { key: 'receiptSource' } }))?.value === 'TCKT' ? 'TCKT' : 'EXCEL');
const counted = (mode: string, source: string) => (mode === 'TCKT') === (source === 'TCKT');

class ReceiptDto {
  @IsUUID() contractId!: string;
  @IsInt() @Min(1) @Max(1_000_000_000_000) amount!: number;
  @IsDateString({ strict: true }) paidOn!: string;
  @IsIn(['BANK', 'CASH']) method!: 'BANK' | 'CASH';
  @IsIn(['INSTALLMENT', 'PENALTY']) kind!: 'INSTALLMENT' | 'PENALTY';
  @IsOptional() @IsUUID() installmentId?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) account?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) bankRef?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) note?: string;
}

class SourceDto {
  @IsIn(['TCKT', 'EXCEL']) mode!: 'TCKT' | 'EXCEL';
}

class MatchDto {
  @IsUUID() contractId!: string;
}

class InvoiceDto {
  @Transform(trim) @IsString() @Length(1, 50) invoiceNo!: string;
  @IsDateString({ strict: true }) invoiceOn!: string;
}

class WaiverDto {
  @IsInt() @Min(1) @Max(10_000_000_000) amount!: number;
  @Transform(lines) @IsString() @Length(5, 1000) reason!: string;
}

type Row = Awaited<ReturnType<typeof scheduleRows>>[number];

/** Fully paid installments with no invoice number, asked of the database so the unpaid ones are never worked out. */
const paidNotInvoiced = (db: PrismaClient): Prisma.SaleInstallmentWhereInput => ({ invoiceNo: '', paidAmount: { equals: db.saleInstallment.fields.amount } });

/** BR-KD-79 per contract over its whole schedule (maintenance rows carry no interest), from the contract's «Lãi suất quá hạn (%/năm)». */
export async function interestOf(db: PrismaClient, contractIds: string[], today: string) {
  const all = contractIds.length ? await db.saleInstallment.findMany({ where: { contractId: { in: contractIds } }, select: { id: true, contractId: true, title: true, amount: true, dueOn: true, receipts: { select: { amount: true, paidOn: true, kind: true } }, contract: { select: { terms: true } } } }) : [];
  const by = new Map<string, typeof all>();
  for (const r of all) if (!/bảo trì/i.test(r.title)) { const l = by.get(r.contractId); if (l) l.push(r); else by.set(r.contractId, [r]); }
  const out = new Map<string, ReturnType<typeof lateInterest>>();
  for (const id of contractIds) {
    const mine = by.get(id) ?? [];
    const rate = (mine[0]?.contract.terms as { lateInterestPct?: number } | null)?.lateInterestPct;
    out.set(id, lateInterest(mine.map((r) => ({ id: r.id, amount: big(r.amount), dueOn: day(r.dueOn)!, paid: r.receipts.filter((x) => x.kind !== 'PENALTY').map((x) => ({ amount: big(x.amount), paidOn: day(x.paidOn)! })) })), typeof rate === 'number' ? rate : null, today));
  }
  return out;
}

/**
 * The installments of signed contracts as of `today`: what is owed, days late, the fine for lateness (Điều 13) less
 * what was waived or already paid as a fine, and the aging band.
 */
export async function scheduleRows(db: PrismaClient, today: string, where: { projectCode?: string | { in: string[] }; contractId?: string; legacy?: boolean } = {}, only: Prisma.SaleInstallmentWhereInput = {}) {
  const rows = await db.saleInstallment.findMany({
    where: { ...only, contract: { status: 'SIGNED', ...(where.projectCode && { projectCode: where.projectCode }), ...(where.contractId && { id: where.contractId }), ...(where.legacy !== undefined && { legacy: where.legacy }) } },
    include: { receipts: { select: { amount: true, paidOn: true, kind: true } }, contract: { select: { id: true, code: true, contractNo: true, kind: true, signedOn: true, legacy: true, projectCode: true, lateRatePerDay: true, graceDays: true, salesUserId: true, loanBank: true, customer: { select: { id: true, code: true, name: true, phone: true } }, unit: { select: { code: true, block: true } } } } },
    orderBy: [{ dueOn: 'asc' }, { no: 'asc' }],
  });
  const paidOf = (i: (typeof rows)[number]) => i.receipts.filter((r) => r.kind !== 'PENALTY').map((r) => ({ amount: big(r.amount), paidOn: day(r.paidOn)! }));
  // BR-KD-79: a Khối HĐMB earns interest at its own %/year with the 90-day free fund; Ban contracts keep the Điều 13 fine.
  const ban = new Set((await db.saleSetting.findMany({ where: { owner: 'BAN' }, select: { projectCode: true } })).map((x) => x.projectCode));
  const khoi = [...new Set(rows.filter((i) => !ban.has(i.contract.projectCode)).map((i) => i.contract.id))];
  const interest = await interestOf(db, khoi, today);
  return rows.map((i) => {
    const owed = big(i.amount) - big(i.paidAmount);
    const due = day(i.dueOn)!;
    const paid = paidOf(i);
    const li = interest.get(i.contract.id);
    const fine = li ? li.perRow.get(i.id) ?? 0n : lateFee(big(i.amount), due, paid, today, Number(i.contract.lateRatePerDay), i.contract.graceDays);
    const finePaid = i.receipts.filter((r) => r.kind === 'PENALTY').reduce((s, r) => s + big(r.amount), 0n);
    const late = daysLate(due, owed, today);
    return {
      id: i.id, no: i.no, title: i.title, amount: big(i.amount), paidAmount: big(i.paidAmount), owed, dueOn: due, paidOn: day(i.paidOn), late, band: agingBand(late),
      fine: fine - big(i.waived) - finePaid > 0n ? fine - big(i.waived) - finePaid : 0n, interestNote: !li ? '' : /bảo trì/i.test(i.title) ? 'Phí bảo trì không tính lãi' : li.total === null && li.lateDays > 0 ? 'Chưa đủ thông tin tính lãi' : '', waived: big(i.waived), invoiceNo: i.invoiceNo, invoiceOn: day(i.invoiceOn), contract: i.contract,
    };
  });
}

/**
 * The rows of signed finishing contracts (HĐ hoàn thiện) in the shape of `scheduleRows`, for the Khối's due-debt report,
 * which lists them beside the sale contract's. Receipts of kind FINISH pay the earliest rows first, as theirs allocate.
 */
export async function finishScheduleRows(db: PrismaClient, today: string, where: { projectCode?: string | { in: string[] }; legacy?: boolean }): Promise<Row[]> {
  const fcs = await db.saleFinishContract.findMany({ where: { status: 'SIGNED' }, select: { id: true, contractId: true, value: true, discount: true, schedule: true } });
  if (!fcs.length) return [];
  const [ks, paid] = await Promise.all([
    db.saleContract.findMany({ where: { id: { in: fcs.map((f) => f.contractId) }, ...(where.projectCode && { projectCode: where.projectCode }), ...(where.legacy !== undefined && { legacy: where.legacy }) }, select: { id: true, code: true, contractNo: true, kind: true, signedOn: true, legacy: true, projectCode: true, lateRatePerDay: true, graceDays: true, salesUserId: true, loanBank: true, customer: { select: { id: true, code: true, name: true, phone: true } }, unit: { select: { code: true, block: true } } } }),
    db.saleReceipt.groupBy({ by: ['contractId'], where: { kind: 'FINISH', contractId: { in: fcs.map((f) => f.contractId) } }, _sum: { amount: true } }),
  ]);
  return fcs.flatMap((f) => {
    const contract = ks.find((k) => k.id === f.contractId);
    if (!contract) return [];
    let left = big(paid.find((x) => x.contractId === f.contractId)?._sum.amount);
    const rows = (f.schedule as { no?: number; title?: string; amount: number; dueOn: string | null }[]).filter((x) => x.dueOn).sort((a, b) => a.dueOn!.localeCompare(b.dueOn!));
    return rows.map((x, i) => {
      const amount = BigInt(Math.round(Number(x.amount))), take = left < amount ? left : amount;
      left -= take;
      const owed = amount - take, due = x.dueOn!.slice(0, 10), late = daysLate(due, owed, today);
      return { id: `${f.id}:${i}`, no: x.no ?? i + 1, title: `Hoàn thiện — ${x.title ?? `Đợt ${i + 1}`}`, amount, paidAmount: take, owed, dueOn: due, paidOn: null, late, band: agingBand(late), fine: 0n, interestNote: '', waived: 0n, invoiceNo: '', invoiceOn: null, contract };
    });
  });
}

const rowView = (r: Row) => ({
  ...r, amount: r.amount.toString(), paidAmount: r.paidAmount.toString(), owed: r.owed.toString(), fine: r.fine.toString(), waived: r.waived.toString(),
  contract: { id: r.contract.id, code: r.contract.code, contractNo: r.contract.contractNo, projectCode: r.contract.projectCode, customer: r.contract.customer, unit: r.contract.unit.code, block: r.contract.unit.block, bank: r.contract.loanBank },
});

export const PAYMENT_GROUPS = ['LOAN_INTEREST', 'LOAN_PRINCIPAL', 'REFUND', 'LEASE_DEPOSIT_REFUND', 'LIQUIDATION_REFUND', 'OTHER'] as const;
class PaymentDto {
  @IsOptional() @IsUUID() contractId?: string | null;
  @IsOptional() @IsString() @Length(0, 20) projectCode?: string;
  @IsIn(PAYMENT_GROUPS) group!: string;
  @IsInt() @Min(1) @Max(100_000_000_000) amount!: number;
  @IsDateString({ strict: true }) paidOn!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) payee?: string;
  @IsIn(['BANK', 'CASH', 'OFFSET']) method!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) note?: string;
}
class CancelPaymentDto {
  @Transform(trim) @IsString() @Length(3, 500) reason!: string;
}

/**
 * SL-05 / QT-KD-03: the schedule of every signed contract, money received (FIN-02 books it the same day, one receipt per
 * installment), the bank statement matched line by line, invoice numbers from MISA, fine waivers (SALE_WAIVER), the day's
 * receipts report and the reminders of Điều 13.
 */
@Controller('sale')
export class SaleReceiptsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {
    const waived = async (r: { payload: unknown }) => {
      const { installmentId, amount } = r.payload as { installmentId: string; amount: string };
      const i = await this.prisma.saleInstallment.findUnique({ where: { id: installmentId } });
      if (i) await this.prisma.saleInstallment.update({ where: { id: i.id }, data: { waived: (big(i.waived) + BigInt(amount)).toString() } });
    };
    approvals.onApproved(WAIVER_RULE, waived);
    approvals.onApproved(WAIVER_BAN_RULE, waived);
  }

  /** The contract's late-interest summary as their HĐMB shows it: late days, free days used and left, charged days, total. */
  @Get('contracts/:id/late-interest')
  @Need('sale.view')
  async interest(@Param('id', ParseUUIDPipe) id: string) {
    const r = (await interestOf(this.prisma as unknown as PrismaClient, [id], vnDay(new Date()))).get(id)!;
    return { rate: r.rate, lateDays: r.lateDays, freeMax: LATE_FREE_DAYS, freeUsed: r.freeUsed, freeLeft: r.freeLeft, paidDays: r.paidDays, total: r.total === null ? null : r.total.toString(), label: r.total === null ? 'Chưa đủ thông tin tính lãi' : '' };
  }

  /** «Tiến độ thanh toán»: `state` due7 (due within 7 days), overdue, open (still owed) or all. */
  @Get('schedule')
  @Need('sale.view')
  async schedule(@Query('project') project: string | undefined, @Query('state') state = 'open', @Query('q') q: string | undefined, @Query('band') band: string | undefined, @Query('block') block?: string, @Query('unit') unit?: string, @Query('source') source?: string) {
    const today = vnDay(new Date());
    const week = addDays(today, 7);
    // The Khối's report (`source`): its projects, the app's contracts or the debt-workbook history.
    const scope = source ? await khoiScope(this.prisma, project || undefined, asSource(source)) : { projectCode: project || undefined };
    // Their report lists the finishing contract's rows (HĐ hoàn thiện) too.
    const all = [...(await scheduleRows(this.prisma, today, scope)), ...(source ? await finishScheduleRows(this.prisma, today, scope) : [])].filter((r) => (!block || r.contract.unit.block === block) && (!unit || r.contract.unit.code === unit));
    const text = q?.trim().toLowerCase();
    const rows = all.filter((r) =>
      (state === 'all' || (state === 'open' && r.owed > 0n) || (state === 'due' && r.dueOn <= today && (r.owed > 0n || r.fine > 0n)) || (state === 'overdue' && r.late > 0) || (state === 'due7' && r.owed > 0n && r.dueOn >= today && r.dueOn <= week) || (state === 'fine' && r.fine > 0n)) &&
      (!band || r.band === band) &&
      (!text || [r.contract.code, r.contract.contractNo ?? '', r.contract.customer.name, r.contract.customer.phone, r.contract.unit.code].some((f) => f.toLowerCase().includes(text))));
    const sum = (f: (r: Row) => bigint, list = all) => list.reduce((s, r) => s + f(r), 0n).toString();
    const late = all.filter((r) => r.late > 0);
    // Their cards count what fell due up to today; parts not yet due are on the contract, not in this report's totals.
    const due = all.filter((r) => r.dueOn <= today);
    return {
      totals: {
        owed: sum((r) => r.owed, due), overdue: sum((r) => r.owed, late), fine: sum((r) => r.fine), paid: sum((r) => r.paidAmount, due),
        customers: new Set(late.map((r) => r.contract.customer.id)).size,
        bands: Object.fromEntries(['1-10', '11-30', '31-90', '>90'].map((b) => [b, sum((r) => r.owed, late.filter((r) => r.band === b))])),
      },
      ledgerCount: 'legacy' in scope && scope.legacy === false ? await this.prisma.saleContract.count({ where: { ...contractIn({ ...scope, legacy: true }), status: 'SIGNED', installments: { some: { dueOn: { lte: new Date(today) }, paidAmount: { lt: this.prisma.saleInstallment.fields.amount } } } } }) : 0,
      // The unit view («due») sums every unit with something due, so it is not cut at a page.
      items: await this.withCalls(rows.slice(0, state === 'due' ? 20_000 : 500).map(rowView)),
    };
  }

  /** Their «Nhắc nợ» columns: the last reminder call on the unit, what came of it, and how many calls so far. Also «Kế hoạch thu»: the month's plan line. */
  private async withCalls<T extends { contract: { id: string; projectCode: string; unit: string } }>(items: T[]) {
    const month = vnDay(new Date()).slice(0, 7);
    const planned = items.length ? await this.prisma.saleCollectPlanLine.findMany({ where: { contractId: { in: [...new Set(items.map((i) => i.contract.id))] }, plan: { month, status: { in: ['DRAFT', 'PENDING', 'APPROVED'] } } }, select: { contractId: true, expected: true, expectedOn: true, plan: { select: { code: true } } } }) : [];
    const calls = items.length ? await this.prisma.saleDebtCall.findMany({ where: { OR: [...new Set(items.map((i) => `${i.contract.projectCode}|${i.contract.unit}`))].map((k) => { const [projectCode, unitCode] = k.split('|'); return { projectCode: projectCode!, unitCode: unitCode! }; }) }, orderBy: { calledAt: 'desc' }, select: { projectCode: true, unitCode: true, calledAt: true, outcome: true } }) : [];
    return items.map((i) => {
      const mine = calls.filter((c) => c.projectCode === i.contract.projectCode && c.unitCode === i.contract.unit);
      const p = planned.find((l) => l.contractId === i.contract.id);
      return { ...i, call: mine[0] ? { on: vnDay(mine[0].calledAt), outcome: mine[0].outcome, count: mine.length } : null, plan: p ? { code: p.plan.code, expected: Number(p.expected), on: day(p.expectedOn) } : null };
    });
  }

  @Post('receipts')
  @Need('sale.receipts')
  async receive(@Body(body(ReceiptDto)) dto: ReceiptDto, @Req() req: AuthedRequest) {
    if (dto.paidOn > vnDay(new Date())) throw new BadRequestException('Ngày thu không được sau hôm nay.');
    const c = await this.prisma.saleContract.findUnique({ where: { id: dto.contractId }, include: { installments: { orderBy: { no: 'asc' } } } });
    if (!c || c.status !== 'SIGNED') throw new ConflictException('Chỉ ghi thu cho hợp đồng đang hiệu lực.');
    await assertBanOpen(this.prisma, c.projectCode, dto.paidOn, req.auth.sub);
    const s = await settingOf(this.prisma, c.projectCode);
    const base = { method: dto.method, account: dto.account || s.account, bankRef: dto.bankRef ?? '', note: dto.note ?? '' };
    if (dto.kind === 'PENALTY') {
      const row = (await scheduleRows(this.prisma, dto.paidOn, { contractId: c.id })).find((r) => r.id === dto.installmentId);
      if (!row) throw new BadRequestException('Chọn đợt có tiền phạt.');
      if (BigInt(dto.amount) > row.fine) throw new BadRequestException(`Tiền phạt còn lại của đợt là ${money(row.fine)}.`);
      return this.prisma.saleReceipt.create({ data: { code: await nextCode(this.prisma.saleReceipt, 'PT'), contractId: c.id, installmentId: row.id, kind: 'PENALTY', amount: dto.amount, paidOn: new Date(dto.paidOn), ...base, createdById: req.auth.sub } });
    }
    if (!counted(await receiptMode(this.prisma as unknown as PrismaClient), 'KD')) {
      const owed = c.installments.reduce((t, i) => t + big(i.amount) - big(i.paidAmount), 0n);
      if (BigInt(dto.amount) > owed) throw new BadRequestException(`Số tiền vượt số còn phải thu ${money(owed)}.`);
      const off = await this.prisma.saleReceiptOff.create({ data: { code: await nextCode(this.prisma.saleReceiptOff, 'PT'), contractId: c.id, amount: dto.amount, paidOn: new Date(dto.paidOn), method: base.method, bankRef: base.bankRef, note: base.note, source: 'KD', createdById: req.auth.sub } });
      return { receipts: 0, off: off.code };
    }
    const ids = await this.prisma.$transaction((tx) => allocate(tx as unknown as PrismaClient, c.id, c.installments, null, BigInt(dto.amount), dto.paidOn, req.auth.sub, { kind: 'INSTALLMENT', source: 'KD', ...base }));
    return { receipts: ids.length };
  }

  /** The counted source and what each one holds, so the screen can say what a switch moves. */
  @Get('receipts/source')
  @Need('sale.view')
  async source(@Req() req: AuthedRequest) {
    const db = this.prisma as unknown as PrismaClient;
    const [mode, live, off] = await Promise.all([receiptMode(db), db.saleReceipt.groupBy({ by: ['source'], where: { kind: 'INSTALLMENT' }, _count: true, _sum: { amount: true } }), db.saleReceiptOff.groupBy({ by: ['source'], _count: true, _sum: { amount: true } })]);
    const side = (tckt: boolean) => [...live, ...off].filter((g) => (g.source === 'TCKT') === tckt).reduce((t, g) => ({ n: t.n + g._count, s: t.s + Number(g._sum.amount ?? 0) }), { n: 0, s: 0 });
    return { mode, tckt: side(true), excel: side(false), canSwitch: can(req.auth, 'sale.rules') };
  }

  /** «Đổi nguồn»: receipts of the source no longer counted leave the installments (kept in sale_receipt_off), those of the other one come back, oldest installment first. */
  @Post('receipts/source')
  @HttpCode(200)
  @Need('sale.rules')
  async switchSource(@Body(body(SourceDto)) dto: SourceDto, @Req() req: AuthedRequest) {
    const db = this.prisma as unknown as PrismaClient;
    if ((await receiptMode(db)) === dto.mode) return { moved: 0, back: 0, kept: 0 };
    const out = await db.$transaction(async (t) => {
      const tx = t as unknown as PrismaClient;
      await tx.saleOption.upsert({ where: { key: 'receiptSource' }, create: { key: 'receiptSource', value: dto.mode, updatedById: req.auth.sub }, update: { value: dto.mode, updatedById: req.auth.sub } });
      // A receipt matched to a bank line is the bank's own record and stays counted either way.
      const live = (await tx.saleReceipt.findMany({ where: { kind: 'INSTALLMENT', installmentId: { not: null }, contractId: { not: null }, bankLineId: null } })).filter((r) => !counted(dto.mode, r.source));
      for (const r of live) {
        const i = await tx.saleInstallment.findUniqueOrThrow({ where: { id: r.installmentId! } });
        const left = big(i.paidAmount) - big(r.amount);
        await tx.saleInstallment.update({ where: { id: i.id }, data: { paidAmount: (left > 0n ? left : 0n).toString(), ...(left < big(i.amount) && { paidOn: null }) } });
        await tx.saleReceiptOff.create({ data: { code: r.code, contractId: r.contractId!, amount: r.amount, paidOn: r.paidOn, method: r.method, bankRef: r.bankRef, note: r.note, source: r.source, createdById: r.createdById } });
        await tx.saleReceipt.delete({ where: { id: r.id } });
      }
      const back = (await tx.saleReceiptOff.findMany({ orderBy: [{ paidOn: 'asc' }, { code: 'asc' }] })).filter((r) => counted(dto.mode, r.source));
      let returned = 0;
      for (const r of back) {
        const installments = await tx.saleInstallment.findMany({ where: { contractId: r.contractId }, orderBy: { no: 'asc' } });
        try {
          await allocate(tx, r.contractId, installments, null, big(r.amount), day(r.paidOn)!, r.createdById, { kind: 'INSTALLMENT', method: r.method, bankRef: r.bankRef, note: r.note, source: r.source });
          await tx.saleReceiptOff.delete({ where: { id: r.id } });
          returned++;
        } catch (e) {
          if (!(e instanceof BadRequestException)) throw e;
        }
      }
      return { moved: live.length, back: returned, kept: back.length - returned };
    });
    return out;
  }

  /**
   * «Hủy phiếu thu»: the receipt leaves sale_receipt (so every sum of receipts drops it), the installment it paid goes back
   * down, a matched bank line is free again; the receipt is kept in sale_receipt_void with the reason.
   */
  @Post('receipts/:id/cancel')
  @Need('sale.receipts')
  async cancelReceipt(@Param('id', ParseUUIDPipe) id: string, @Body(body(CancelPaymentDto)) dto: CancelPaymentDto, @Req() req: AuthedRequest) {
    const r = await this.prisma.saleReceipt.findUnique({ where: { id }, include: { contract: { select: { projectCode: true } } } });
    if (!r) throw new NotFoundException('Không tìm thấy phiếu thu.');
    if (!r.contractId) throw new ConflictException('Phiếu thu tiền cọc: hủy cọc ở phiếu đăng ký giữ chỗ.');
    await assertBanOpen(this.prisma, r.contract!.projectCode, day(r.paidOn)!, req.auth.sub);
    await this.prisma.$transaction(async (tx) => {
      if (r.installmentId && r.kind !== 'PENALTY') {
        const i = await tx.saleInstallment.findUniqueOrThrow({ where: { id: r.installmentId } });
        const left = big(i.paidAmount) - big(r.amount);
        await tx.saleInstallment.update({ where: { id: i.id }, data: { paidAmount: (left > 0n ? left : 0n).toString(), ...(left < big(i.amount) && { paidOn: null }) } });
      }
      await tx.saleReceiptVoid.create({
        data: {
          id: r.id, code: r.code, contractId: r.contractId, installmentId: r.installmentId, bookingId: r.bookingId, kind: r.kind, amount: r.amount, paidOn: r.paidOn, method: r.method, account: r.account,
          bankRef: r.bankRef, note: r.note, createdById: r.createdById, createdAt: r.createdAt, reason: dto.reason, cancelledById: req.auth.sub,
        },
      });
      await tx.saleReceipt.delete({ where: { id } });
    });
    return { ok: true };
  }

  /** CN-10 «Phiếu chi»: money paid out, on a contract or not; cancelled with a reason, never deleted. */
  @Post('payments')
  @Need('sale.receipts')
  async pay(@Body(body(PaymentDto)) dto: PaymentDto, @Req() req: AuthedRequest) {
    if (dto.paidOn > vnDay(new Date())) throw new BadRequestException('Ngày chi không được sau hôm nay.');
    const c = dto.contractId ? await this.prisma.saleContract.findUnique({ where: { id: dto.contractId }, select: { projectCode: true } }) : null;
    if (dto.contractId && !c) throw new NotFoundException('Không tìm thấy hợp đồng.');
    const projectCode = c?.projectCode ?? dto.projectCode;
    if (!projectCode) throw new BadRequestException('Chọn hợp đồng hoặc dự án của phiếu chi.');
    await assertBanOpen(this.prisma, projectCode, dto.paidOn, req.auth.sub);
    return this.prisma.salePayment.create({
      data: { code: await nextCode(this.prisma.salePayment, 'PC'), contractId: dto.contractId ?? null, projectCode, group: dto.group, amount: dto.amount, paidOn: new Date(dto.paidOn), payee: dto.payee ?? '', method: dto.method, note: dto.note ?? '', createdById: req.auth.sub },
    });
  }

  @Post('payments/:id/cancel')
  @Need('sale.receipts')
  async cancelPayment(@Param('id', ParseUUIDPipe) id: string, @Body(body(CancelPaymentDto)) dto: CancelPaymentDto) {
    const x = await this.prisma.salePayment.findUnique({ where: { id } });
    if (!x) throw new NotFoundException('Không tìm thấy phiếu chi.');
    if (x.status === 'CANCELLED') throw new ConflictException('Phiếu chi đã hủy.');
    return this.prisma.salePayment.update({ where: { id }, data: { status: 'CANCELLED', cancelReason: dto.reason } });
  }

  /** BC-D-02 «tiền thu trong ngày», and the receipts report of QT-KD-03 by project and account. */
  @Get('receipts/daily')
  @Need('sale.view')
  async daily(@Query('on') on: string | undefined) {
    const d = on && /^\d{4}-\d{2}-\d{2}$/.test(on) ? on : vnDay(new Date());
    const rows = await this.prisma.saleReceipt.findMany({
      where: { paidOn: new Date(d) },
      include: { contract: { select: { code: true, contractNo: true, projectCode: true, customer: { select: { name: true } }, unit: { select: { code: true } } } }, installment: { select: { no: true, title: true } } },
      orderBy: { code: 'asc' },
    });
    const bookings = await this.prisma.saleBooking.findMany({ where: { id: { in: rows.map((r) => r.bookingId).filter((x): x is string => !!x) } }, select: { id: true, code: true, unit: { select: { code: true, projectCode: true } }, customer: { select: { name: true } } } });
    const items = rows.map((r) => {
      const b = bookings.find((x) => x.id === r.bookingId);
      return {
        id: r.id, code: r.code, kind: r.kind, amount: r.amount.toString(), method: r.method, account: r.account, bankRef: r.bankRef, matched: !!r.bankLineId,
        projectCode: r.contract?.projectCode ?? b?.unit.projectCode ?? '', customer: r.contract?.customer.name ?? b?.customer.name ?? '', unit: r.contract?.unit.code ?? b?.unit.code ?? '',
        doc: r.contract ? r.contract.contractNo ?? r.contract.code : b?.code ?? '', installment: r.installment ? `Đợt ${r.installment.no}` : '',
      };
    });
    const byProject = new Map<string, bigint>();
    for (const i of items) byProject.set(i.projectCode, (byProject.get(i.projectCode) ?? 0n) + BigInt(i.amount));
    return { on: d, total: items.reduce((s, i) => s + BigInt(i.amount), 0n).toString(), byProject: [...byProject].map(([projectCode, amount]) => ({ projectCode, amount: amount.toString() })), items };
  }

  /** The bank's statement as Excel: date, credit amount, content; credit lines only, a line loaded twice is skipped. */
  @Post('bank-lines')
  @HttpCode(200)
  @Need('sale.receipts')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_BYTES } }))
  async load(@UploadedFile() upload: Express.Multer.File | undefined, @Query('account') account: string | undefined) {
    if (!upload || !upload.originalname.toLowerCase().endsWith('.xlsx')) throw new BadRequestException('Chọn tệp sao kê .xlsx.');
    if (!account?.trim()) throw new BadRequestException('Chọn tài khoản của sao kê.');
    let rows: Record<string, string>[];
    try { rows = await readRows(upload.buffer); } catch { throw new BadRequestException('Không đọc được tệp Excel.'); }
    const pick = (r: Record<string, string>, ...keys: string[]) => keys.map((k) => Object.entries(r).find(([h]) => h.includes(k))?.[1]).find(Boolean) ?? '';
    let added = 0, skipped = 0;
    const errors: { row: number; message: string }[] = [];
    for (const [i, r] of rows.entries()) {
      const on = dateOf(pick(r, 'ngày'));
      const amount = amountOf(pick(r, 'có', 'số tiền', 'credit'));
      const content = pick(r, 'nội dung', 'diễn giải', 'mô tả');
      if (!on || !amount || BigInt(amount) <= 0n || !content) { errors.push({ row: i + 2, message: 'Thiếu ngày, số tiền ghi có hoặc nội dung.' }); continue; }
      const created = await this.prisma.saleBankLine.createMany({ data: [{ account: account.trim(), on: new Date(on), amount, content: content.slice(0, 500), ref: pick(r, 'số tham chiếu', 'mã giao dịch', 'số ct').slice(0, 100) }], skipDuplicates: true });
      if (created.count) added++; else skipped++;
    }
    return { added, skipped, errors };
  }

  /** Unmatched statement lines, each with the contract it most likely pays: its code, number or the buyer's phone in the content. */
  @Get('bank-lines')
  @Need('sale.receipts')
  async lines() {
    const [open, contracts, installments] = await Promise.all([
      this.prisma.saleBankLine.findMany({ where: { receipt: null, status: { in: ['OPEN', 'HELD'] } }, orderBy: { on: 'desc' }, take: 300 }),
      this.prisma.saleContract.findMany({ where: { status: 'SIGNED' }, select: { id: true, code: true, contractNo: true, customer: { select: { name: true, phone: true } }, unit: { select: { code: true } } } }),
      // What is still owed needs only amounts, not the fines and receipts scheduleRows works out.
      this.prisma.saleInstallment.findMany({ where: { contract: { status: 'SIGNED' } }, select: { contractId: true, amount: true, paidAmount: true } }),
    ]);
    const owed = new Map<string, bigint>();
    for (const i of installments) { const left = big(i.amount) - big(i.paidAmount); if (left > 0n) owed.set(i.contractId, (owed.get(i.contractId) ?? 0n) + left); }
    // Normalised once: up to 300 lines are matched against every signed contract.
    const keys = contracts.map((c) => ({ c, code: c.code.toUpperCase(), no: c.contractNo ? c.contractNo.toUpperCase().replace(/\s+/g, '') : null, phone: phoneKey(c.customer.phone), unit: c.unit.code.toUpperCase().replace(/\s+/g, '') }));
    return {
      contracts: contracts.map((c) => ({ value: c.id, label: `${c.contractNo ?? c.code} · ${c.unit.code} · ${c.customer.name}` })),
      items: open.map((l) => {
        const text = l.content.toUpperCase().replace(/\s+/g, '');
        const digits = l.content.replace(/\D/g, '');
        const hit = keys.find((k) => text.includes(k.code) || (k.no !== null && text.includes(k.no)) || (k.phone.length >= 9 && digits.includes(k.phone)) || text.includes(k.unit))?.c;
        return { id: l.id, account: l.account, on: day(l.on), amount: l.amount.toString(), content: l.content, ref: l.ref, suggest: hit?.id ?? null, owed: hit ? (owed.get(hit.id) ?? 0n).toString() : null };
      }),
    };
  }

  @Post('bank-lines/:id/match')
  @Need('sale.receipts')
  async match(@Param('id', ParseUUIDPipe) id: string, @Body(body(MatchDto)) dto: MatchDto, @Req() req: AuthedRequest) {
    const line = await this.prisma.saleBankLine.findUnique({ where: { id }, include: { receipt: true } });
    if (!line) throw new NotFoundException('Không tìm thấy dòng sao kê.');
    if (line.receipt) throw new ConflictException('Dòng sao kê đã được đối soát.');
    const c = await this.prisma.saleContract.findUnique({ where: { id: dto.contractId }, include: { installments: true } });
    if (!c || c.status !== 'SIGNED') throw new ConflictException('Chỉ đối soát vào hợp đồng đang hiệu lực.');
    if (await receiptMode(this.prisma as unknown as PrismaClient) === 'TCKT') throw new ConflictException('Nguồn số đã thu đang là Tài chính: đối soát sao kê Excel tạm dừng, đổi nguồn để tiếp tục.');
    await assertBanOpen(this.prisma, c.projectCode, day(line.on)!, req.auth.sub);
    await this.prisma.$transaction((tx) => allocate(tx as unknown as PrismaClient, c.id, c.installments, null, big(line.amount), day(line.on)!, req.auth.sub, { kind: 'INSTALLMENT', source: 'EXCEL', method: 'BANK', account: line.account, bankRef: line.ref || line.content.slice(0, 100), bankLineId: line.id }));
    return { ok: true };
  }

  /** Fully paid installments without an invoice yet: the list FIN-02 issues in MISA (FI-07), then types the numbers back. */
  @Get('invoices')
  @Need('sale.view')
  async invoices(@Req() req: AuthedRequest) {
    const rows = (await scheduleRows(this.prisma, vnDay(new Date()), {}, paidNotInvoiced(this.prisma))).filter((r) => r.owed === 0n && !r.invoiceNo);
    return { canEdit: can(req.auth, 'sale.receipts'), items: rows.map(rowView) };
  }

  @Get('invoices.xlsx')
  @Need('sale.receipts')
  async invoiceFile(@Res() res: Response) {
    const rows = (await scheduleRows(this.prisma, vnDay(new Date()), {}, paidNotInvoiced(this.prisma))).filter((r) => r.owed === 0n && !r.invoiceNo);
    const customers = await this.prisma.saleCustomer.findMany({ where: { id: { in: rows.map((r) => r.contract.customer.id) } } });
    const buffer = await writeSheet('Đề nghị xuất hóa đơn', [
      { header: 'Mã khách hàng', key: 'customerCode' }, { header: 'Tên khách hàng', key: 'customer', width: 30 }, { header: 'Mã số thuế / CCCD', key: 'idNo' }, { header: 'Địa chỉ', key: 'address', width: 40 },
      { header: 'Dự án', key: 'project' }, { header: 'Số hợp đồng', key: 'contract' }, { header: 'Sản phẩm', key: 'unit' }, { header: 'Đợt', key: 'title', width: 30 }, { header: 'Số tiền (gồm VAT)', key: 'amount' }, { header: 'Ngày thu đủ', key: 'paidOn' },
    ], rows.map((r) => {
      const c = customers.find((x) => x.id === r.contract.customer.id);
      return { customerCode: c?.code ?? '', customer: r.contract.customer.name, idNo: c?.idNo ?? '', address: c?.address ?? '', project: r.contract.projectCode, contract: r.contract.contractNo ?? r.contract.code, unit: r.contract.unit.code, title: `Đợt ${r.no}: ${r.title}`, amount: Number(r.amount), paidOn: r.paidOn };
    }));
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="de-nghi-xuat-hoa-don-${vnDay(new Date())}.xlsx"`);
    res.end(buffer);
  }

  @Put('installments/:id/invoice')
  @Need('sale.receipts')
  async invoice(@Param('id', ParseUUIDPipe) id: string, @Body(body(InvoiceDto)) dto: InvoiceDto) {
    const i = await this.prisma.saleInstallment.findUnique({ where: { id } });
    if (!i) throw new NotFoundException('Không tìm thấy đợt thanh toán.');
    if (big(i.paidAmount) < big(i.amount)) throw new ConflictException('Đợt chưa thu đủ.');
    return this.prisma.saleInstallment.update({ where: { id }, data: { invoiceNo: dto.invoiceNo, invoiceOn: new Date(dto.invoiceOn) } });
  }

  /** Matrix row «miễn giảm phạt»: ≤ 20 million BOD-01, above that the group CEO, after Pháp chế and FIN-01. */
  @Post('installments/:id/waive')
  @Need('sale.receipts', 'sale.deal')
  async waive(@Param('id', ParseUUIDPipe) id: string, @Body(body(WaiverDto)) dto: WaiverDto, @Req() req: AuthedRequest) {
    const i = await this.prisma.saleInstallment.findUnique({ where: { id }, include: { contract: true } });
    if (!i) throw new NotFoundException('Không tìm thấy đợt thanh toán.');
    const row = (await scheduleRows(this.prisma, vnDay(new Date()), { contractId: i.contractId })).find((r) => r.id === id);
    if (!row || BigInt(dto.amount) > row.fine) throw new BadRequestException(`Số miễn giảm không vượt tiền phạt còn lại ${money(row?.fine ?? 0n)}.`);
    return this.approvals.submit({
      ruleCode: (await isBan(this.prisma, i.contract.projectCode)) ? WAIVER_BAN_RULE : WAIVER_RULE, docRef: `SALE_WAIVER/${i.contract.code}/${i.no}/${Date.now()}`, title: `Miễn giảm phạt ${money(BigInt(dto.amount))} · ${i.contract.contractNo ?? i.contract.code} đợt ${i.no} · ${dto.reason}`.slice(0, 300),
      link: `/hop-dong-ban/${i.contractId}`, amount: dto.amount, projectCode: i.contract.projectCode, createdById: req.auth.sub, payload: { installmentId: id, amount: String(dto.amount) },
    });
  }
}

/**
 * Điều 13 / QT-KD-03: the salesperson is reminded 7 days and 1 day before a due date (Zalo/SMS to the buyer are not
 * connected; the list is theirs to call); late 1, 10 (the fine starts), 30 (BOD-01 must get a plan) and 90 days (Pháp chế,
 * termination clause). Each mark is sent once per installment.
 */
export async function receiptReminders(db: PrismaClient, notifications: NotificationsService, once: (key: string) => Promise<boolean>, now = new Date()) {
  const today = vnDay(now);
  const ban = new Set((await db.saleSetting.findMany({ where: { owner: 'BAN' }, select: { projectCode: true } })).map((x) => x.projectCode));
  // A Ban project's debts follow QT-11 in ban-reminders.ts, not the Khối's marks.
  const rows = (await scheduleRows(db, today)).filter((r) => r.owed > 0n && !ban.has(r.contract.projectCode));
  const [heads, director, legal] = await Promise.all([holdersOf(db, 'HOME-SAL-01'), holdersOf(db, 'HOME-BOD-01'), holdersOf(db, 'HOME-ADM-02')]);
  let sent = 0;
  for (const r of rows) {
    const before = r.late === 0 ? Math.round((Date.parse(r.dueOn) - Date.parse(today)) / 86_400_000) : -1;
    const mark = before === 7 || before === 1 ? `B${before}` : [1, 10, 30, 90].includes(r.late) ? `L${r.late}` : null;
    if (!mark || !(await once(`sale-due:${r.id}:${mark}`))) continue;
    const who = r.contract.contractNo ?? r.contract.code;
    const text = `${r.contract.customer.name} (${r.contract.customer.phone || 'chưa có số'}) · ${r.contract.unit.code} · đợt ${r.no} ${money(r.owed)}`;
    const link = `/hop-dong-ban/${r.contract.id}`;
    if (mark.startsWith('B')) await notifications.notify([r.contract.salesUserId], { title: `Nhắc khách: ${who} đến hạn sau ${before} ngày`, body: text, link });
    else if (r.late === 1) await notifications.notify([r.contract.salesUserId], { title: `${who} quá hạn thanh toán`, body: text, link });
    else if (r.late === 10) await notifications.notify([r.contract.salesUserId, ...heads], { title: `${who} quá hạn 10 ngày: gửi thông báo phạt`, body: text, link });
    else if (r.late === 30) await notifications.notify([...heads, ...director], { title: `${who} quá hạn 30 ngày: cần phương án xử lý`, body: text, link });
    else await notifications.notify([...legal, ...heads, ...director], { title: `${who} quá hạn 90 ngày: xem xét chấm dứt hợp đồng`, body: text, link });
    sent++;
  }
  return sent;
}
