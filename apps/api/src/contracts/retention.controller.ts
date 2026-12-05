import { Body, ConflictException, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsNumberString, IsOptional, IsString, Length } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import type { AuthedRequest } from '../auth/auth.guard';
import { advanceBalance, figuresOf } from './figures';
import { listParam, paged, pageArgs, type ListQuery } from '../common/list';
import { fold } from '@home/server-kit';
import { Prisma, type BondKind } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { bondState, BOND_WARNING_DAYS } from './contracts.controller';

const KINDS: BondKind[] = ['PERFORMANCE', 'ADVANCE', 'WARRANTY', 'INSURANCE'];
export const BOND_RULE = 'BOND_VERSION';

class BondVersionDto {
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) number?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) issuer?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) amount?: string | null;
  @IsDateString({ strict: true }) expiresOn!: string;
  @Transform(trim) @IsString() @Length(10, 500, { message: 'Lý do ít nhất 10 ký tự.' }) reason!: string;
}
const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');

/** SCR-T5-15 «Giữ lại và bảo lãnh»: the bonds the contracts carry, and the retention each holds from its approved claims. */
@Controller('contract-retention')
export class RetentionController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService, @Inject(ApprovalsService) private readonly approvals: ApprovalsService) {
    approvals.onApproved(BOND_RULE, async (r) => {
      const b = await this.prisma.contractBond.findFirst({ where: { requestId: r.id } });
      if (!b?.proposal) return;
      const p = b.proposal as unknown as BondVersionDto;
      const history = [...(b.history as Prisma.JsonArray), { version: b.version, number: b.number, issuer: b.issuer, amount: b.amount?.toFixed(0) ?? null, expiresOn: day(b.expiresOn), reason: p.reason, at: new Date().toISOString() }];
      // A new expiry starts the reminders again.
      await this.prisma.contractBond.update({ where: { id: b.id }, data: { version: b.version + 1, number: p.number ?? b.number, issuer: p.issuer ?? b.issuer, amount: p.amount === undefined ? b.amount : p.amount || null, expiresOn: new Date(p.expiresOn), remindedDays: null, history: history as Prisma.InputJsonValue, proposal: Prisma.DbNull, requestId: null } });
    });
  }

  @Get('bonds/:id')
  @Need('pm.contracts.view')
  async bond(@Param('id', ParseUUIDPipe) id: string) {
    const b = await this.prisma.contractBond.findUnique({ where: { id }, include: { contract: { select: { id: true, number: true, name: true, status: true, projectCode: true } } } });
    if (!b) throw new NotFoundException('Không tìm thấy bảo lãnh.');
    const request = b.requestId ? await this.prisma.approvalRequest.findUnique({ where: { id: b.requestId }, select: { id: true, status: true } }) : null;
    return { ...b, amount: b.amount?.toFixed(0) ?? null, expiresOn: day(b.expiresOn), request };
  }

  /** «Gia hạn, điều chỉnh»: the next version of a bond waits for BOND_VERSION (the Khối's flow T5_HD_BAO_DAM). */
  @Post('bonds/:id/versions')
  @Need('pm.contracts')
  async propose(@Param('id', ParseUUIDPipe) id: string, @Body(body(BondVersionDto)) dto: BondVersionDto, @Req() req: AuthedRequest) {
    const b = await this.prisma.contractBond.findUnique({ where: { id }, include: { contract: { select: { number: true, name: true, projectCode: true } } } });
    if (!b) throw new NotFoundException('Không tìm thấy bảo lãnh.');
    if (b.requestId && (await this.prisma.approvalRequest.findUnique({ where: { id: b.requestId }, select: { status: true } }))?.status === 'PENDING') throw new ConflictException('Bảo lãnh đang có phiên bản chờ duyệt.');
    const r = await this.approvals.submit({
      ruleCode: BOND_RULE, docRef: `${b.number || b.id.slice(0, 8)}-v${b.version + 1}`, title: `Gia hạn, điều chỉnh bảo lãnh ${b.number || ''} · ${b.contract.number ?? b.contract.name}`, amount: Number(dto.amount ?? b.amount ?? 0),
      link: `/giu-lai-bao-lanh?project=${b.contract.projectCode}&bond=${b.id}`, projectCode: b.contract.projectCode, createdById: req.auth.sub,
    });
    await this.prisma.contractBond.update({ where: { id }, data: { proposal: { ...dto } as unknown as Prisma.InputJsonValue, requestId: r.id } });
    return { requestId: r.id };
  }

  @Get('bonds')
  @Need('pm.contracts.view')
  async bonds(@Query() q: ListQuery) {
    if (!q.project) return { items: [], total: 0 };
    // «Tại ngày»: every state, count and day figure is worked out as of the date picked, today when none.
    const today = /^\d{4}-\d{2}-\d{2}$/.test(q.asOf ?? '') ? q.asOf! : vnDay(new Date());
    const states = listParam(q.state, ['expired', 'soon', 'ok'] as const);
    const where: Prisma.ContractBondWhereInput = {
      contract: { projectCode: q.project, ...(q.q?.trim() && { search: { contains: fold(q.q.trim()) } }) },
      ...(listParam(q.kind, KINDS) && { kind: { in: listParam(q.kind, KINDS) } }),
      ...(q.contract && { contractId: { in: q.contract.split(',') } }),
      ...(states && { OR: states.map((s) => (s === 'expired' ? { expiresOn: { lt: new Date(today) } } : s === 'soon' ? { expiresOn: { gte: new Date(today), lte: new Date(addDays(today, BOND_WARNING_DAYS)) } } : { expiresOn: { gt: new Date(addDays(today, BOND_WARNING_DAYS)) } })) }),
    };
    const page = await paged(
      this.prisma.contractBond.findMany({ where, include: { contract: { select: { id: true, number: true, name: true, status: true, value: true, appendixValue: true, settledValue: true, acceptances: { where: { kind: 'COMPLETION' }, select: { id: true } } } } }, ...pageArgs(q, ['expiresOn', 'amount?'], 'expiresOn:asc', 'id') }),
      this.prisma.contractBond.count({ where }),
    );
    const figures = await figuresOf(this.prisma, [...new Map(page.items.map((b) => [b.contract.id, b.contract])).values()]);
    // «Nghĩa vụ còn»: what the bond still secures — the advance not yet recovered, or the work until its completion acceptance.
    const obligation = (b: (typeof page.items)[number]) => b.kind === 'ADVANCE' ? `${advanceBalance(figures.get(b.contract.id)!).toLocaleString('vi-VN')} đ dư tạm ứng`
      : b.kind === 'PERFORMANCE' ? (b.contract.acceptances.length || b.contract.status === 'CLOSED' ? 'Đã nghiệm thu hoàn thành' : 'Đến khi nghiệm thu hoàn thành')
        : b.kind === 'WARRANTY' ? (b.contract.status === 'CLOSED' ? 'Hết nghĩa vụ' : 'Trong thời gian bảo hành') : 'Theo thời hạn bảo hiểm';
    // Their counters over every bond of the project, not the page: valid, expiring, expired with work still secured, valid value.
    const all = await this.prisma.contractBond.findMany({ where: { contract: { projectCode: q.project } }, orderBy: { expiresOn: 'asc' }, select: { id: true, number: true, expiresOn: true, amount: true, kind: true, contract: { select: { id: true, number: true, name: true, status: true, acceptances: { where: { kind: 'COMPLETION' }, select: { id: true } } } } } });
    const stateOf = (b: (typeof all)[number]) => bondState(day(b.expiresOn)!, today);
    const owed = (b: (typeof all)[number]) => b.contract.status !== 'CLOSED' && !(b.kind === 'PERFORMANCE' && b.contract.acceptances.length);
    const cards = {
      valid: all.filter((b) => stateOf(b) === 'ok').length, soon: all.filter((b) => stateOf(b) === 'soon').length,
      expiredOwed: all.filter((b) => stateOf(b) === 'expired' && owed(b)).length,
      validValue: all.filter((b) => stateOf(b) !== 'expired').reduce((t, b) => t + Number(b.amount ?? 0), 0),
    };
    // «Cảnh báo bảo lãnh»: expiring soon, or expired while the work it secures is still owed.
    const alerts = all.filter((b) => stateOf(b) === 'soon' || (stateOf(b) === 'expired' && owed(b))).map((b) => ({
      id: b.id, kind: b.kind, number: b.number, contract: b.contract.number ?? b.contract.name, expiresOn: day(b.expiresOn), state: stateOf(b),
      days: Math.round((Date.parse(day(b.expiresOn)!) - Date.parse(today)) / 86_400_000),
    }));
    const contracts = [...new Map(all.map((b) => [b.contract.id, { id: b.contract.id, number: b.contract.number, name: b.contract.name }])).values()];
    return {
      ...page,
      cards, alerts, contracts, asOf: today,
      items: page.items.map((b) => ({
        id: b.id, kind: b.kind, number: b.number, issuer: b.issuer, amount: b.amount?.toFixed(0) ?? null, expiresOn: day(b.expiresOn), contract: { id: b.contract.id, number: b.contract.number, name: b.contract.name, status: b.contract.status },
        version: b.version, pending: !!b.requestId, obligation: obligation(b),
        days: Math.round((Date.parse(day(b.expiresOn)!) - Date.parse(today)) / 86_400_000), state: bondState(day(b.expiresOn)!, today),
      })),
    };
  }

  /** «Giữ lại»: per contract with retention, and whether a valid warranty bond could replace it (BR-552b). */
  @Get()
  @Need('pm.contracts.view')
  async retention(@Query() q: ListQuery) {
    if (!q.project) return { items: [], total: 0 };
    const today = vnDay(new Date());
    const where: Prisma.ContractWhereInput = { projectCode: q.project, payments: { some: { status: 'APPROVED', retention: { gt: 0 } } }, ...(q.q?.trim() && { search: { contains: fold(q.q.trim()) } }) };
    const page = await paged(
      this.prisma.contract.findMany({ where, include: { bonds: true, payments: { where: { status: 'APPROVED' }, orderBy: { number: 'asc' } }, settlement: true }, ...pageArgs(q, ['number', 'contractor'], 'number:asc') }),
      this.prisma.contract.count({ where }),
    );
    return {
      ...page,
      items: page.items.map((c) => {
        const held = c.payments.reduce((s, p) => s + big(p.retention), 0n);
        // Retention comes back with the final account: an approved settlement pays its balance, retention included.
        const released = c.settlement?.status === 'APPROVED' ? held : 0n;
        const valid = (k: BondKind) => c.bonds.find((b) => b.kind === k && day(b.expiresOn)! >= today) ?? null;
        const warranty = valid('WARRANTY'), performance = valid('PERFORMANCE');
        const last = c.payments.filter((p) => p.retention.gt(0)).at(-1);
        return {
          id: c.id, number: c.number, name: c.name, contractor: c.contractor, retained: held.toString(), released: released.toString(), holding: (held - released).toString(),
          lastClaim: last ? { number: last.number, periodTo: day(last.periodTo) } : null,
          warranty: warranty && { number: warranty.number, expiresOn: day(warranty.expiresOn) }, performance: performance && { number: performance.number, expiresOn: day(performance.expiresOn) },
          warning: held > released && warranty ? 'Có bảo lãnh bảo hành còn hiệu lực: có thể hoàn trả tiền giữ lại.' : null,
        };
      }),
    };
  }
}
