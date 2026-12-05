import { ConflictException, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { Need } from '../access/need';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { assertOpen } from './close';
import { day } from '../schedule/schedule.service';
import { addMonths } from './rules';
import { PAYABLE, targetOf } from './spends.controller';
import { STRAIGHT_RULES } from './cash-groups';
import { MONTH_LINE } from './plans';

const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');

/** FIN-08 «Thanh toán»: what the payer must still pay up to a month's end, and the payment vouchers made in it. */
@Controller('finance/payouts')
export class PayoutsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @Need('fin.pay', 'fin.view')
  async list(@Query('month') month: string | undefined) {
    const m = month && /^\d{4}-\d{2}$/.test(month) ? month : vnDay(new Date()).slice(0, 7);
    const start = new Date(`${m}-01`), end = new Date(`${addMonths(m, 1)}-01`);
    const groups = await this.prisma.cashFlowGroup.findMany({ where: { direction: 'OUT', payRule: { not: null } }, select: { name: true, payRule: true } });
    const straight = groups.filter((g) => STRAIGHT_RULES.includes(g.payRule!)).map((g) => g.name);
    const work = groups.filter((g) => g.payRule === 'WORK').map((g) => g.name);
    const [payable, vouchers, planLines] = await Promise.all([
      // Approved and still unpaid, due this month or carried over from before; «Công việc» ones may be paid while in approval.
      this.prisma.spendRequest.findMany({ where: { OR: [{ status: { in: PAYABLE } }, { status: 'IN_APPROVAL', category: { in: work } }], dueOn: { lt: end } }, orderBy: [{ dueOn: 'desc' }, { code: 'desc' }] }),
      this.prisma.spendPayment.findMany({ where: { paidOn: { gte: start, lt: end } }, include: { request: true }, orderBy: [{ paidOn: 'desc' }, { createdAt: 'desc' }] }),
      // HTQT's operating, tax and loan-principal plan lines of the month, paid straight from the plan.
      this.prisma.cashPlanLine.findMany({ where: { planned: true, ...MONTH_LINE, direction: 'OUT', approvedAt: { not: null }, month: m, category: { in: straight } }, orderBy: [{ entityCode: 'asc' }, { category: 'asc' }] }),
    ]);
    const linePaid = new Map((planLines.length ? await this.prisma.spendRequest.groupBy({ by: ['planLineId'], where: { planLineId: { in: planLines.map((l) => l.id) } }, _sum: { paidAmount: true } }) : []).map((r) => [r.planLineId!, big(r._sum.paidAmount)]));
    const items = payable.map((s) => ({
      id: s.id, code: s.code, kind: s.kind, projectCode: s.projectCode, entityCode: s.entityCode, payee: s.payee, bankAccount: s.bankAccount, purpose: s.purpose, dueOn: day(s.dueOn)!,
      carried: day(s.dueOn)! < `${m}-01`, amount: targetOf(s).toString(), paid: s.paidAmount.toFixed(0), left: (targetOf(s) - big(s.paidAmount)).toString(), status: s.status, category: s.category,
    }));
    // A line paid in full leaves the card; what is left to pay is what the card is for.
    const plan = planLines.flatMap((l) => {
      const total = big(l.approvedAmount ?? l.amount), paid = linePaid.get(l.id) ?? 0n;
      return total > paid ? [{ id: l.id, entityCode: l.entityCode, category: l.category, counterparty: l.counterparty, note: l.note, expectedOn: day(l.expectedOn), amount: total.toString(), paid: paid.toString(), left: (total - paid).toString() }] : [];
    });
    return {
      month: m, items, planLines: plan,
      vouchers: vouchers.map((p) => ({ id: p.id, paidOn: day(p.paidOn), voucherNo: p.voucherNo, account: p.account, amount: p.amount.toFixed(0), counterparty: p.counterparty, requestId: p.requestId, code: p.request.code, kind: p.request.kind, purpose: p.request.purpose, payee: p.request.payee, projectCode: p.request.projectCode, entityCode: p.request.entityCode })),
    };
  }

  /** Undoes a payment entered by mistake: the request and the contract book go back by the same amount. */
  @Delete(':id')
  @Need('fin.pay')
  async undo(@Param('id', ParseUUIDPipe) id: string) {
    const p = await this.prisma.spendPayment.findUnique({ where: { id }, include: { request: true } });
    if (!p) throw new NotFoundException('Không tìm thấy chứng từ thanh toán.');
    if (p.paidOn.getTime() < new Date(`${addMonths(vnDay(new Date()).slice(0, 7), -1)}-01`).getTime()) throw new ConflictException('Chỉ huỷ được chứng từ của tháng này và tháng trước; kỳ cũ đã khoá sổ.');
    await assertOpen(this.prisma, day(p.paidOn)!);
    const s = p.request;
    await this.prisma.$transaction(async (tx) => {
      if (s.contractId) await tx.contract.update({ where: { id: s.contractId }, data: { paid: { decrement: p.amount } } });
      await tx.spendPayment.delete({ where: { id } });
      if (p.loanTransactionId) await tx.loanTransaction.deleteMany({ where: { id: p.loanTransactionId } });
      const paid = big(s.paidAmount) - big(p.amount);
      await tx.spendRequest.update({ where: { id: s.id }, data: { paidAmount: paid.toString(), status: paid > 0n ? 'PAID_PART' : s.exportedAt ? 'EXPORTED' : 'APPROVED' } });
    });
    return { ok: true };
  }
}
