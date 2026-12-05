import { Body, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, Length } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { moneyOf, remaining } from '../contracts/money';
import { PrismaService } from '../prisma.service';
import { vnDay } from '../positions/positions';
import { day } from '../schedule/schedule.service';
import { ageBucket } from './loans';
import { PAYABLE } from './spends.controller';

class ConfirmDto {
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
}

/** FI-04: what each contract still owes by the contract book, against what MISA says on its latest import. */
@Controller('finance/debts')
export class DebtsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @Need('fin.view', 'fin.pay')
  async list(@Query('project') project: string | undefined, @Req() req: AuthedRequest) {
    const contracts = await this.prisma.contract.findMany({ where: { number: { not: null }, status: { not: 'DRAFT' }, ...(project && { projectCode: project }) }, orderBy: [{ projectCode: 'asc' }, { number: 'asc' }] });
    const ledger = await this.prisma.ledgerDebt.findMany({ where: { contractNumber: { in: contracts.map((c) => c.number!) } }, orderBy: { asOf: 'desc' } });
    const latest = new Map<string, (typeof ledger)[number]>();
    for (const l of ledger) if (!latest.has(l.contractNumber)) latest.set(l.contractNumber, l);
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: ledger.map((l) => l.confirmedById).filter((x): x is string => !!x) } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    const rows = contracts.flatMap((c) => {
      const erp = remaining(moneyOf(c));
      const misa = latest.get(c.number!);
      const gap = erp !== null && misa ? erp - BigInt(misa.amount.toFixed(0)) : null;
      // Paid off and nothing in MISA to check: nothing to show.
      if (erp === 0n && !misa) return [];
      return [{
        contractId: c.id, projectCode: c.projectCode, lotCode: c.lotCode, number: c.number, name: c.name, contractor: c.contractor, status: c.status,
        erp: erp?.toString() ?? null, misa: misa ? { id: misa.id, asOf: day(misa.asOf), amount: misa.amount.toFixed(0), confirmedAt: misa.confirmedAt, confirmedBy: misa.confirmedById ? people.get(misa.confirmedById) ?? '' : null, note: misa.note } : null,
        gap: gap?.toString() ?? null, state: !misa ? 'missing' : gap === 0n ? 'match' : 'gap',
      }];
    });
    return { rows, canConfirm: can(req.auth, 'fin.pay') };
  }

  /** BC6 «Công nợ Aging»: approved payments not yet made, aged from the day they were due. */
  @Get('aging')
  @Need('fin.view', 'fin.pay')
  async aging(@Query('to') to: string | undefined, @Query('project') project: string | undefined) {
    const asOf = to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : vnDay(new Date());
    const open = await this.prisma.spendRequest.findMany({ where: { status: { in: PAYABLE }, ...(project && { projectCode: project }) }, orderBy: { dueOn: 'asc' } });
    const rows = open.map((s) => {
      const left = BigInt(s.amount.toFixed(0)) - BigInt(s.paidAmount.toFixed(0));
      return { id: s.id, code: s.code, kind: s.kind, projectCode: s.projectCode, payee: s.payee, purpose: s.purpose, dueOn: day(s.dueOn)!, bucket: ageBucket(day(s.dueOn)!, asOf), left: left.toString() };
    }).filter((r) => BigInt(r.left) > 0n);
    const buckets = Object.fromEntries((['current', 'd30', 'd60', 'd90', 'over90'] as const).map((b) => [b, rows.filter((r) => r.bucket === b).reduce((s, r) => s + BigInt(r.left), 0n).toString()]));
    const total = rows.reduce((s, r) => s + BigInt(r.left), 0n);
    return { asOf, rows, buckets, total: total.toString(), overdue: (total - BigInt(buckets.current!)).toString() };
  }

  /** Điều 15: a checked figure is signed off with what explains any gap. */
  @Post(':id/confirm')
  @Need('fin.pay')
  async confirm(@Param('id', ParseUUIDPipe) id: string, @Body(body(ConfirmDto)) dto: ConfirmDto, @Req() req: AuthedRequest) {
    if (!(await this.prisma.ledgerDebt.findUnique({ where: { id } }))) throw new NotFoundException('Không tìm thấy số công nợ MISA.');
    return this.prisma.ledgerDebt.update({ where: { id }, data: { confirmedAt: new Date(), confirmedById: req.auth.sub, note: dto.note ?? '' } });
  }
}
